"""The preview of staged amounts against a rebuild after the changes are written (needs Brightway)."""

import copy

import numpy as np
import pytest

from lca_viewer import editing, preview, project_cache, sources

from test_editing import (GWP, as_spec, farm, farm_template, project, project_template, spec,  # noqa: F401
                          use_folder)

TOLERANCE = 1e-6  # amounts are float32 in Brightway's matrices


def build(folder, cache):
    project_cache.build("toy", None, [GWP], cache, log=None)
    return project_cache.load(cache)


def database_file(folder):
    return sources.project_dir(folder, "toy") / "lci" / "databases.db"


def results(model) -> dict:
    """The result of each process, and its inventory column, by its key."""
    keys = zip(model.activities["database"], model.activities["code"])
    return {key: float(model.G[j, 0]) for j, key in enumerate(keys)}


def edit(folder, database, code, change) -> dict:
    """A staged edit of a dataset: ``change(spec)`` made on what the form read."""
    read = sources.read_dataset(folder, "toy", database, code)
    new = copy.deepcopy(as_spec(read))
    change(new)
    return {"kind": "edit", "title": f"Edit {read['process']['name']}", "database": read["database"],
            "code": read["code"], "spec": new}


def amount(code, value):
    def change(new):
        next(e for e in new["exchanges"] if e["code"] == code)["amount"] = value
    return change


def check(folder, tmp_path, changes):
    """Preview ``changes``, write them, rebuild: the same results, and nothing written by the preview."""
    built = build(folder, tmp_path / "cache")
    before, A, B = results(built), built.A.copy(), built.B.copy()
    stored = database_file(folder).read_bytes()
    found = preview.preview(built, changes, database_file(folder))
    assert database_file(folder).read_bytes() == stored
    assert (built.A != A).nnz == 0 and (built.B != B).nnz == 0 and results(built) == before
    editing.apply_changes("toy", changes)
    rebuilt = build(folder, tmp_path / "cache")
    expected = results(rebuilt)
    if found.model is not None:
        assert results(found.model) == pytest.approx(expected, rel=TOLERANCE)
        for key, value in expected.items():  # the marked results are those that changed
            j = list(zip(found.model.activities["database"], found.model.activities["code"])).index(key)
            if not np.isclose(value, before[key], rtol=1e-6, atol=0):
                assert found.model.previewed[j], key
    return built, found, rebuilt, before


def test_amounts_of_a_multifunctional_process_used_by_another_database(project, farm, tmp_path):
    def change(new):
        amount("feed", 6)(new)
        amount("manure", 5)(new)  # waste to treatment, stored negative
        amount("co2", 1.5)(new)
        milk = next(p for p in new["products"] if p["name"] == "milk")
        milk["amount"], milk["allocation"] = 8, 60
        next(p for p in new["products"] if p["name"] == "meat")["allocation"] = 40

    changes = [edit(project, "my datasets", farm["farm"], change)]
    built, found, rebuilt, before = check(project, tmp_path, changes)
    assert found.changed == 2 and not found.left_out
    cheese = ("downstream", farm["cheese"])
    assert results(found.model)[cheese] != pytest.approx(before[cheese])
    assert preview.compare(preview.snapshot(found.model), rebuilt)["different"] == 0
    assert preview.compare(preview.snapshot(built), rebuilt)["different"] > 0  # a difference is reported


def test_background_amounts_waste_treatment_and_production_amount(project, farm, tmp_path):
    def of(code, product=None, co2=None):
        def change(new):
            if product is not None:
                new["products"][0]["amount"] = product
            if co2 is not None:
                amount("co2", co2)(new)
        return edit(project, "bg", code, change)

    # electricity: 4 kg made per operation; manure treatment: a waste, made in a negative amount; feed: its emission
    changes = [of("elec", product=4.0), of("manure", product=-2.0, co2=0.7), of("feed", co2=0.9)]
    built, found, rebuilt, before = check(project, tmp_path, changes)
    assert found.changed == 3 and found.affected == len(before)
    assert results(found.model)[("bg", "elec")] == pytest.approx(0.1 / 4, rel=TOLERANCE)
    assert results(found.model)[("bg", "manure")] == pytest.approx(-0.7 / 2, rel=TOLERANCE)  # per kg of the waste, negative
    assert not np.isclose(results(found.model)[("bg", "manure")], before[("bg", "manure")])


def test_exchanges_of_the_preview_show_the_new_amounts(project, farm, tmp_path):
    built = build(project, tmp_path / "cache")
    changes = [edit(project, "my datasets", farm["farm"], amount("feed", 6))]
    found = preview.preview(built, changes, database_file(project))
    keys = list(zip(built.activities["database"], built.activities["code"]))
    milk, feed = keys.index(("my datasets", farm["milk"])), keys.index(("bg", "feed"))
    taken = lambda model: [e["amount"] for e in model.exchange_details(milk) if e["row"] == feed and e["type"] != "biosphere"]
    assert taken(built) == pytest.approx([4 * 0.8]) and taken(found.model) == pytest.approx([6 * 0.8])


def test_what_the_preview_leaves_out_is_named(project, farm, tmp_path):
    def change(new):
        amount("feed", 6)(new)
        new["exchanges"] = [e for e in new["exchanges"] if e["code"] != "water"]
        new["exchanges"].append({"section": "technosphere", "database": "bg", "code": "elec", "amount": 1, "comment": ""})

    created = {"kind": "create", "title": "New compost", "spec": spec(database="scratch")}
    renamed = edit(project, "downstream", farm["cheese"], lambda new: new["process"].update(name="other name"))
    built = build(project, tmp_path / "cache")
    changes = [edit(project, "my datasets", farm["farm"], change), created, renamed]
    found = preview.preview(built, changes, database_file(project))
    assert found.changed == 2  # the amount of feed, in both allocated processes
    said = [f"{x['title']}: {x['what']}" for x in found.left_out]
    assert any("the exchange added: electricity" in s for s in said)
    assert any("the exchange removed: Water, river" in s for s in said)
    assert "New compost: a new dataset" in said
    assert any("no amount changed" in s for s in said)
    # nothing but what is left out: no preview at all
    assert preview.preview(built, [created, renamed], database_file(project)).model is None


def test_a_dataset_that_is_not_the_built_one_is_not_previewed(project, farm, tmp_path):
    built = build(project, tmp_path / "cache")
    editing.apply_changes("toy", [edit(project, "my datasets", farm["farm"], amount("feed", 9))])
    found = preview.preview(built, [edit(project, "my datasets", farm["farm"], amount("feed", 6))], database_file(project))
    assert found.model is None and "rebuild first" in found.left_out[0]["what"]


def test_waste_sent_to_a_treatment_whose_product_is_a_node_of_its_own(project, tmp_path):
    """As SimaPro imports write them: a positive functional input of the technosphere."""
    import bw2data as bd
    from bw2data.tests import _close_sqlite_handles

    bd.Database("sima").write({
        ("sima", "waste"): {"name": "slurry", "type": "product", "unit": "kilogram", "location": "FR"},
        ("sima", "treat"): {"name": "slurry treatment", "type": "process", "location": "FR", "exchanges": [
            {"input": ("sima", "waste"), "amount": 1, "type": "technosphere", "functional": True},
            {"input": ("bio", "co2"), "amount": 0.4, "type": "biosphere"}]},
        ("sima", "farm"): {"name": "pig farm", "type": "process", "unit": "kilogram", "location": "FR", "exchanges": [
            {"input": ("sima", "farm"), "amount": 1, "type": "production"},
            {"input": ("sima", "waste"), "amount": -3, "type": "technosphere"}]},
    })
    _close_sqlite_handles()

    built, found, rebuilt, before = check(project, tmp_path, [edit(project, "sima", "farm", amount("waste", 5))])
    farm_key = ("sima", "farm")
    assert before[farm_key] == pytest.approx(3 * 0.4, rel=TOLERANCE)
    assert results(found.model)[farm_key] == pytest.approx(5 * 0.4, rel=TOLERANCE)


def test_a_change_of_a_dataset_written_since_it_was_staged_is_not_made(project, farm, tmp_path):
    """The check before writing: the stamp of what was edited, against the project as it is."""
    change = edit(project, "bg", "elec", lambda new: new["products"][0].update(amount=4.0))
    change["stamp"] = sources.change_stamp(database_file(project), change)
    assert sources.changed_since_staged(database_file(project), [change]) == []
    other = edit(project, "bg", "elec", lambda new: new["products"][0].update(amount=5.0))
    editing.apply_changes("toy", [other])  # another program writes the same dataset
    assert sources.changed_since_staged(database_file(project), [change]) == [change["title"]]
    stored = database_file(project).read_bytes()
    with pytest.raises(ValueError, match="Changed in Brightway since staged"):
        editing.apply_changes("toy", [change])
    assert database_file(project).read_bytes() == stored


@pytest.mark.slow
def test_preview_discard_and_update_through_the_api(project, farm, tmp_path):
    """The open project shows the preview without anything written; discarding goes back; updating writes, rebuilds and
    compares; a dataset written in between stops both."""
    import time

    from fastapi.testclient import TestClient

    from lca_viewer.server import create_server

    def wait(job):
        for _ in range(900):
            if job["status"] != "running":
                return job
            time.sleep(0.1)
            job = client.get(f"/api/jobs/{job['id']}").json()
        raise AssertionError("job still running")

    client = TestClient(create_server(tmp_path / "data"))
    folder, where = str(project), {"folder": str(project), "project": "toy"}
    loaded = wait(client.post("/api/load", json={"brightway": folder, "project": "toy"}).json())
    assert loaded["status"] == "done", loaded
    key = loaded["key"]

    def elec() -> dict:
        found = client.post(f"/db/{key}/api/search", json={"text": "electricity"}).json()["results"]
        index = next(r["index"] for r in found if r["database"] == "bg")
        row = client.post(f"/db/{key}/api/rows", json={"root": [index], "method": 0}).json()["rows"][0]
        return {"impact": row["impacts"][0], "previewed": bool(row["meta"].get("previewed"))}

    def stage(amount_):
        change = edit(project, "bg", "elec", lambda new: new["products"][0].update(amount=amount_))
        return client.post("/api/brightway/staged", json={**where, "change": change}).json()

    assert client.post("/api/brightway/preview", json=where).status_code == 400  # nothing staged
    built = elec()
    view = stage(4.0)
    assert view["preview"] is None and view["changes"][0]["stamp"]
    stored = database_file(project).read_bytes()
    view = client.post("/api/brightway/preview", json=where).json()
    assert view["preview"]["changes"] == 1 and view["preview"]["processes"] == 1 and not view["preview"]["stale"], view
    assert database_file(project).read_bytes() == stored
    assert elec() == {"impact": pytest.approx(0.1 / 4, rel=TOLERANCE), "previewed": True}
    assert stage(5.0)["preview"]["stale"]  # edited since
    assert client.post("/api/brightway/preview/discard", json=where).json()["preview"] is None
    assert elec() == built
    assert len(client.get("/api/brightway/staged", params=where).json()["changes"]) == 1
    # Taking back the last change drops the preview too
    client.post("/api/brightway/preview", json=where)
    ids = [c["id"] for c in client.get("/api/brightway/staged", params=where).json()["changes"]]
    assert client.post("/api/brightway/staged/remove", json={**where, "id": ids[0]}).json()["preview"] is None
    assert elec() == built

    stage(4.0)
    client.post("/api/brightway/preview", json=where)
    job = wait(client.post("/api/brightway/apply", json=where).json())
    assert job["status"] == "done" and job["compares"] and job["key"] == key, job
    view = client.get("/api/brightway/staged", params=where).json()
    assert view["changes"] == [] and view["preview"] is None
    assert view["compared"]["processes"] and view["compared"]["different"] == 0, view["compared"]
    assert elec() == {"impact": pytest.approx(0.1 / 4, rel=TOLERANCE), "previewed": False}
    assert client.post("/api/brightway/compared/dismiss", json=where).json()["compared"] is None

    # Written by another program after being staged: neither previewed (rebuild first) nor made
    change = stage(2.0)["changes"][0]
    other = edit(project, "bg", "elec", lambda new: new["products"][0].update(amount=8.0))
    use_folder(project)
    editing.apply_changes("toy", [other])
    assert client.post("/api/brightway/preview", json=where).status_code == 409
    refused = client.post("/api/brightway/apply", json=where)
    assert refused.status_code == 409 and change["title"] in refused.json()["detail"]
