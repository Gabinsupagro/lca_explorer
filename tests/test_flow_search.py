# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The search of elementary flows (the Biosphere panel, the search of the page): ``query.search_flows`` and
``/api/search`` with ``target="flows"``; the version of the app with no database open."""

import numpy as np
import pandas as pd
import scipy.sparse as sp
from fastapi.testclient import TestClient

from lca_viewer.model import BuiltDatabase, Method
from lca_viewer.query import derived_flows, search_flows
from lca_viewer.server import APP_VERSION, create_app, create_server

FLOWS = pd.DataFrame({
    "name": ["Carbon dioxide, fossil", "Carbon dioxide, fossil", "Carbon monoxide, fossil", "Methane, fossil", "Water", "Occupation, annual crop"],
    "categories": [("air",), ("air", "urban air close to ground"), ("air",), ("air",), ("natural resource", "in water"),
                   ("natural resource", "land")],
    "unit": ["kilogram", "kilogram", "kilogram", "kilogram", "cubic meter", "square meter-year"],
    "type": ["emission", "emission", "emission", "emission", "natural resource", "natural resource"],
    "cas": ["000124-38-9", "000124-38-9", "000630-08-0", "000074-82-8", None, None],
    "synonyms": [("CO2",), ("CO2",), (), ("marsh gas",), (), ()],
})
# how many processes exchange each flow: 1, 3, 2, 3, 0, 1
USES = [1, 3, 2, 3, 0, 1]


def flows_model() -> BuiltDatabase:
    n = 3
    activities = pd.DataFrame({"name": [f"process {j}" for j in range(n)], "reference_product": [f"product {j}" for j in range(n)],
                               "location": ["FR"] * n, "unit": ["kg"] * n, "database": ["db"] * n, "code": [str(j) for j in range(n)]})
    B = np.zeros((len(FLOWS), n))
    for i, used in enumerate(USES):
        B[i, :used] = 1.0
    return BuiltDatabase(A=sp.identity(n, format="csc"), B=sp.csc_matrix(B), activities=activities, flows=FLOWS.copy(),
                         methods=[Method(("climate change",), "kg CO2-eq", np.ones(len(FLOWS)))])


def table():
    return derived_flows(flows_model())


def test_without_words_the_most_exchanged_flows_come_first():
    found = search_flows(table(), uses=np.array(USES))
    assert list(found[:3]) == [1, 3, 2]  # 3 processes each (by name), then 2
    assert found[-1] == 4


def test_words_match_the_name_the_compartment_a_synonym_or_the_cas_number():
    flows, uses = table(), np.array(USES)
    assert list(search_flows(flows, "carbon dioxide", uses=uses)) == [1, 0]
    assert list(search_flows(flows, "dioxide urban", uses=uses)) == [1]  # a word of the compartment
    assert list(search_flows(flows, "co2", uses=uses)) == [1, 0]  # a synonym
    assert list(search_flows(flows, "marsh gas", uses=uses)) == [3]
    assert list(search_flows(flows, "124-38-9", uses=uses)) == [1, 0]  # with or without the leading zeros
    assert list(search_flows(flows, "000074-82-8", uses=uses)) == [3]
    assert list(search_flows(flows, "water", uses=uses)) == [4]
    assert list(search_flows(flows, "nothing at all", uses=uses)) == []


def test_an_exact_name_comes_first_and_filters_narrow():
    flows, uses = table(), np.array(USES)
    assert search_flows(flows, "Carbon monoxide, fossil", uses=uses)[0] == 2
    narrowed = search_flows(flows, "carbon", {"field": "subcompartment", "op": "contains", "value": "urban"}, uses)
    assert list(narrowed) == [1]


def test_the_search_endpoint_gives_what_a_flow_row_needs():
    client = TestClient(create_app(flows_model()))
    got = client.post("/api/search", json={"target": "flows", "text": "dioxide", "limit": 1}).json()
    assert got["total"] == 2
    assert got["results"] == [{"index": 1, "used_by": ["db"], "characterised_by": ["climate change"], "cas": "124-38-9", "formula": "", "synonyms": ["CO2"], "name": "Carbon dioxide, fossil", "location": "air, urban air close to ground",
                               "compartment": "air", "subcompartment": "urban air close to ground", "unit": "kilogram",
                               "database": None, "resource": False, "uses": 3}]
    filtered = client.post("/api/search", json={"target": "flows", "predicate": {"field": "compartment", "op": "eq", "value": "natural resource"}}).json()
    assert [r["index"] for r in filtered["results"]] == [5, 4] and all(r["resource"] for r in filtered["results"])
    # no database recorded on these flows: the filters do not offer it
    assert "database" not in client.get("/api/info").json()["flow_query_fields"]


def test_the_database_of_a_flow_is_a_filter_where_it_is_known():
    model = flows_model()
    model.flows["database"] = ["biosphere3"] * 5 + ["other biosphere"]
    client = TestClient(create_app(model))
    assert client.get("/api/info").json()["flow_query_fields"][-1] == "database"
    got = client.post("/api/search", json={"target": "flows", "predicate": {"field": "database", "op": "eq", "value": "other biosphere"}}).json()
    assert [r["index"] for r in got["results"]] == [5] and got["results"][0]["database"] == "other biosphere"
    values = client.get("/api/options/database?target=flows").json()
    assert [v["value"] for v in values["items"]] == ["biosphere3", "other biosphere"]


def test_the_server_says_its_version_with_no_database_open(tmp_path):
    client = TestClient(create_server(tmp_path / "data"))
    assert client.get("/api/version").json() == {"version": APP_VERSION}


def test_the_sources_of_the_flows_are_fields_of_their_search():
    model = flows_model()
    model.activities["database"] = ["background", "background", "foreground"]
    cfs = np.zeros(len(FLOWS))
    cfs[[1, 4]] = 1.0
    model.methods.append(Method(("ecoinvent-3.10.1", "EF v3.1", "water use", "deprivation"), "m3", cfs))
    client = TestClient(create_app(model))
    info = client.get("/api/info").json()
    assert info["flow_search_fields"][-2:] == ["used_by", "characterised_by"]
    # the groups of the rules do not offer them
    assert not {"used_by", "characterised_by"} & set(info["flow_query_fields"])

    def search(field, op, value):
        got = client.post("/api/search", json={"target": "flows", "predicate": {"field": field, "op": op, "value": value}})
        return sorted(r["index"] for r in got.json()["results"])

    # flows 1, 3 are exchanged by all three processes; flow 4 by none
    assert search("used_by", "contains", "fore") == [1, 3]
    assert search("used_by", "eq", "background") == [0, 1, 2, 3, 5]
    assert search("used_by", "ne", "foreground") == [0, 2, 4, 5]
    assert search("characterised_by", "contains", "ef v3") == [1, 4]
    assert search("characterised_by", "eq", "EF v3.1 · ecoinvent-3.10.1") == [1, 4]
    values = client.get("/api/options/used_by?target=flows").json()
    assert [(v["value"], v["count"]) for v in values["items"]] == [("background", 5), ("foreground", 2)]
    assert client.get("/api/values/characterised_by?target=flows&q=clim").json() == ["climate change"]

