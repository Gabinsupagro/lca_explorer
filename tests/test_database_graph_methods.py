# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The impact methods of the database graph: their linked and unlinked flows (/api/brightway/method-links), their uncharacterised
flows, and renaming and removing them (needs Brightway for the project)."""

import json

import pytest
from fastapi.testclient import TestClient

from lca_viewer import editing, method_inventory
from lca_viewer.server import create_server


@pytest.fixture
def project(tmp_path):
    """A project: three biosphere flows, of which its processes exchange CO2 and methane, and three impact models of
    two impact methods."""
    pytest.importorskip("bw2calc")
    import bw2data as bd
    from bw2data.tests import _close_sqlite_handles

    bd.config.dont_warn = True
    bd.config.is_test = True
    _close_sqlite_handles()
    base = tmp_path / "bw"
    base.mkdir()
    bd.projects.change_base_directories(base_dir=base, base_logs_dir=base, project_name="toy", update=False)
    bd.projects._is_temp_dir = True
    flow = {"unit": "kilogram", "type": "emission", "categories": ("air",)}
    bd.Database("bio").write({("bio", code): {**flow, "name": code} for code in ("co2", "ch4", "water", "gone")})
    bd.Database("bg").write({("bg", "elec"): {
        "name": "elec", "reference product": "elec", "location": "FR", "unit": "kilogram", "type": "process",
        "exchanges": [{"input": ("bg", "elec"), "amount": 1.0, "type": "production"},
                      {"input": ("bio", "co2"), "amount": 0.1, "type": "biosphere"},
                      {"input": ("bio", "ch4"), "amount": 0.2, "type": "biosphere"}]}})
    for name, factors in {("toy", "gwp"): [("co2", 1.0), ("ch4", 28.0), ("water", 0.0), ("gone", 2.0)],
                          ("toy", "water use"): [("water", 1.0), ("co2", 3.0)],
                          ("other", "x"): [("water", 1.0)]}.items():
        bd.Method(name).register(unit="u")
        bd.Method(name).write([(("bio", code), cf) for code, cf in factors])
    bd.get_node(database="bio", code="gone").delete()  # a factor on a flow the project no longer has
    yield base
    _close_sqlite_handles()


def test_linked_and_unlinked_flows_by_impact_method(project, tmp_path):
    client = TestClient(create_server(tmp_path / "data"))
    found = client.get("/api/brightway/method-links", params={"folder": str(project), "project": "toy"}).json()
    assert found["biospheres"] == [{"database": "bio", "exchanged": 2}] and found["unread"] == 0
    other, toy = found["methods"]
    assert (other["name"], other["linked"], other["unlinked"], other["missing"]) == ("other", 0, 1, 0)
    # each flow once over its impact models (CO2 is in both), factors of 0 left out; the flow gone is unlinked
    assert (toy["name"], toy["linked"], toy["unlinked"], toy["missing"]) == ("toy", 2, 2, 1)
    assert toy["links"] == {"bio": {"linked": 2, "unlinked": 1}}
    models = {m["name"][1]: m for m in toy["models"]}
    assert (models["gwp"]["linked"], models["gwp"]["unlinked"], models["gwp"]["missing"]) == (2, 1, 1)
    assert models["water use"]["links"] == {"bio": {"linked": 1, "unlinked": 1}}
    assert (found["all"]["linked"], found["all"]["unlinked"]) == (2, 2)
    assert client.get("/api/brightway/method-links", params={"folder": str(project), "project": "no"}).status_code == 404


def test_the_flows_taken_from_the_index_are_those_the_processes_exchange(project):
    flows = {("bio", code) for code in ("co2", "ch4", "water")}
    taken = method_inventory._taken_flows(str(project), "toy", flows)
    assert taken == set(method_inventory.exchanged_flows(str(project), "toy", ["bg"])) == flows - {("bio", "water")}


def test_the_projects_count_their_impact_methods_apart_from_the_impact_models(project, tmp_path):
    client = TestClient(create_server(tmp_path / "data"))
    listed = client.get("/api/brightway", params={"folder": str(project)}).json()["projects"]
    toy = next(p for p in listed if p["name"] == "toy")
    assert (toy["methods"], toy["impact_methods"]) == (3, 2)


def test_uncharacterised_flows_of_an_impact_method_or_model(project, tmp_path):
    client = TestClient(create_server(tmp_path / "data"))
    query = {"folder": str(project), "project": "toy"}
    found = client.get("/api/brightway/method-links", params=query).json()
    other, toy = found["methods"]
    # processes exchange CO2 and methane: "toy" has a factor for both, "other" for neither
    assert (other["uncharacterised"], toy["uncharacterised"]) == (2, 0)

    def listed(**of):
        answer = client.get("/api/brightway/method-uncharacterised", params={**query, **of})
        assert answer.status_code == 200, answer.text
        return [(f["name"], f["exchanged"]) for f in answer.json()["flows"]]

    assert listed(method="toy") == []
    assert sorted(listed(method="other")) == [("ch4", True), ("co2", True)]
    # the flows no process exchanges are listed after those exchanged
    assert listed(model=json.dumps(["toy", "water use"])) == [("ch4", True)]
    assert client.get("/api/brightway/method-uncharacterised", params={**query, "method": "no"}).status_code >= 400


def test_renaming_and_removing_impact_models(project):
    import bw2data as bd

    factors = sorted(bd.Method(("toy", "gwp")).load(), key=str)
    editing.rename_methods("toy", [[["toy", "gwp"], ["toy", "warming"]]])
    assert ("toy", "gwp") not in bd.methods and sorted(bd.Method(("toy", "warming")).load(), key=str) == factors
    assert bd.methods[("toy", "warming")]["unit"] == "u" and bd.methods[("toy", "warming")]["num_cfs"] == len(factors)
    # computed too, though one factor is on a flow the project no longer has
    assert len(bd.Method(("toy", "warming")).datapackage().resources) > 0
    with pytest.raises(SystemExit):  # the name is taken: nothing is changed
        editing.rename_methods("toy", [[["toy", "warming"], ["other", "x"]]])
    editing.delete_methods("toy", [["toy", "warming"], ["other", "x"]])
    assert set(bd.methods) == {("toy", "water use")}


def test_the_server_refuses_a_rename_to_an_empty_or_taken_name(project, tmp_path):
    client = TestClient(create_server(tmp_path / "data"))
    for new in (["other", "x"], ["toy", " "]):
        answer = client.post("/api/brightway/methods/rename",
                             json={"folder": str(project), "project": "toy", "renames": [[["toy", "gwp"], new]]})
        assert answer.status_code >= 400, answer.text
