# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The compare window (opened by the compare icon of a process window), the dock icon of floating windows, and the Name
display in *Used by* and *Alternatives*. Checks of the page's script and styles (no browser here), and of the server
answers the page names processes from."""

import json
import shutil
import subprocess

import pytest
from fastapi.testclient import TestClient

from lca_viewer.model import BuiltDatabase
from lca_viewer.server import STATIC, create_app

from page_source import APP, body  # noqa: E402

CSS = (STATIC / "style.css").read_text(encoding="utf-8")
needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="needs node")


def module(name: str) -> str:
    return (STATIC / "js" / name).read_text(encoding="utf-8")


def run_node(script: str):
    result = subprocess.run(["node", "-e", script], capture_output=True, text=True, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def test_there_is_no_compare_mode_any_more():
    app = body("App")
    for gone in ["mode-switch", "comparing", "setMode", "setCompare", 'loadPreference("mode"', "<${ComparisonView}"]:
        assert gone not in app, gone
    assert "top-bar" not in APP and "top-bar" not in CSS
    assert ".mode-switch" not in CSS and ".app.comparing" not in CSS
    assert "KeyedLabel" not in APP and "key-hint" not in CSS
    # a window does not take the keys away from the trees
    assert "setKeyboardOwner" not in module("compare.js")
    assert '["c", "The compare window of the process, flow or impact model window in focus' in APP and "Compare mode" not in APP


def test_a_compare_window_is_a_window_floating_or_docked_with_no_tree():
    app = body("App")
    assert "const compareOf = (id)" in app
    assert "const treeless = (id) => !!(flowOf(id) || modelOf(id) || compareOf(id));" in app
    assert "h(CompareTab, { ...props, tabs: processTabs })" in app and "h(ObjectCompareTab, { ...props, windows: windowsOfKind(kind) })" in app
    assert "? compareTab(id, { key: id, id, info" in app
    # the process windows it compares: tabs and floating windows with a process; compare windows have none
    assert "const processTabs = windowIds.filter((id) => states.current[id]?.root)" in app
    # kept with the workspace: its state saved as a tab's, its title restored, in the history of what was closed
    assert "onSave(id, { compare })" in body("CompareTab")
    assert "compareTitle(saved.tabs[s.compare.from]?.root)" in app and "objectCompareTitle(s.compare.kind)" in app and "snap.state?.compare" in app
    # the Methods panel opens the impact model window while it has the focus
    assert "MODEL_WINDOW_OPENERS[id] =" in body("CompareTab")
    window = body("CompareWindow")
    assert "<${Window} docked=${docked}" in window and 'className="compare-window"' in window and "onDock=${onDock}" in window
    # what adds processes, the comparison list, then the panel bar and its panels
    assert window.index("<${ComparisonAdd}") < window.index("<${ComparisonList}") < window.index("<${ComparisonView}")
    assert "<${PanelBar}" in body("ComparisonView")
    for label in ["Compare contributions", "Cascade", "Multi indicator matrix"]:
        assert f'"{label}"' in module("compare.js"), label
    # its frame, tab and focus field take its colour and name
    assert ".kind-compare, .compare-window { --kind: var(--kind-compare); }" in CSS
    assert 'title?.compare ? "compare"' in module("workspace.js") and "if (title.compare)" in body("focusLabel")


def test_a_hidden_compare_tab_computes_nothing():
    view = body("ComparisonView")
    assert "if (!active || pending || body.entries.length < 2 || data?.key === key) return;" in view
    assert "${!active ? null :" in view and "${active && html`<${ComparisonList}" in body("CompareWindow")
    assert "active=${visible}" in body("CompareTab")
    # each compare window keeps its own list, selection, panel and options
    assert "useState(() => comparisonOf(initial?.state?.compare || initial?.compare || {}, tabs))" in body("CompareTab")


def test_the_compare_icon_is_beside_the_pencil_of_a_process_window_with_a_tree():
    header = body("WindowHeader")
    assert header.index("<${CompareButton}") < header.index("<${EditButton}") < header.index("<${MenuButton}")
    window = body("ProcessWindow")
    assert "compare=${full && info && windowKey ? { run: () => windows.compare(windowKey)," in window
    assert "compare=" not in body("DatasetWindow")
    # key c: the process window in focus, also a floating one
    app = body("App")
    assert 'if (e.key !== "c" && e.target.closest?.(".floating-window")) return;' in app
    assert "compareKey.current = () => openCompare(focusedWindow());" in app


@needs_node
def test_a_second_ask_shows_the_compare_window_already_open():
    app = body("App")
    code = app[app.index("  function openCompare(from) {"):app.index("  // The window in focus (a floating one")]
    script = """
const states = { current: { p1: { root: {} }, p2: { root: {} }, f1: { flow: {} } } }, starts = { current: {} };
let floating = [], focused = null, n = 0;
const log = [];
const current = { current: { layout: { tabs: ["p1", "p2"] }, floating } };
const compareOf = (id) => states.current[id]?.compare || starts.current[id]?.compare || null;
const flowOf = (id) => states.current[id]?.flow || null, modelOf = (id) => states.current[id]?.model || null;
const panesOf = (l) => [{ id: "pane", tabs: l.tabs }];
const setFloating = (f) => { floating = f(floating); current.current.floating = floating; };
const setFloatFocus = (k) => { focused = k; };
const setFocus = (p) => log.push(["focus", p]);
const actions = { select: (p, id) => log.push(["select", p, id]) };
const newId = (prefix) => `${prefix}${++n}`;
const sidebarEdge = () => 0;
""" + code + """
const first = openCompare("p1");                 // a new floating window, from p1 and its baseline
const made = [floating.length, starts.current[floating[0].id], focused === floating[0].key];
focused = null;
openCompare("p1");                               // the same one, brought to the front
const again = [floating.length, floating[0].raised, focused === floating[0].key];
openCompare("p2");                               // another process: another window
const other = floating.length;
const docked = floating[1].id;                   // docked: its tab is selected, nothing is opened
current.current.layout = { tabs: ["p1", "p2", docked] };
setFloating((list) => list.slice(0, 1));
openCompare("p2");
const before = floating.length;
const flow = openCompare("f1"), of = starts.current[floating[before].id];
console.log(JSON.stringify([first, made, again, other, before, log, [flow, of], openCompare(null)]));
"""
    first, made, again, other, left, log, flow, none = run_node(script)
    assert first is True
    assert made == [1, {"compare": {"from": "p1", "baseline": "p1"}}, True]
    assert again == [1, 1, True]
    assert other == 2 and left == 1
    assert log == [["select", "pane", "t3"], ["focus", "pane"]]
    assert flow == [True, {"compare": {"kind": "flow", "from": "f1", "baseline": "f1"}}]  # a flow: a compare window of flows
    assert none is False  # no window


@needs_node
def test_all_processes_are_compared_at_first_against_the_one_it_was_opened_from():
    script = body("compareSelection") + body("chosenOf") + """
const compareLabels = () => ({ short: {}, full: {}, common: null });
const tabs = [{ id: "a" }, { id: "b" }, { id: "c" }];
const read = (c) => { const s = compareSelection(tabs, c); return [s.chosen.map((t) => t.id), s.baseline.id]; };
console.log(JSON.stringify([read({ from: "b", baseline: "b" }), read({ from: "gone", baseline: "gone" })]));
"""
    assert run_node(script) == [[["a", "b", "c"], "b"], [["a", "b", "c"], "a"]]


def test_a_new_comparison_starts_empty_from_the_panel_bar():
    side = body("LeftSidebar")
    assert 'tools=${html`<button class="sidebar-compare" onClick=${onCompare}' in side and "<${CompareIcon} />" in side
    assert "onCompare=${() => floatCompare({ entries: [] })}" in body("App")
    # no comparison until two processes are compared; the empty list says how to fill it
    view = body("ComparisonView")
    assert "usable.length < 2 ?" in view and "Add at least two processes to compare" in view
    assert "chosen.length < 2 ?" in view and "Tick at least two processes to compare." in view


def test_processes_are_added_from_open_windows_a_search_and_alternatives():
    add = body("ComparisonAdd")
    assert "<${MenuButton}" in add and "add(others.map(windowEntry))" in add
    assert "<${ProcessSearch} root=${null}" in add and "onSelect=${addProcess}" in add
    # Enter and Esc of the search do not dock or close the window
    assert "e.stopPropagation()" in add and "onKeyDownCapture" in add
    alternatives = body("ComparisonAlternatives")
    assert "/alternatives?method=${method}" in alternatives and 'kind: "tick"' in alternatives
    assert "processEntry(a, amount, info.layout)" in alternatives  # compared at the amount of the one listed
    assert "removeEntries(c, [e.id])" in body("ComparisonList")


# The functions of the comparison list, run by node with stand-ins for what they take from other modules
LIST_STUBS = """
const processTitleOf = (r) => ({ name: r.name, location: r.location, reference_product: r.reference_product,
  database: r.database, index: r.index });
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
const TREE_OPTIONS = ["groupByRules"];
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let n = 0;
const newId = (prefix) => `${prefix}${++n}`;
const preferredView = () => ({ groupByRules: false, columns: [] });
const preferredStart = () => ({ display: "list", cutoff: 5, cutoffBasis: "total" });
const win = (id, index, more = {}) => ({ id, state: { root: { index, name: `p${index}`, location: "FR", database: "db",
  code: `c${index}` }, amount: 1, expanded: [`${index}`], rules: [{ scope: "*", name: "shared" }, { scope: "1/2", name: "own" }],
  layout: "A", method: 3, ...more } });
"""


def run_list(script: str):
    return run_node(LIST_STUBS + body("entryState") + body("comparisonOf") + body("followWindows") + script)


@needs_node
def test_a_comparison_saved_in_the_former_format_opens_with_the_open_windows():
    out = run_list("""
const windows = [win("a", 1), win("b", 2), win("c", 3)];
const old = comparisonOf({ from: "a", chosen: ["b", "a", "gone"], baseline: "b", panel: "difference" }, windows);
const seeded = comparisonOf({ from: "b", baseline: "b" }, windows);
const own = { entries: [] };
const of = (c, id) => c.entries.find((e) => e.id === id)?.win;
console.log(JSON.stringify([old.entries.map((e) => e.win), old.chosen.map((id) => of(old, id)), of(old, old.baseline), old.panel,
  old.from, seeded.entries.length, "chosen" in seeded, of(seeded, seeded.baseline), comparisonOf(own, windows) === own,
  old.entries[0].state.rules.map((r) => r.name), "method" in old.entries[0].state, old.entries[0].state.root.code]));
""")
    assert out == [["a", "b", "c"], ["b", "a"], "b", "difference", "a", 3, False, "b", True, ["own"], False, "c1"]


@needs_node
def test_closing_a_window_leaves_the_comparison_list_as_it_was():
    out = run_list("""
const windows = [win("a", 1), win("b", 2)];
const { entries } = comparisonOf({}, windows);
const changed = followWindows(entries, [win("a", 1, { amount: 7 }), windows[1]], "A");
const closed = followWindows(changed, [], "A");
const rebuilt = followWindows(changed, [win("a", 9, { layout: "old" })], "A");  // not restored yet: says nothing
const back = followWindows(changed, [win("a", 4)], "A");  // reopened (Undo), then given another process
console.log(JSON.stringify([followWindows(entries, windows, "A") === entries, changed.map((e) => e.state.amount),
  closed === changed, rebuilt === changed, closed.length, back[0].state.root.index, back[1] === changed[1]]));
""")
    assert out == [True, [7, 1], True, True, 2, 4, True]


@needs_node
def test_entries_are_added_compared_and_removed():
    out = run_list("""
let c = { entries: [] };
const [x, y, z] = [1, 2, 3].map((i) => processEntry({ index: i, name: `p${i}`, location: "FR" }, 2, "A"));
c = addEntries(c, [x, y]);
const all = c.chosen === undefined;  // all compared
c = addEntries({ ...c, chosen: [x.id], baseline: x.id }, [z]);
const added = c.chosen.length;
c = removeEntries(c, [x.id]);
console.log(JSON.stringify([all, added, c.entries.map((e) => e.state.root.index), c.chosen.length, c.baseline ?? null,
  y.win, y.state.amount, y.state.expanded, y.state.cutoff, y.state.rules]));
""")
    assert out == [True, 2, [2, 3], 1, None, None, 2, ["2"], 5, []]


@needs_node
def test_a_process_of_the_list_is_found_again_after_a_build():
    out = run_list("""
const p = (index, code, product = "flour") => ({ index, code, name: "mill", location: "FR", database: "db",
  reference_product: product });
const built = [p(0, "bran", "bran"), p(1, "other"), p(2, "flour")];
const request = async (url) => (url === "/api/search" ? { results: built } : built[Number(url.split("/").pop())]);
const info = { layout: "B", activities: built.length };
const state = { root: p(0, "flour"), amount: 3, expanded: ["0", "0/5"], pinned: ["0/5"], rules: [{ scope: "0" }], layout: "A" };
(async () => {
  const moved = await relocate(state, info);
  const gone = await relocate({ ...state, root: p(0, "x", "semolina") }, info);
  const kept = await relocate({ ...state, root: p(2, "flour"), layout: undefined }, info);
  console.log(JSON.stringify([moved.root.index, moved.expanded, moved.pinned, moved.rules, moved.amount, moved.layout, gone,
    kept.expanded]));
})();
""")
    assert out == [2, ["2"], [], [], 3, "B", None, ["0", "0/5"]]


def test_floating_windows_dock_by_an_icon_of_their_header():
    assert "<${DockButton} onDock=${onDock} />" in body("WindowHeader")
    assert 'aria-label="Dock into a tab"' in APP and "onClick=${() => onDock(null)}" in APP
    assert "onDock=${onDock}" in body("FloatingWindow") and "onDock" not in body("DockedWindow")
    # no menu entry any more in a header; the ⋯ of a header is drawn only with entries
    assert 'label: "Open in new tab"' not in body("ProcessWindow") + body("FlowWindow") + body("ModelWindow")
    assert "menu=" not in body("FlowWindow") and "menu=" not in body("CompareWindow")
    assert "${menu.length > 0 && html`<${MenuButton} items=${menu} />`}" in body("WindowHeader")
    assert "menu=${info && !exchange ? datasetMenu(" in body("ProcessWindow")
    # Ctrl/⌘+Enter stays
    for name in ["FlowWindow", "ModelWindow", "CompareWindow"]:
        assert '(e.ctrlKey || e.metaKey) && e.key === "Enter"' in body(name), name


def test_used_by_and_alternatives_are_named_by_the_name_display():
    row = body("ProcessRow")
    assert 'content=${processCell(item, "loc-chip")}' in row and "loc-chip\">${item.location}" not in row
    window = body("ProcessWindow")
    panels = window[window.index("const usersPanel = {"):window.index("// Characterisation: its total impacts")]
    # the names of the rows, their filter and their sort
    assert panels.count("value: processLabel") == 2
    assert "label: (u) => u.name" not in panels and "label: (a) => a.name" not in panels and ".name} ${" not in panels
    assert "useContext(PicksContext)" in window  # drawn again when the names change


def test_the_users_and_alternatives_carry_what_the_name_display_asks_for(grouping_model, tmp_path):
    # the rows below an expanded alternative are its inputs, from its exchanges (one recorded here: electricity into bread)
    grouping_model.exchanges = [(1, "technosphere", 5, {"amount": 0.5, "unit": "kWh"})]
    grouping_model.save(tmp_path)
    client = TestClient(create_app(BuiltDatabase.load(tmp_path)))
    users = client.get("/api/activity/5/users", params={"root": 0}).json()["users"]
    alternatives = client.get("/api/activity/1/alternatives").json()
    inputs = client.get("/api/activity/1/exchanges").json()["inputs"]
    assert users and alternatives["alternatives"] and inputs
    for item in [*users, alternatives["current"], *alternatives["alternatives"], *inputs]:
        for field in ["name", "reference_product", "location", "unit", "database", "activity_type", "isic", "cpc"]:
            assert field in item, field


def test_flows_and_impact_models_have_the_compare_window_and_the_pencil_of_a_process_window():
    for window, title in [("FlowWindow", "this flow beside"), ("ModelWindow", "this impact model beside")]:
        code = body(window)
        assert "windows.compare(windowKey)" in code and title in code and "edit=${edit" in code, window
    # the compare window of impact models took the place of *Compare with* in the impact model window
    assert "compare-with" not in body("ModelView") and "<select" not in body("ModelView")
    compare = body("ObjectCompareWindow")
    assert 'className="compare-window"' in compare and "<${Window} docked=${docked}" in compare
    # its flows: only their Factors and Information
    assert '[["factors", "Factors", "factors"], ["information", "Information", "information"]]' in module("object-compare.js")
    # each takes the open windows of its kind, with the state their component reads
    assert "state: states.current[id][kind]" in body("App")


def test_what_edit_mode_of_flows_and_impact_models_does_not_write():
    # an impact method of the project is staged like a library model, by name; it can also be copied into the library
    edit = body("useModelEdit")
    assert 'library ? "library" : "methods"' in edit and "project_method: true" in edit and "Edit a copy…" in edit
    # a flow's unit and type are shown, not typed
    form = body("FlowForm")
    assert 'row("unit"' not in form and "info.unit" in form
