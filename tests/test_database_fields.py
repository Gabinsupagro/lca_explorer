"""What the app reads of any Brightway database, whatever it records: products on their own nodes, the activity type
and the classifications as recorded, waste and natural resources (needs Brightway)."""

import numpy as np
import pytest
from fastapi.testclient import TestClient

from lca_viewer import editing, sources
from lca_viewer.query import classification_field, derived_activities, derived_flows, evaluate, is_resource, makes_waste, search
from lca_viewer.server import create_app

from test_editing import GWP, use_folder


@pytest.fixture(scope="module")
def folder(tmp_path_factory):
    """A project written as Brightway's own process and product nodes, with no field of ecoinvent's but where said."""
    pytest.importorskip("multifunctional")
    import bw2data as bd
    from bw2data.tests import _close_sqlite_handles

    path = tmp_path_factory.mktemp("fields-project")
    use_folder(path)
    bd.Database("bio").write({
        ("bio", "co2"): {"name": "Carbon dioxide, fossil", "categories": ("air",), "type": "emission", "unit": "kilogram"},
        ("bio", "ore"): {"name": "Iron ore", "categories": ("ground",), "type": "natural resource", "unit": "kilogram"},
        ("bio", "wood"): {"name": "Wood", "categories": ("Resources",), "type": "emission", "unit": "kilogram"},
    })
    emits = lambda amount: {"input": ("bio", "co2"), "type": "biosphere", "amount": amount}  # noqa: E731
    makes = lambda code: {"input": ("n", code), "type": "production", "amount": 1, "functional": True}  # noqa: E731
    bd.Database("n").write({
        ("n", "steel"): {"name": "steel", "type": "product", "unit": "kilogram"},
        ("n", "haul"): {"name": "haulage", "type": "product", "unit": "ton kilometer"},
        ("n", "scrap"): {"name": "scrap", "type": "product", "unit": "kilogram"},
        ("n", "making"): {"name": "market for steel", "type": "process", "location": "FR",
                          "activity type": "market activity",
                          "classifications": [("ISIC rev.4", "2410:Iron and steel"), ("HS2017", "72")],
                          "exchanges": [makes("steel"), emits(2),
                                        {"input": ("n", "haul"), "type": "technosphere", "amount": 4},
                                        {"input": ("bio", "ore"), "type": "biosphere", "amount": 1},
                                        {"input": ("bio", "wood"), "type": "biosphere", "amount": 1}]},
        ("n", "hauling"): {"name": "treatment of haulage", "type": "process", "exchanges": [makes("haul"), emits(1)]},
        # a waste treatment as SimaPro's imports write it: the waste is its functional input
        ("n", "sorting"): {"name": "sorting", "type": "process",
                           "exchanges": [{"input": ("n", "scrap"), "type": "technosphere", "amount": 1, "functional": True},
                                         emits(10)]},
        # a treatment sold as a service: its product is made in a positive amount
        ("n", "service"): {"name": "disposal service", "type": "process", "unit": "kilogram",
                           "exchanges": [{"input": ("n", "service"), "type": "production", "amount": 1}, emits(5)]},
    })
    bd.Method(GWP).register(unit="kg CO2-eq")
    bd.Method(GWP).write([(("bio", "co2"), 1.0)])
    _close_sqlite_handles()
    return path


@pytest.fixture
def project(folder):
    from bw2data.tests import _close_sqlite_handles

    use_folder(folder)
    yield folder
    _close_sqlite_handles()


@pytest.fixture
def model(project):
    from lca_viewer.brightway import from_brightway

    return from_brightway("toy", "n", [GWP])


def row(frame, name):
    return frame[frame["name"] == name].iloc[0]


def test_product_and_unit_come_from_the_record_of_the_product(model):
    activities = derived_activities(model)
    steel, haul = row(activities, "market for steel"), row(activities, "treatment of haulage")
    assert (steel["reference_product"], steel["unit"]) == ("steel", "kilogram")
    assert (haul["reference_product"], haul["unit"]) == ("haulage", "ton kilometer")
    own = row(activities, "disposal service")  # its own product, with no reference product: its name
    assert (own["reference_product"], own["unit"], own["location"]) == ("disposal service", "kilogram", "")


def test_the_activity_type_is_the_one_recorded_never_guessed(model):
    activities = derived_activities(model)
    assert row(activities, "market for steel")["activity_type"] == "market activity"
    assert row(activities, "treatment of haulage")["activity_type"] == ""


def test_each_classification_is_a_field(model):
    activities = derived_activities(model)
    hs = classification_field("HS2017")
    steel = row(activities, "market for steel")
    assert (steel["isic"], steel["isic_division"], steel["cpc"], steel[hs]) == ("2410:Iron and steel", "24", "", "72")
    assert evaluate({"field": hs, "op": "eq", "value": "72"}, activities).sum() == 1
    # a rule of another database: nothing matches, nothing fails
    assert not evaluate({"field": "classification.NACE", "op": "eq", "value": "1"}, activities).any()


def test_only_the_recorded_fields_are_offered(model):
    client = TestClient(create_app(model))
    info = client.get("/api/info").json()
    assert {"activity_type", "isic", "isic_division", "classification.HS2017"} <= set(info["query_fields"])
    assert not {"cpc", "cpc_section"} & set(info["query_fields"] + info["group_by_fields"])
    assert "classification.HS2017" in info["group_by_fields"]
    assert client.get("/api/options/classification.HS2017").json()["items"] == [{"value": "72", "count": 1}]
    steel = int(np.flatnonzero(model.activities["name"] == "market for steel")[0])
    rows = client.post("/api/rows", json={"root": [steel], "expanded": [str(steel)],
                                          "rules": [{"by": "classification.NACE"}]})
    assert rows.status_code == 200
    emitted = client.get(f"/api/activity/{steel}").json()
    assert emitted["classification.HS2017"] == "72" and emitted["cpc"] is None
    assert client.get(f"/api/activity/{steel}/alternatives").status_code == 200


def test_a_natural_resource_is_told_by_its_type_else_by_its_compartment(model):
    flows = derived_flows(model)
    assert dict(zip(flows["name"], flows["resource"])) == {"Carbon dioxide, fossil": False, "Iron ore": True, "Wood": True}
    assert is_resource("natural resource", "ground") and not is_resource("emission", "air")
    assert is_resource(None, "natural resource") and is_resource("emission", "Raw materials")


def test_waste_is_what_is_made_in_a_negative_quantity(model):
    assert makes_waste("production", {"amount": -1}) and not makes_waste("production", {"amount": 1})
    assert makes_waste("technosphere", {"amount": 1, "functional": True})
    assert not makes_waste("technosphere", {"amount": 1})
    activities = derived_activities(model)
    assert dict(zip(activities["name"], activities["flow_type"]))["sorting"] == "waste"


def test_waste_to_treatment_offers_what_treats_a_waste_only(project):
    found = sources.search_nodes(project, "toy", "", "waste")
    assert [n["name"] for n in found] == ["sorting"]
    assert (found[0]["reference_product"], found[0]["unit"]) == ("scrap", "kilogram")
    filtered = sources.search_nodes(project, "toy", "", "waste", filters={"field": "database", "op": "eq", "value": "n"})
    assert [n["name"] for n in filtered] == ["sorting"]
    assert {"disposal service", "sorting"} <= {n["name"] for n in sources.search_nodes(project, "toy", "s", "process")}


def test_processes_are_filtered_by_the_product_of_their_product_node(project):
    by_product = {"field": "reference_product", "op": "eq", "value": "steel"}
    (found,) = sources.search_nodes(project, "toy", "", "process", filters=by_product)
    assert (found["name"], found["reference_product"], found["unit"]) == ("market for steel", "steel", "kilogram")
    assert found["product"] == ["n", "steel"]  # what an exchange links to: not an alternative to itself
    values = sources.node_options(project, "toy", "process", "reference_product")["items"]
    assert {"steel", "haulage", "scrap", "disposal service"} <= {v["value"] for v in values}


def test_waste_to_treatment_refuses_a_service_and_takes_a_treatment(project):
    import bw2data as bd

    service, sorting, scrap = (bd.get_node(database="n", code=c) for c in ("service", "sorting", "scrap"))
    editing._check_waste(sorting)
    editing._check_waste(scrap)  # the waste itself, as a dataset read back names it
    with pytest.raises(ValueError, match="does not treat a waste"):
        editing._check_waste(service)


def test_the_search_ranks_what_most_processes_use_first(model):
    activities = derived_activities(model).copy()
    activities["uses"] = (activities["name"] == "disposal service") * 3
    found = search(activities, "s")
    assert activities["name"].iat[found[0]] in ("sorting", "market for steel", "disposal service")
    ties = search(activities, "e")
    assert activities["name"].iat[ties[0]] == "disposal service"


def test_a_rule_on_an_exchange_and_an_absent_classification_matches_nothing(model):
    client = TestClient(create_app(model))
    rule = {"all": [{"field": "classification.NACE", "op": "eq", "value": "1"},
                    {"field": "exchange_type", "op": "eq", "value": "technosphere"}]}
    steel = int(np.flatnonzero(model.activities["name"] == "market for steel")[0])
    found = client.post("/api/global", json={"root": steel, "method": 0, "basis": "groups", "groups": {"none": rule}})
    assert found.status_code == 200, found.text


def test_a_cached_build_reads_the_same_fields(project, tmp_path):
    import pandas as pd

    from lca_viewer import project_cache

    info = project_cache.build("toy", "n", [GWP], tmp_path / "cache")
    segment = next(r for r in info["segments"] if "n" in r["databases"])
    activities = pd.read_pickle(project_cache.folder(tmp_path / "cache", segment) / "activities.pkl")
    steel = row(activities, "market for steel")
    assert (steel["reference_product"], steel["unit"], steel["activity_type"]) == ("steel", "kilogram", "market activity")


def test_a_database_built_without_product_names_shows_the_process_names(linear_chain_model):
    linear_chain_model.activities["reference_product"] = None
    activities = derived_activities(linear_chain_model)
    assert list(activities["reference_product"]) == list(activities["name"])
    assert TestClient(create_app(linear_chain_model)).get("/api/activity/0/alternatives").status_code == 200
