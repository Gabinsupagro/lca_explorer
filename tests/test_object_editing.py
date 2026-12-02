"""Elementary flows and models of the methods library edited from their windows: staged, applied, built again."""

import time

import pytest
from test_editing import GWP, project, project_template  # noqa: F401  (the toy Brightway project and its fixtures)

from lca_viewer import editing, sources


def wait(client, job):
    for _ in range(900):
        if job["status"] != "running":
            return job
        time.sleep(0.1)
        job = client.get(f"/api/jobs/{job['id']}").json()
    raise AssertionError("job still running")


def co2(project):
    from lca_viewer.methods_library import project_flows

    return next(f for f in project_flows(project, "toy") if f["code"] == "co2")


def test_a_flow_is_changed_in_place(project):
    node = co2(project)["id"]
    read = sources.read_flow(project, "toy", node)
    assert (read["database"], read["name"], read["categories"], read["cas"]) == ("bio", "Carbon dioxide, fossil", ["air"], "")
    editing.apply_changes("toy", [{"kind": "flow", "title": "Edit flow", "spec": {
        "database": "bio", "code": "co2", "was_fields": {}, "fields": {"note": "checked"},
        "set": {"name": "CO2, fossil", "categories": ["air", "urban"], "cas": "124-38-9", "synonyms": ["carbon dioxide"]}}}])
    after = sources.read_flow(project, "toy", node)
    assert (after["name"], after["categories"], after["cas"]) == ("CO2, fossil", ["air", "urban"], "124-38-9")
    assert after["synonyms"] == ["carbon dioxide"] and after["fields"] == {"note": "checked"} and after["unit"] == "kilogram"
    editing.apply_changes("toy", [{"kind": "flow", "spec": {"database": "bio", "code": "co2", "set": {"cas": ""}, "fields": {}}}])
    cleared = sources.read_flow(project, "toy", node)
    assert cleared["cas"] == "" and cleared["fields"] == {} and cleared["name"] == "CO2, fossil"


@pytest.mark.parametrize("spec, error", [
    ({"database": "bio", "code": "co2", "set": {"unit": "ton"}}, "cannot be changed"),
    ({"database": "bio", "code": "co2", "set": {"name": " "}}, "needs a name"),
    ({"database": "bg", "code": "elec", "set": {"name": "x"}}, "not an elementary flow"),
    ({"database": "bio", "code": "none", "set": {"name": "x"}}, "No flow"),
])
def test_what_a_flow_cannot_become(project, spec, error):
    with pytest.raises(ValueError, match=error):
        editing.apply_changes("toy", [{"kind": "flow", "spec": spec}])


@pytest.mark.slow
def test_flows_and_library_models_are_staged_applied_and_built(project, tmp_path):
    from fastapi.testclient import TestClient

    from lca_viewer.server import create_server

    client = TestClient(create_server(tmp_path / "data"))
    folder, where = str(project), {"folder": str(project), "project": "toy"}
    flow = co2(project)
    copied = client.post("/api/library/methods/copy", json={**where, "methods": [list(GWP)]}).json()
    made = copied["added"][0]
    name = made["model_name"]
    job = wait(client, client.post("/api/load", json={"brightway": folder, "project": "toy", "methods": [list(GWP), name]}).json())
    assert job["status"] == "done", job
    key = job["key"]

    # the flow and the library model as their windows read them
    items = client.post(f"/db/{key}/api/category", json={"method": 1}).json()["items"]
    assert [i["node"] for i in items] == [str(flow["id"])]  # as text: node ids are over 2**53
    read = client.get("/api/brightway/flow", params={**where, "id": flow["id"]}).json()
    assert read["name"] == "Carbon dioxide, fossil" and not read["locked"]
    model = client.get("/api/brightway/model-edit", params={**where, "name": __import__("json").dumps(name)}).json()
    assert [(f["code"], f["cf"], f["nodes"]) for f in model["factors"]] == [("co2", 1.0, [str(flow["id"])])]
    on_flow = client.post("/api/brightway/flow-factors", json={**where, "node": flow["id"], "names": [name]}).json()["models"]
    assert [len(m["factors"]) for m in on_flow] == [1]

    changes = [
        {"kind": "flow", "title": "Edit flow", "database": "bio", "code": "co2",
         "spec": {"database": "bio", "code": "co2", "set": {"name": "CO2, fossil"}}},
        {"kind": "model", "title": "Edit model", "database": "library", "code": made["id"],
         "spec": {"id": made["id"], "unit": "kg", "set": [{**model["factors"][0], "cf": 2}], "remove": []}},
    ]
    for change in changes:
        staged = client.post("/api/brightway/staged", json={**where, "change": change})
        assert staged.status_code == 200, staged.json()
    assert "bio" in staged.json()["affected"] and "library" not in staged.json()["affected"]
    bad = {**changes[1], "spec": {"id": "nowhere"}}
    assert client.post("/api/brightway/staged", json={**where, "change": bad}).status_code == 400
    assert client.get(f"/api/library/methods/{made['id']}").json()["factors"][0]["cf"] == 1  # nothing written yet

    done = wait(client, client.post("/api/brightway/apply", json=where).json())
    assert done["status"] == "done" and done["applied"] == 2, done
    assert client.get("/api/brightway/staged", params=where).json()["changes"] == []
    key = done["key"]
    shown = client.get(f"/db/{key}/api/flow/0").json()
    assert shown["name"] == "CO2, fossil"
    info = client.get(f"/db/{key}/api/info").json()
    k = next(i for i, m in enumerate(info["methods"]) if m["name"] == name)
    assert info["methods"][k]["unit"] == "kg"
    assert client.post(f"/db/{key}/api/category", json={"method": k}).json()["items"][0]["a"]["max"] == 2

    # a flow changed without rebuilding: the project says it is out of date
    client.post("/api/brightway/staged", json={**where, "change": {**changes[0], "spec": {**changes[0]["spec"], "set": {"formula": "CO2"}}}})
    done = wait(client, client.post("/api/brightway/apply", json={**where, "rebuild": False}).json())
    assert done["status"] == "done", done
    outdated = next(d["outdated"] for d in client.get("/api/loaded").json() if d["key"] == key)
    assert "bio changed" in outdated

    # a model alone: the project is built again with it, its databases left as they are
    client.post("/api/brightway/staged", json={**where, "change": {**changes[1], "spec": {"id": made["id"], "set": [], "remove": [["bio", "co2"]]}}})
    done = wait(client, client.post("/api/brightway/apply", json=where).json())
    assert done["status"] == "done" and done["affected"] == [], done
    assert client.get(f"/api/library/methods/{made['id']}").json()["factors"] == []

    # a locked database keeps its flows
    client.post("/api/brightway/lock", json={**where, "database": "bio", "locked": True})
    refused = client.post("/api/brightway/staged", json={**where, "change": changes[0]})
    assert refused.status_code == 400 and "locked" in refused.json()["detail"]


@pytest.mark.slow
def test_an_impact_method_of_the_project_is_staged_applied_and_built(project, tmp_path):
    import json

    from fastapi.testclient import TestClient

    from lca_viewer.server import create_server

    client = TestClient(create_server(tmp_path / "data"))
    where = {"folder": str(project), "project": "toy"}
    job = wait(client, client.post("/api/load", json={"brightway": str(project), "project": "toy", "methods": [list(GWP)]}).json())
    assert job["status"] == "done", job
    read = client.get("/api/brightway/model-edit", params={**where, "name": json.dumps(list(GWP))}).json()
    assert [(f["code"], f["cf"], f["nodes"]) for f in read["factors"]] == [("co2", 1.0, [str(co2(project)["id"])])]

    change = {"kind": "model", "title": "Edit model", "database": "methods", "code": read["id"],
              "spec": {"project_method": list(GWP), "unit": "kg", "set": [{**read["factors"][0], "cf": 3}], "remove": []}}
    staged = client.post("/api/brightway/staged", json={**where, "change": change})
    assert staged.status_code == 200, staged.json()
    missing = {**change, "spec": {"project_method": ["no", "such"]}}
    assert client.post("/api/brightway/staged", json={**where, "change": missing}).status_code == 400

    done = wait(client, client.post("/api/brightway/apply", json=where).json())
    assert done["status"] == "done", done
    key = done["key"]
    info = client.get(f"/db/{key}/api/info").json()
    assert info["methods"][0]["unit"] == "kg"
    assert client.post(f"/db/{key}/api/category", json={"method": 0}).json()["items"][0]["a"]["max"] == 3
