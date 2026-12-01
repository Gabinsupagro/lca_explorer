# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""*Group* and *Merge* of the contribution lists (*By process*, *By flow*): the page's script (read as text, its pure
parts run in node), and the flows of the processes of a merged row."""

import json
import shutil

import pytest
from fastapi.testclient import TestClient

from lca_viewer.server import STATIC, create_app

from page_source import APP, body  # noqa: E402
from test_popups_static import filters_block, list_block, run_node  # noqa: E402

CSS = (STATIC / "style.css").read_text(encoding="utf-8")
needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="needs node")


def test_only_the_contribution_lists_group_and_merge_their_rows():
    assert APP.count("combine=${{") == 1 and APP.count("nested=${{") == 1
    contributions = body("ContributionList")
    assert 'id: "group", label: "Group"' in contributions and 'id: "merged", label: "Merge"' in contributions
    assert "takes: (it) => !it.combined" in contributions  # a row is in one group or merged row only
    assert "not those in others (raise the cut-off to list more)" in contributions
    assert "the tree and the rules stay as they are" in contributions
    assert 'it.combined?.kind === "group" ? it.members : null' in contributions  # a merged row does not unfold
    assert "<${RenameInput}" in contributions and '"Ungroup" : "Unmerge"' in contributions
    # the uncharacterised flows have no impact to sum, and amounts in different units do not add up
    assert "combine" not in body("CoverageList")
    assert ".contribution-list .combined-actions" in CSS


def test_the_buttons_are_beside_filter_and_wait_for_a_filter():
    plist = body("ListView")
    assert plist.index('togglePanel("filter")') < plist.index("combine.actions.map(combineButton)") < plist.index('togglePanel("sort")')
    assert '!filtering ? "Set a filter first (the box, or Filter)"' in plist and "taken.length < 2" in plist
    assert "disabled=${!!why}" in plist
    # the rows go to the owner with the filter in words, then the filter is cleared so that the result is seen
    assert "combine.run(id, taken, filterWords(text, conditions, byKey, textOf)); clear();" in plist
    assert "const taken = combine ? shown.filter(combine.takes) : [];" in plist


def test_the_chart_and_the_csv_file_show_the_rows_of_the_list():
    contributions = body("ContributionList")
    assert "const lines = items.flatMap(" in contributions
    assert "const bars = [...lines.map(" in contributions and "...lines.map(([it, group]) => [...csv.cells(it)" in contributions
    assert 'marks(["combined", "in group"])' in contributions


def test_the_rows_made_live_with_the_panel_of_the_process_and_are_not_saved():
    assert 'useCombined(root, "processes", String(method))' in body("ProcessContributions")
    assert 'useCombined(root, "flows", `${method}:${by}`)' in body("FlowContribution")
    kept = body("useCombined")
    assert "stamp" in kept and "savePreference" not in kept and "saveSetting" not in kept
    # all the rows are asked for only once some are made one
    assert "combined.length ? { ...asked, cut: ALL_ROWS } : null" in body("ProcessContributions")
    assert "combined.length ? { ...asked, cut: ALL_ROWS } : null" in body("FlowContribution")


@needs_node
def test_rows_made_one_add_up_and_leave_the_others_row_right():
    script = body("combineRows") + """
const keyOf = (r) => r.id;
const row = (id, impact, unit, amount) => ({ id, name: id, impact, unit, amount, flows: [id] });
const items = [row("a", 5, "kg", 1), row("b", 3, "kg", 2), row("c", -2, "MJ", 4), row("d", 1, "kg", 8)];
const others = { count: 2, impact: 0.75 };
const every = [...items, row("e", 0.5, "kg", 16), row("f", 0.25, "kg", 32)];
const brief = ({ rows, others }) => ({ rows: rows.map((r) => [r.name, r.impact, r.amount ?? null, r.combined ? r.unit : "-"]), others });
const make = (name, keys) => ({ id: name, kind: "group", name, keys });
const same = combineRows(items, others, null, [], keyOf);
const one = combineRows(items, others, null, [make("bd", ["b", "d"])], keyOf);
const mixed = combineRows(items, others, null, [make("ac", ["a", "c"]), make("bd", ["b", "d"])], keyOf);
// the cut-off lists fewer rows: a member under it comes from every row, and out of others
const cut = combineRows(items.slice(0, 2), { count: 4, impact: -0.25 }, every, [make("bd", ["b", "d"])], keyOf);
const last = combineRows(items.slice(0, 1), { count: 5, impact: 2.75 }, every, [make("all", ["b", "c", "d", "e", "f"])], keyOf);
console.log(JSON.stringify({ same: same.rows === items && same.others === others, one: brief(one), mixed: brief(mixed),
  flows: mixed.rows[1].flows, members: mixed.rows[1].members.map((r) => r.id), cut: brief(cut), last: brief(last) }));
"""
    found = json.loads(run_node(script))
    assert found["same"]
    # sorted with the others, by |impact|; units agree: the amounts add up
    assert found["one"] == {"rows": [["a", 5, 1, "-"], ["bd", 4, 10, "kg"], ["c", -2, 4, "-"]],
                            "others": {"count": 2, "impact": 0.75}}
    # units that differ: no amount
    assert found["mixed"]["rows"] == [["bd", 4, 10, "kg"], ["ac", 3, None, ""]]
    assert found["flows"] == ["a", "c"] and found["members"] == ["a", "c"]  # its rows, the largest |impact| first
    assert found["cut"] == {"rows": [["a", 5, 1, "-"], ["bd", 4, 10, "kg"]], "others": {"count": 3, "impact": -1.25}}
    total = lambda rows, others: sum(r[1] for r in rows) + others["impact"]  # noqa: E731
    assert total(**found["cut"]) == pytest.approx(5 + 3 - 0.25)  # as listed before: nothing counted twice
    assert found["last"]["others"] == {"count": 0, "impact": 0}
    assert total(**found["last"]) == pytest.approx(5 + 2.75)


@needs_node
def test_a_row_made_one_is_named_after_the_filter():
    script = list_block() + filters_block() + """
const cols = new Map([
  ["name", { key: "name", label: "Process", value: (r) => r.name }],
  ["share", { key: "share", label: "Share", kind: "share", value: (r) => r.share }],
]);
const group = (combinator, items) => ({ id: 0, combinator, items });
const c = (field, op, value) => newCondition(field, op, value);
const words = (text, g) => filterWords(text, g, cols, (r) => r.name);
console.log(JSON.stringify([
  words(" electricity ", group("all", [])),
  words("", group("all", [c("*", "contains", "coal")])),
  words("", group("all", [c("share", "gt", "5"), c("name", "contains", "")])),
  words("market", group("any", [c("name", "eq", "wheat"), c("name", "startswith", "fl")])),
  words("", group("none", [c("name", "contains", "water"), group("all", [c("share", "lt", "1"), c("name", "ne", "x")])])),
  words("", group("all", [c("share", "gt", "abc")])),
]));
"""
    assert json.loads(run_node(script)) == [
        "electricity", "coal", "Share > 5 %", "market and (Process is wheat or Process starts with fl)",
        "not (Process contains water or (Share < 1 % and Process is not x))", ""]


def test_the_flows_of_several_processes_are_their_own_emissions_summed(linear_chain_model):
    client = TestClient(create_app(linear_chain_model))
    asked = {"root": 2, "method": 0}
    # 1 kg bread: the wheat contributes 0.8, the flour 0.4
    found = client.post("/api/flows/of-process", json={**asked, "activities": [0, 1, 1]}).json()
    assert found["total"] == pytest.approx(1.2)
    assert sum(f["impact"] for f in found["flows"]) + found["others"]["impact"] == pytest.approx(1.2)
    one = [client.post("/api/flows/of-process", json={**asked, "activity": i}).json()["total"] for i in (0, 1)]
    assert sum(one) == pytest.approx(1.2)
    assert client.post("/api/flows/of-process", json=asked).status_code == 400
    assert client.post("/api/flows/of-process", json={**asked, "activities": [0, 99]}).status_code == 404
    assert client.post("/api/flows/of-process", json={**asked, "activities": [-1]}).status_code == 404
