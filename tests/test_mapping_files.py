"""Mapping files (data/mappings), the impact models of the projects, and how much a model maps to a database
(needs Brightway for the projects)."""

import json

import numpy as np
import pytest

from lca_viewer import mapping_files, methods_library
from lca_viewer.mapping_files import Mapper, parse_csv, parse_randonneur

from test_methods_library import GWP, client, project, wait  # noqa: F401  (fixtures)


def flow(id, code, name, categories=("air",), unit="kilogram", database="bio"):
    return {"id": id, "database": database, "code": code, "name": name, "categories": list(categories), "unit": unit}


def factor(code, name, cf, categories=("air",), unit="kilogram", database="newbio"):
    return {"database": database, "code": code, "name": name, "categories": list(categories), "unit": unit, "cf": cf}


def mapper(*rules):
    return Mapper([{"id": "aaaaaaaaaa", "digest": "d", "rules": list(rules)}])


def targets(resolved):
    return [[(f["code"], cf) for f, cf in r["targets"]] for r in resolved]


FLOWS = [flow(1, "co2", "Carbon dioxide, fossil"), flow(2, "ch4", "Methane"), flow(3, "ch4-soil", "Methane", ("soil",))]


def test_a_randonneur_datapackage_and_a_csv_file():
    rules, left = parse_randonneur({
        "replace": [{"source": {"uuid": "a", "name": "Old"}, "target": {"uuid": "b", "name": "New"}},
                    {"source": {"uuid": "c"}, "target": {"identifier": "d"}, "conversion_factor": 1000}],
        "update": [{"source": {"name": "X", "context": ["air"]}, "target": {"name": "Y"}}],
        "disaggregate": [{"source": {"uuid": "e"}, "targets": [{"uuid": "f"}, {"uuid": "g"}]}],
        "delete": [{"source": {"uuid": "z"}}]})
    assert len(rules) == 5 and left == 0
    assert rules[0] == {"source": {"code": "a", "name": "Old"}, "target": {"code": "b", "name": "New"}}
    assert rules[1]["factor"] == 1000 and rules[2]["source"] == {"name": "X", "categories": ["air"]}

    text = ("source name;source compartment;target code;target name;conversion factor\n"
            "Methane, fossil;air;ch4;;\nNothing to fill;air;;;\nGas;air;;Methane;0,5\n")
    rules, left = parse_csv(text)
    assert left == 1 and rules[0] == {"source": {"name": "Methane, fossil", "categories": ["air"]}, "target": {"code": "ch4"}}
    assert rules[1]["factor"] == 0.5
    # What the export writes is read back, and a template of unmatched flows has no rule until it is filled
    mapping = {"rules": rules}
    assert parse_csv(mapping_files.to_csv(mapping)) == (rules, 0)
    assert parse_csv(mapping_files.template_csv([factor("u", "Methane, fossil", 1) | {"reason": "none"}])) == ([], 1)
    with pytest.raises(ValueError):
        parse_csv("name,factor\nx,1\n")


def test_a_mapping_gives_a_renamed_flow_the_factor_of_its_new_name():
    """A model on newer flows has a factor on the flow that replaced an old one, and the project has both: the old flow,
    still exchanged by older databases, takes the factor too (converted)."""
    flows = [flow(1, "ti", "Titanium", ("ground",)), flow(2, "ore", "TiO2 in ilmenite", ("ground",))]
    factors = [factor("ti", "Titanium", 10, ("ground",))]
    renamed = mapper({"source": {"code": "ore"}, "target": {"code": "ti"}, "factor": 0.5})
    resolved = methods_library.resolve(factors, methods_library.Matcher(flows), renamed)
    assert targets(resolved) == [[("ti", 10.0), ("ore", 5.0)]]
    assert resolved[0]["how"] == "key" or resolved[0]["how"] == "code"
    assert methods_library.counts(resolved) == {"matched": 1, "mapped": 1, "total": 1}


def test_a_mapping_is_read_both_ways_and_only_fills_gaps():
    matcher = methods_library.Matcher(FLOWS)
    factors = [factor("co2", "Carbon dioxide, fossil", 1), factor("u-new", "Methane, fossil", 30)]
    assert targets(methods_library.resolve(factors, matcher)) == [[("co2", 1.0)], []]
    # As written: the factor's flow is the source
    forward = mapper({"source": {"code": "u-new"}, "target": {"code": "ch4"}})
    assert targets(methods_library.resolve(factors, matcher, forward)) == [[("co2", 1.0)], [("ch4", 30.0)]]
    # Backwards: a method on newer flows, applied to the older biosphere with the file that migrates a database
    backward = mapper({"source": {"code": "ch4"}, "target": {"code": "u-new"}})
    resolved = methods_library.resolve(factors, matcher, backward)
    assert targets(resolved)[1] == [("ch4", 30.0)] and resolved[1]["how"] == "mapping"
    assert methods_library.counts(resolved) == {"matched": 2, "mapped": 1, "total": 2}
    # A flow that has a factor of its own is not given a mapped one
    onto_co2 = mapper({"source": {"code": "u-new"}, "target": {"code": "co2"}})
    resolved = methods_library.resolve(factors, matcher, onto_co2)
    assert targets(resolved) == [[("co2", 1.0)], []] and "of its own" in resolved[1]["reason"]
    # By name and compartments, to several flows; a conversion factor is applied (1 source = 1000 targets)
    split = mapper({"source": {"name": "methane, fossil", "categories": ["air"]}, "target": {"code": "ch4"}, "factor": 1000},
                   {"source": {"name": "Methane, fossil", "categories": ["air"]}, "target": {"code": "ch4-soil"}, "factor": 1000})
    assert targets(methods_library.resolve(factors, matcher, split))[1] == [("ch4", 0.03), ("ch4-soil", 0.03)]
    assert targets(methods_library.resolve([factor("q", "Methane, fossil", 1, ("water",))], matcher, split)) == [[]]
    # Another unit needs a conversion factor
    litres = [factor("u-new", "Methane, fossil", 30, unit="litre")]
    assert targets(methods_library.resolve(litres, matcher, forward)) == [[]]


def add_model(client, name, factors):
    made = client.post("/api/library/methods", json={"name": name, "unit": "kg"}).json()
    client.post(f"/api/library/methods/{made['id']}/factors", json={"set": factors})
    return made


def test_mapping_files_are_kept_by_the_app(project, client, tmp_path):
    path = tmp_path / "map.csv"
    path.write_text("source code,target code\nu-new,ch4\n", encoding="utf-8")
    made = client.post("/api/library/mappings/import", json={"path": str(path)}).json()
    assert made["name"] == "map" and made["rules"] == 1 and made["left_out"] == 0
    assert (project / "data" / "mappings" / f"{made['id']}.json").exists()
    again = client.post("/api/library/mappings/import", json={"path": str(path)}).json()
    assert again["name"] == "map (2)"
    datapackage = tmp_path / "pack.json"
    datapackage.write_text(json.dumps({"source_id": "a", "target_id": "b",
                                       "replace": [{"source": {"uuid": "x"}, "target": {"uuid": "y"}}]}), encoding="utf-8")
    pack = client.post("/api/library/mappings/import", json={"path": str(datapackage), "name": "Mine"}).json()
    assert (pack["name"], pack["source"], pack["target"]) == ("Mine", "a", "b")
    datapackage.write_text("{not json", encoding="utf-8")
    assert client.post("/api/library/mappings/import", json={"path": str(datapackage)}).status_code == 400
    assert client.post(f"/api/library/mappings/{pack['id']}", json={"name": "Renamed"}).json()["name"] == "Renamed"
    assert client.get(f"/api/library/mappings/{made['id']}").json()["first"] == [
        {"source": {"code": "u-new"}, "target": {"code": "ch4"}}]
    assert "u-new" in client.get(f"/api/library/mappings/{made['id']}/csv").text
    left = client.post(f"/api/library/mappings/{again['id']}/delete").json()
    assert sorted(m["name"] for m in left) == ["Renamed", "map"]
    assert client.get("/api/library/mappings/../../x").status_code == 404


def test_the_inventory_and_the_coverage_of_a_database(project, client, tmp_path):
    folder = str(project)
    copied = client.post("/api/library/methods/copy", json={"folder": folder, "project": "toy", "methods": [list(GWP)]}).json()
    # A model with a flow the project names otherwise, and one on a flow no process exchanges
    model = add_model(client, ["Mine", "gaps"], [
        {"database": "bio", "code": "co2", "cf": 1}, {"database": "new", "code": "u-new", "name": "Methane, fossil", "cf": 30},
        {"database": "bio", "code": "water", "cf": 2}])

    found = client.get("/api/library/inventory", params={"folder": folder}).json()
    assert [(p["name"], p["methods"], p["databases"]) for p in found["projects"] if p["methods"]] == [("toy", 1, ["bg"])]
    assert found["models"] == [{"name": list(GWP), "unit": "kg CO2-eq", "projects": ["toy"], "built": [],
                                "library": [copied["added"][0]["id"]]}]
    assert found["used"] == {}

    body = {"folder": folder, "project": "toy", "database": "bg",
            "models": [{"id": model["id"]}, {"method": list(GWP), "from": ["toy"]}, {"method": ["no", "such"]}]}
    cover = client.post("/api/library/coverage", json=body).json()
    assert cover["databases"] == ["bg", "bio"] and cover["flows"] == 2
    assert cover["models"][0] == {"total": 3, "matched": 2, "mapped": 0, "used": 1}
    assert cover["models"][1] == {"total": 2, "matched": 2, "mapped": 0, "used": 2}
    assert "error" in cover["models"][2]

    read = client.post("/api/library/coverage/factors", json={**body, "models": [{"id": model["id"]}]}).json()
    assert [f["code"] for f in read["unmatched"]] == ["u-new"] and read["mapped"] == [] and "u-new" in read["template"]
    # The other way round: methane is exchanged (by both processes) and the model has no factor on it
    assert read["flows"] == 2
    assert [(f["code"], f["exchanges"], f["elsewhere"]) for f in read["uncharacterised"]] == [("ch4", 2, False)]
    # The template filled, imported, and chosen
    path = tmp_path / "filled.csv"
    path.write_text("source database,source code,target database,target code\nnew,u-new,bio,ch4\n", encoding="utf-8")
    mapping = client.post("/api/library/mappings/import", json={"path": str(path)}).json()
    cover = client.post("/api/library/coverage", json={**body, "mappings": [mapping["id"]]}).json()
    assert cover["models"][0] == {"total": 3, "matched": 3, "mapped": 1, "used": 2}
    read = client.post("/api/library/coverage/factors",
                       json={**body, "models": [{"id": model["id"]}], "mappings": [mapping["id"]]}).json()
    assert [(f["code"], f["to"][0]["code"], f["to"][0]["used"]) for f in read["mapped"]] == [("u-new", "ch4", True)]
    assert read["uncharacterised"] == []
    # An impact method: its models together, by biosphere database, and the flows none captures
    models = [{"id": model["id"]}, {"method": ["no", "such"]}]
    whole = client.post("/api/library/coverage/method", json={**body, "models": models}).json()
    assert (whole["flows"], whole["exchanges"], whole["captured"], whole["captured_exchanges"], whole["mapped"]) == (2, 4, 1, 2, 0)
    assert whole["biospheres"] == [{"database": "bio", "flows": 2, "captured": 1, "mapped": 0, "exchanges": 4,
                                    "captured_exchanges": 2}]
    assert whole["models"][0] == {"used": 1} and "error" in whole["models"][1]
    assert [(f["code"], f["database"], f["exchanges"]) for f in whole["missed"]] == [("ch4", "bio", 2)]
    whole = client.post("/api/library/coverage/method", json={**body, "models": models, "mappings": [mapping["id"]]}).json()
    assert (whole["captured"], whole["mapped"], whole["missed"]) == (2, 1, [])
    # Together with the project's model, which has methane, nothing is missed
    whole = client.post("/api/library/coverage/method",
                        json={**body, "models": [{"id": model["id"]}, {"method": list(GWP), "from": ["toy"]}]}).json()
    assert [m["used"] for m in whole["models"]] == [1, 2] and whole["captured"] == 2 and whole["missed"] == []
    assert client.post("/api/library/coverage/method", json={**body, "models": []}).status_code == 400
    assert client.post("/api/library/coverage", json={**body, "database": "nope"}).status_code == 400


@pytest.mark.slow
def test_a_build_with_a_mapping_file(project, client, tmp_path):
    folder = str(project)
    model = add_model(client, ["Mine", "methane"], [{"database": "new", "code": "u-new", "name": "Methane, fossil", "cf": 100}])
    path = tmp_path / "map.csv"
    path.write_text("source code,target code\nu-new,ch4\n", encoding="utf-8")
    mapping = client.post("/api/library/mappings/import", json={"path": str(path)}).json()
    name = ["library", "Mine", "methane"]
    params = {"folder": folder, "project": "toy", "database": "bg"}
    listed = client.get("/api/brightway/methods", params=params).json()
    assert listed["library"][0]["matched"] == 0 and listed["mappings"] == []
    assert [m["id"] for m in listed["mapping_files"]] == [mapping["id"]]
    listed = client.get("/api/brightway/methods", params={**params, "mappings": mapping["id"]}).json()
    assert (listed["library"][0]["matched"], listed["library"][0]["mapped"]) == (1, 1)

    body = {"brightway": folder, "project": "toy", "database": "bg"}
    job = wait(client, client.post("/api/load", json={**body, "methods": [list(GWP), name], "mappings": [mapping["id"]]}).json())
    assert job["status"] == "done", job

    def impact(key):
        found = client.post(f"/db/{key}/api/search", json={"text": "feed"}).json()
        index = next(a["index"] for a in (found if isinstance(found, list) else found["results"]) if a["name"] == "feed")
        return client.get(f"/db/{key}/api/activity/{index}", params={"method": 1}).json()["cumulative_per_unit"]

    def state():
        projects = client.get("/api/brightway", params={"folder": folder, "refresh": True}).json()["projects"]
        return next(d for d in next(p for p in projects if p["name"] == "toy")["databases"] if d["name"] == "bg")["model"]

    assert np.isclose(impact(job["key"]), 1.0) and not state()["outdated"]
    # The project remembers the mapping files: offered again, and kept by a rebuild that names none
    assert client.get("/api/brightway/methods", params=params).json()["mappings"] == [mapping["id"]]
    assert client.get("/api/library/inventory", params={"folder": folder}).json()["used"] == {model["id"]: ["toy"]}
    client.post("/api/unload", json={"key": job["key"]})
    job = wait(client, client.post("/api/load", json={**body, "rebuild": True}).json())
    assert job["status"] == "done" and np.isclose(impact(job["key"]), 1.0), job

    # Deleted: the build is outdated, and its rebuild drops the factor
    client.post(f"/api/library/mappings/{mapping['id']}/delete")
    assert state()["outdated"] == "a mapping file the database was built with was deleted"
    client.post("/api/unload", json={"key": job["key"]})
    job = wait(client, client.post("/api/load", json={**body, "rebuild": True}).json())
    assert job["status"] == "done" and np.isclose(impact(job["key"]), 0.0) and not state()["outdated"], job
