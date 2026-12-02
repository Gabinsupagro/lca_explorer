# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The left sidebar (Processes, Biosphere), the search and the status bar's right end in the page's script (no
browser here)."""

import json
import shutil
import subprocess

import pytest

from lca_viewer.server import STATIC

from page_source import APP, body  # noqa: E402,F401

CSS = (STATIC / "style.css").read_text(encoding="utf-8")


def test_there_is_no_top_bar_and_the_app_is_named_in_the_status_bar():
    assert "<header" not in APP and "top-bar" not in APP + CSS and ".fu-input" not in APP + CSS
    assert "<h1>LCA Explorer</h1>" not in APP
    bar = APP[APP.index('<footer class="status-bar">'):APP.index("</footer>")]
    # at the right end: the notices of the project, then the name and the version
    for notice in ["Rebuild required", "Rebuild failed", "staged change", "Reading exchanges…", "Exchanges not read"]:
        assert bar.index('<span class="spacer"></span>') < bar.index(notice) < bar.index("app-name"), notice
    assert "LCA Explorer${version" in bar and "info?.version || appVersion" in body("App")
    # the welcome page has the same bar, with Settings, and asks the server for the version
    assert "welcome-settings" in body("App") and 'serverRequest("/api/version")' in body("App")


def test_the_panels_of_the_left_sidebar():
    side = body("LeftSidebar")
    panels = APP[APP.index("const SIDEBAR_PANELS = ["):]
    panels = panels[:panels.index("\n")]
    assert panels.index('["processes", "Processes", "processes"]') < panels.index('["biosphere", "Biosphere", "biosphere"]')
    assert "TabsPanel" not in APP and '"Tabs"' not in panels
    assert "<${ProcessesPanel}" in side and "<${BiospherePanel}" in side and 'class="sidebar-search"' in side
    # what the browser kept of the Process explorer or the Tabs panel opens the processes
    assert '["explorer", "compare", "view"].includes(t) ? "processes"' in body("App")
    # the tree of the former Process explorer is gone, with its slot of rules; a workspace that kept it still loads
    assert "ProcessExplorer" not in APP and "EXPLORER" not in APP and "${tabs.map((id) =>" in side
    assert "const { explorer: _former, ...tabs } = saved.tabs || {};" in body("App")


def test_the_processes_panel_lists_the_processes_and_opens_them():
    panel = body("ProcessesPanel")
    # all of them while nothing is typed
    assert 'useFound(shown ? { text: text.trim(), predicate, limit: LIMIT } : null)' in panel
    assert "<${PanelSearch}" in panel and "<${TabTree}" not in panel
    # a click selects; a double-click (Enter) opens a tab, a right-click (Space) a floating window, as the flows
    assert "onUse=${(p) => onOpenTab(p)} onOpen=" in panel and "onSelect" not in panel
    app = body("App")
    assert 'processes=${{ onOpenTab: (p) => openFound("process", p), onWindow: (p, e) => floatFound("process", p, e) }}' in app


def test_every_search_starts_on_contains():
    for start in ('emptyQuery("location", "contains")', 'emptyQuery("compartment", "contains")', 'emptyQuery("method", "contains")',
                  'emptyQuery(flows ? "compartment" : "location", "contains")', 'newCondition("method", "contains")',
                  'newCondition(flows ? "compartment" : "location", "contains")'):
        assert start in APP, start
    assert not any(f'"{field}", "eq")' in APP for field in ("location", "compartment", "method"))
    assert '"location", "eq")' not in APP


def test_the_panels_manage_what_they_list_in_dialogs():
    assert "Manage methods…" in body("MethodMenu") and "onClick=${onManage}" in body("MethodMenu")
    assert "Manage processes…" in body("ProcessesPanel") and "Manage flows…" in body("BiospherePanel")
    app = body("App")
    assert "<${ManageMethodsDialog}" in app and "<${ManageNodesDialog}" in app
    methods = body("ManageMethodsDialog")
    assert '<${Modal} title="Manage methods"' in methods and "<${FolderTree}" in methods
    assert all(label in methods for label in ("From the methods library…", "From CSV files…", "Rename…", "Remove…", "Rebuild and reopen"))
    assert "Keep a copy in the methods library" in body("RemoveModels")


def test_processes_and_flows_are_deleted_through_the_staged_changes():
    dialog = body("ManageNodesDialog")
    assert "stageDeletion(now" in dialog and 'ctx.stage({ kind: "delete", flow: true' in dialog
    assert "/apply" not in dialog  # nothing is written until Apply
    # searched as the panels: the filter funnel, the name display, columns chosen from the headers
    assert "<${PanelSearch}" in dialog and "filterOn ? toPredicate(filters) : null" in dialog and "...NODE_COLUMNS[kind]" in dialog


def test_the_flow_window_names_the_biosphere_database():
    assert "<th>Biosphere database</th><td>${info.database}</td>" in APP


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
    assert "fields=${info.flow_search_fields || info.flow_query_fields} flows" in panel
    # the sources of the flows are columns like their other metadata, chosen from the headers: no menu of their own
    assert "...METADATA," in panel and "<select" not in panel
    assert all(f'Column("{key}"' in APP for key in ("used_by", "characterised_by", "database", "compartment", "cas"))
    # a click selects; a double-click (Enter) opens a tab, a right-click (Space) a floating window
    assert "onUse=${(f) => onOpenTab(f)} onOpen=" in panel and "onSelect" not in panel


def test_the_three_panels_search_alike():
    head = body("PanelSearch")
    assert "<${QueryBuilder}" in head and 'type="search"' in head and "Clear filters" in head and "Name display…</button>" in head
    # the filters are shown by the funnel, and filter nothing while hidden
    assert "<${FilterIcon} />" in head and "filterOn && html`<${QueryBuilder}" in head
    for panel in ("ProcessesPanel", "BiospherePanel", "MethodMenu"):
        assert "useFilterShown(" in body(panel) and "filterOn ? toPredicate(filters) : null" in body(panel), panel
    for panel in ("ProcessesPanel", "BiospherePanel", "MethodMenu"):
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


def test_the_panels_offer_their_metadata_as_columns():
    assert "...metadataColumns(info.query_fields)," in body("ProcessesPanel")
    assert '["family", "Impact method"], ["source", "Source"], ["category", "Category"], ["indicator", "Indicator"]' in body("ImpactModelList")


def test_the_columns_of_the_tables_resize():
    assert "ref=${(el) => { table.current = el; resizable(columnsKey && `list.${columnsKey}`)(el); }}" in body("ListView")
    assert 'ref=${resizable("tree")}' in body("Tree")
    assert "data-col=${c.key}" in body("ListView")

