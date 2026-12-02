# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The left sidebar (Process explorer, Biosphere), the search, the title bar and the status bar's right end in the page's
script (no browser here)."""

import json
import shutil
import subprocess

import pytest

from lca_viewer.server import STATIC

from page_source import APP, body  # noqa: E402,F401

CSS = (STATIC / "style.css").read_text(encoding="utf-8")


def test_the_title_bar_holds_the_name_back_forward_closed_tabs_and_search():
    bar = body("TitleBar")
    assert 'class="title-bar"' in bar and "LCA Explorer" in bar and "v${version}" in bar
    order = [bar.index(f'class="{c}"') for c in ("app-name", "title-back", "title-forward")]
    order += [bar.index('className="title-closed"'), bar.index('class="title-search"')]
    assert order == sorted(order)
    assert "disabled=${nav.back === null}" in bar and "disabled=${nav.forward === null}" in bar
    app = body("App")
    # on the page and on the welcome page (there, the name alone), the version asked of the server
    assert "<${TitleBar} version=${version} nav=${nav} />" in app and "<${TitleBar} version=${version} />" in app
    assert "info?.version || appVersion" in app and 'serverRequest("/api/version")' in app
    # what it replaces is gone
    assert "sidebar-search" not in APP + CSS and "Open history" not in APP and "history-field" not in APP + CSS
    assert ".title-bar {" in CSS


def test_the_status_bar_keeps_the_notices_at_its_right():
    bar = APP[APP.index('<footer class="status-bar">'):APP.index("</footer>")]
    for notice in ["Rebuild required", "Rebuild failed", "staged change", "Reading exchanges…", "Exchanges not read"]:
        assert bar.index('<span class="spacer"></span>') < bar.index(notice), notice
    assert "app-name" not in bar and "welcome-settings" in body("App")


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_back_and_forward_go_through_the_windows_last_in_focus(tmp_path):
    script = tmp_path / "trail.mjs"
    script.write_text("const TRAIL_MAX = 50;\n" + body("windowOf") + body("visitTrail")
                      + body("trailStep").split("// ----")[0] + """
let tabs = ["a", "b", "c"], floating = [];
const openIn = (e) => windowOf(e, floating, tabs);
let trail = { list: [], at: -1 };
const seen = [];
const visit = (id) => { trail = visitTrail(trail, id, openIn); };
const step = (d) => { const i = trailStep(trail, d, openIn); return i === null ? null : trail.list[i]; };
const say = () => seen.push([trail.list.join(""), trail.at, step(-1), step(1)]);
visit("a"); say();
visit("b"); visit("b"); visit("c"); say();
trail = { ...trail, at: 1 }; visit("b"); say();  // back: the entries ahead are kept
visit("a"); say();                                // another window from there: they are dropped
visit("c"); tabs = ["a", "b"]; visit("b"); say(); // c closed: dropped, its neighbour focused
// a floating window showing f, then following a link to g: one entry
floating = [{ key: "w1", id: "f", back: [] }]; visit("f"); floating = [{ key: "w1", id: "g", back: [{ id: "f" }] }]; visit("g"); say();
// docked: the same window, a tab
floating = []; tabs = ["a", "b", "g"]; visit("g"); say();
const same = trail; visit("g"); seen.push(same === trail);
console.log(JSON.stringify(seen));
""", encoding="utf-8")
    result = subprocess.run(["node", str(script)], capture_output=True, text=True, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == [
        ["a", 0, None, None], ["abc", 2, "b", None], ["abc", 1, "a", "c"], ["aba", 2, "b", None],
        ["abab", 3, "a", None], ["ababg", 4, "b", None], ["ababg", 4, "b", None], True]


def test_the_panels_of_the_left_sidebar():
    side = body("LeftSidebar")
    panels = APP[APP.index("const SIDEBAR_PANELS = ["):]
    panels = panels[:panels.index("\n")]
    assert panels.index('["explorer", "Process explorer", "explorer"]') < panels.index('["biosphere", "Biosphere", "biosphere"]')
    assert "TabsPanel" not in APP and '"Tabs"' not in panels
    assert "<${ProcessExplorer}" in side and "<${BiospherePanel}" in side
    # what the browser kept of the Tabs panel opens the explorer
    assert '["processes", "compare", "view"].includes(t) ? "explorer"' in body("App")
    # the explorer's rules have their slot in the Rules panel
    assert "[...tabs, EXPLORER].map(" in side


def test_the_process_explorer_is_the_tree_of_a_process_window():
    explorer = body("ProcessExplorer")
    assert "<${TabTree} id=${EXPLORER} explorer" in explorer and "<${PanelSearch}" in explorer
    # a result: a double-click (Enter) makes it the root, with Ctrl/⌘ a tab; a right-click its floating window
    assert "ROOT_SETTERS[EXPLORER]?.(p)" in explorer and "const use = (p, inTab) => (inTab ? onOpenTab(EXPLORER, p) : choose(p));" in explorer
    assert "onUse=${use} onOpen=" in explorer and "onSelect" not in explorer
    tree = body("TabTree")
    # no window round it; its view is its own, kept with its state, and not what new tabs start with
    assert "? (root ? treeNode : html`<${EmptyState}>" in tree
    assert "if (!explorer) saveViewPreferences(" in tree
    assert "...(explorer ? { view: ownView, display, orientation } : {})" in tree
    # a row is used in a tab, the tree keeping its root; t and w are the tabs'
    assert "if (inTab || explorer) onOpenTab(id, row.meta);" in tree
    assert '(key === "t" || key === "w") && !e.shiftKey && !explorer' in tree
    # keys: a press in it takes them, a press in a window or hiding its panel gives them back; v follows them
    app = body("App")
    assert "const focusExplorer = () => { setKeyboardOwner(EXPLORER); setExplorerLast(true); };" in app
    assert "if (!explorerShown && keyboardOwner === EXPLORER)" in app
    assert "keyboardOwner === EXPLORER && explorer ? EXPLORER" in app


def test_the_search_finds_the_three_kinds_and_opens_them():
    kinds = APP[APP.index("const KINDS = ["):]
    kinds = kinds[:kinds.index("\n")]
    for kind in ['"process", "Processes"', '"flow", "Elementary flows"', '"model", "Impact models"']:
        assert kind in kinds, kind
    search = body("GlobalSearch")
    assert 'target: "flows"' in search and "<${QueryBuilder}" in search
    assert "onClick=${() => use({ kind, item })}" in search and "onContextMenu=${(e) => float({ kind, item }, e)}" in search
    assert "e.stopPropagation();" in search  # its keys reach no tree
    app = body("App")
    assert 'e.key.toLowerCase() === "k" && openSearch()' in app and 'e.key === "s"' in app
    assert "<${GlobalSearch} open=${searching}" in app
    # an empty tab takes the result; a new tab opens the search
    assert "if (!isEmptyTab(tab))" in app and app.index("    add: (paneId) => {") < app.index("      openSearch();")


def test_the_biosphere_panel_searches_the_flows_and_opens_them():
    panel = body("BiospherePanel")
    assert '{ target: "flows", text: text.trim(), predicate, limit: LIMIT }' in panel
    assert "fields=${info.flow_query_fields} flows" in panel
    # a click selects; a double-click (Enter) opens a tab, a right-click (Space) a floating window
    assert "onUse=${(f) => onOpenTab(f)} onOpen=" in panel and "onSelect" not in panel


def test_the_three_panels_search_alike():
    head = body("PanelSearch")
    assert "<${QueryBuilder}" in head and 'type="search"' in head and "Clear filters" in head and "Names</button>" in head
    for panel in ("ProcessExplorer", "BiospherePanel", "MethodMenu"):
        assert "<${PanelSearch}" in body(panel), panel
    # the Methods panel's list has no section round it, no filter box of its own, and opens a model in a tab
    menu = body("MethodMenu")
    assert "<${Fold}" not in menu and "filter=${false}" in menu and "unfolded=${searching}" in menu
    # the search of the page filters the impact models too
    assert "findModels(info.methods, text, all ? null : modelPredicate)" in body("GlobalSearch")


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_search_of_impact_models(tmp_path):
    # words in the name or unit, and conditions on the impact method, the name, the indicator and the unit
    chunk = APP[APP.index("const MODEL_FIELDS = "):APP.index("// The fields of the conditions (``QueryBuilder``")]
    script = tmp_path / "models.mjs"
    script.write_text(chunk + body("modelMatches") + body("findModels") + """
const familyKey = (m) => m.name[0];
const methodPath = (m) => ({ indicator: m.name.slice(2).join(" | ") });
const methodTitle = (m) => `${m.name.join(" | ")} [${m.unit}]`;
const wordsOf = (text) => text.toLowerCase().split(/\\s+/).filter(Boolean);
const methods = [{ name: ["EF v3.1", "climate change", "GWP100"], unit: "kg CO2-Eq" },
  { name: ["EF v3.1", "water use", "deprivation"], unit: "m3" }, { name: ["IPCC 2021", "climate change", "GWP100"], unit: "kg CO2-Eq" }];
const find = (text, p = null) => findModels(methods, text, p);
console.log(JSON.stringify([find(""), find("climate"), find("m3 water"), find("climate", { field: "method", op: "eq", value: "ef v3.1" }),
  find("", { any: [{ field: "unit", op: "eq", value: "m3" }, { field: "method", op: "contains", value: "IPCC" }] }),
  find("", { field: "indicator", op: "in", value: ["deprivation"] }), find("", { field: "name", op: "regex", value: "(" })]));
""", encoding="utf-8")
    result = subprocess.run(["node", str(script)], capture_output=True, text=True, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == [[0, 1, 2], [0, 2], [1], [0], [1, 2], [1], []]
