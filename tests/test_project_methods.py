"""The manage dialogs: impact methods of a project written from the app, elementary flows deleted (needs Brightway)."""

import time

import pytest

from lca_viewer import editing, methods_library, project_methods

from test_editing import GWP, project, project_template, use_folder  # noqa: F401  (fixtures)

MINE = ["mine", "climate", "gwp"]


def factors(folder, name):
    return {(f["database"], f["code"]): f["cf"] for f in project_methods.read_model(folder, "toy", list(name))["factors"]}


def test_models_are_added_renamed_edited_and_removed(project):
    import bw2data as bd

    project_methods.change_methods("toy", [{"op": "add", "name": MINE, "unit": "kg", "factors": [["bio", "co2", 2.0]]}])
    assert factors(project, MINE) == {("bio", "co2"): 2.0}
    project_methods.change_methods("toy", [{"op": "update", "name": MINE, "unit": "kg CO2-eq", "description": "d",
                                           "set": [["bio", "water", 3.0], ["bio", "co2", 5.0]]}])
    read = project_methods.read_model(project, "toy", MINE)
    assert (read["unit"], read["description"]) == ("kg CO2-eq", "d")
    assert factors(project, MINE) == {("bio", "co2"): 5.0, ("bio", "water"): 3.0}
    project_methods.change_methods("toy", [{"op": "update", "name": MINE, "remove": [["bio", "co2"]]}])
    assert factors(project, MINE) == {("bio", "water"): 3.0}
    renamed = ["other", "climate", "gwp"]
    project_methods.change_methods("toy", [{"op": "rename", "name": MINE, "new": renamed}])
    assert tuple(renamed) in bd.methods and tuple(MINE) not in bd.methods
    assert factors(project, renamed) == {("bio", "water"): 3.0}
    assert bd.methods[tuple(renamed)]["unit"] == "kg CO2-eq"
    project_methods.change_methods("toy", [{"op": "remove", "name": renamed}])
    assert tuple(renamed) not in bd.methods and GWP in bd.methods


def test_a_change_that_cannot_be_made_makes_none(project):
    import bw2data as bd

    with pytest.raises(ValueError, match="already"):
        project_methods.change_methods("toy", [{"op": "add", "name": MINE}, {"op": "add", "name": list(GWP)}])
    assert tuple(MINE) not in bd.methods
    with pytest.raises(ValueError, match="No method"):
        project_methods.change_methods("toy", [{"op": "remove", "name": list(GWP)}, {"op": "remove", "name": MINE}])
    assert GWP in bd.methods


def test_models_of_the_library_and_of_csv_files_are_added_to_the_project(project, tmp_path):
    library = methods_library.Library(tmp_path / "library")
    made = library.create(["lib", "climate"], "kg", "", [{"database": "bio", "code": "co2", "cf": 4.0,
                          "name": "Carbon dioxide, fossil", "categories": ["air"], "unit": "kilogram"}])
    ops, skipped, unmatched = project_methods.additions(library, project, "toy", {"library": [made["id"]]})
    assert ops == [{"op": "add", "name": ["lib", "climate"], "unit": "kg", "description": "",
                    "factors": [["bio", "co2", 4.0]]}]
    assert not skipped and not unmatched
    csv = tmp_path / "factors.csv"
    csv.write_text("name,compartment,subcompartment,unit,factor\n\"Carbon dioxide, fossil\",air,,kilogram,7\n"
                   "Nothing,air,,kilogram,1\n", encoding="utf-8")
    ops, skipped, unmatched = project_methods.additions(
        library, project, "toy", {"csv": {"paths": [str(csv)], "names": ["factors.csv"], "unit": "kg"}})
    assert [(op["name"], op["factors"]) for op in ops] == [(["factors"], [["bio", "co2", 7.0]])]
    assert [r["name"] for r in unmatched] == ["Nothing"]
    ops, skipped, _ = project_methods.additions(library, project, "toy", {"new": {"name": list(GWP)}})
    assert not ops and "already" in skipped[0]["reason"]
    assert len(library.all()) == 1  # reading the CSV left nothing in the library


def test_the_next_build_takes_the_methods_changed(tmp_path, monkeypatch):
    from lca_viewer import project_cache

    cache = tmp_path / "project-abc"
    built = [["a", "x"], ["a", "y"], ["library", "z"]]
    monkeypatch.setattr(project_cache, "method_names", lambda c: built)
    project_methods.keep_wanted(cache)
    assert project_methods.wanted(cache) is None  # nothing changed
    project_methods.keep_wanted(cache, renamed=[(["a", "x"], ["b", "x"])], removed=[["library", "z"]], added=[["n", "m"]])
    assert project_methods.wanted(cache) == [["b", "x"], ["a", "y"], ["n", "m"]]
    project_methods.built_now(cache)
    assert project_methods.wanted(cache) is None


def test_the_api_writes_the_methods_of_a_project(project, tmp_path_factory):
    from fastapi.testclient import TestClient

    from lca_viewer.server import create_server

    client = TestClient(create_server(tmp_path_factory.mktemp("data")))
    at = {"folder": str(project), "project": "toy"}
    api = "/api/brightway/impact-methods"
    assert client.post(f"{api}/add", json={**at, "new": {"name": MINE, "unit": "kg"}}).json()["added"] == [MINE]
    listed = client.get(api, params=at).json()
    assert {tuple(m["name"]) for m in listed["methods"]} == {GWP, tuple(MINE)} and not listed["pending"]
    change = [{"op": "update", "name": MINE, "set": [["bio", "co2", 2.5]]}]
    assert client.post(f"{api}/change", json={**at, "ops": change}).status_code == 200
    model = client.get(f"{api}/model", params={**at, "name": '["mine","climate","gwp"]'}).json()
    assert [(f["code"], f["cf"]) for f in model["factors"]] == [("co2", 2.5)]
    refused = client.post(f"{api}/change", json={**at, "ops": [{"op": "remove", "name": ["no", "such"]}]})
    assert refused.status_code == 400 and "No method" in refused.json()["detail"]
    # a flow a process exchanges cannot be staged for deletion; the search lists the flows of both kinds
    staged = client.post("/api/brightway/staged", json={**at, "change": {"kind": "delete", "flow": True,
                                                                       "database": "bio", "code": "co2"}})
    assert staged.status_code == 400 and "exchange" in staged.json()["detail"]
    found = client.get("/api/brightway/search", params={**at, "kind": "flow", "database": "bio"}).json()
    assert {n["code"] for n in found} == {"co2", "water"}
    in_air = {**at, "kind": "flow", "database": "bio", "filters": '{"field": "compartment", "op": "contains", "value": "natural"}'}
    assert [n["code"] for n in client.get("/api/brightway/search", params=in_air).json()] == ["water"]
    values = client.get("/api/brightway/options", params={**at, "kind": "flow", "field": "compartment"})
    assert values.status_code == 200 and {v["value"] for v in values.json()["items"]} == {"air", "natural resource"}


def test_an_elementary_flow_is_deleted_if_nothing_exchanges_it(project):
    import bw2data as bd

    delete = lambda code: [{"kind": "delete", "flow": True, "title": f"Delete {code}", "database": "bio", "code": code}]
    with pytest.raises(ValueError, match="is used by"):
        editing.apply_changes("toy", delete("co2"))
    assert len(bd.Database("bio")) == 2
    assert editing.apply_changes("toy", delete("water"))["databases"] == ["bio"]
    assert {n["code"] for n in bd.Database("bio")} == {"co2"}
