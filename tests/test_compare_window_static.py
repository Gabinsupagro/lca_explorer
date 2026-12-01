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
    assert '<div class="top-right"></div>' in app
    assert ".mode-switch" not in CSS and ".app.comparing" not in CSS
    assert "KeyedLabel" not in APP and "key-hint" not in CSS
    # a window does not take the keys away from the trees
    assert "setKeyboardOwner" not in module("compare.js")
    assert '["c", "The compare window of the process window in focus' in APP and "Compare mode" not in APP


def test_a_compare_window_is_a_window_floating_or_docked_with_no_tree():
    app = body("App")
    assert "const compareOf = (id)" in app
    assert "const treeless = (id) => !!(flowOf(id) || modelOf(id) || compareOf(id));" in app
    assert "<${CompareTab} key=${id}" in app and "h(CompareTab, { ...props, tabs: processTabs })" in app
    # the process windows it compares: tabs and floating windows with a process; compare windows have none
    assert "const processTabs = windowIds.filter((id) => states.current[id]?.root)" in app
    # kept with the workspace: its state saved as a tab's, its title restored, in the history of what was closed
    assert "onSave(id, { compare })" in body("CompareTab")
    assert "s?.compare ? compareTitle(saved.tabs[s.compare.from]?.root)" in app and "snap.state?.compare" in app
    # the Methods panel opens the impact model window while it has the focus
    assert "MODEL_WINDOW_OPENERS[id] =" in body("CompareTab")
    window = body("CompareWindow")
    assert "<${Window} docked=${docked}" in window and 'className="compare-window"' in window and "onDock=${onDock}" in window
    # *Compare with* above the panel bar and the panels of the former mode
    assert window.index("<${CompareWith}") < window.index("<${ComparisonView}")
    assert "<${PanelBar}" in body("ComparisonView")
    for label in ["Compare contributions", "Cascade", "Multi indicator matrix"]:
        assert f'"{label}"' in module("compare.js"), label
    # its frame, tab and focus field take its colour and name
    assert ".kind-compare, .compare-window { --kind: var(--kind-compare); }" in CSS
    assert 'title?.compare ? "compare"' in module("workspace.js") and "if (title.compare)" in body("focusLabel")
    assert '"compare" : "process"' in body("TabsPanel")  # listed in the Tabs panel, with its icon


def test_a_hidden_compare_tab_computes_nothing():
    view = body("ComparisonView")
    assert "if (!active || pending || body.entries.length < 2 || data?.key === key) return;" in view
    assert "${!active ? null :" in view and "${active && html`<${CompareWith}" in body("CompareWindow")
    assert "active=${visible}" in body("CompareTab")
    # each compare window keeps its own selection, panel and options
    assert "useState(() => initial?.state?.compare || initial?.compare || {})" in body("CompareTab")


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
    code = app[app.index("  function openCompare(from) {"):app.index("  // The process window in focus (a floating one")]
    script = """
const states = { current: { p1: { root: {} }, p2: { root: {} }, f1: { flow: {} } } }, starts = { current: {} };
let floating = [], focused = null, n = 0;
const log = [];
const current = { current: { layout: { tabs: ["p1", "p2"] }, floating } };
const compareOf = (id) => states.current[id]?.compare || starts.current[id]?.compare || null;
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
console.log(JSON.stringify([first, made, again, other, floating.length, log, openCompare("f1"), openCompare(null)]));
"""
    first, made, again, other, left, log, flow, none = run_node(script)
    assert first is True
    assert made == [1, {"compare": {"from": "p1", "baseline": "p1"}}, True]
    assert again == [1, 1, True]
    assert other == 2 and left == 1
    assert log == [["select", "pane", "t3"], ["focus", "pane"]]
    assert flow is False and none is False  # not a process window


@needs_node
def test_all_processes_are_compared_at_first_against_the_one_it_was_opened_from():
    script = body("compareSelection") + """
const compareLabels = () => ({ short: {}, full: {}, common: null });
const tabs = [{ id: "a" }, { id: "b" }, { id: "c" }];
const read = (c) => { const s = compareSelection(tabs, c); return [s.chosen.map((t) => t.id), s.baseline.id]; };
console.log(JSON.stringify([read({ from: "b", baseline: "b" }), read({ from: "gone", baseline: "gone" })]));
"""
    assert run_node(script) == [[["a", "b", "c"], "b"], [["a", "b", "c"], "a"]]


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
