"""Checks of the pop-ups in the page's script (no browser here): what an API test cannot see."""

import shutil
import subprocess

import pytest

from lca_viewer.server import STATIC

APP = (STATIC / "app.js").read_text(encoding="utf-8")


def body(name: str) -> str:
    """The source of a top-level function of app.js, up to the next one."""
    start = APP.index(f"\nfunction {name}(")
    end = APP.find("\nfunction ", start + 1)
    return APP[start:end]


def test_a_flow_tab_opens_the_model_popup_of_the_methods_panel():
    # The Methods panel opens the model pop-up through the opener of the tab in focus: a flow tab had none, so the
    # pop-up did not open while a flow had the focus
    assert "MODEL_WINDOW_OPENERS[focusedTab]" in APP
    assert "MODEL_WINDOW_OPENERS[id] =" in body("FlowTab")
    assert "MODEL_WINDOW_OPENERS[id] =" in body("TabTree")


def test_flow_popup_opens_the_model_popup_of_its_characterisation():
    assert "onModel" in body("FlowPanels")
    assert "onModel=${(m) => follow({ category: m })}" in body("objectWindow")


def test_the_lists_of_the_popups_are_one_component():
    for name in ["FlowPanels", "ModelView", "ProcessWindow", "UnlinkedFlows"]:
        assert "<${ListView}" in body(name), name
        assert 'class="flows' not in body(name), name  # the tables each panel drew itself
    assert "SortableTable" not in APP


def test_the_model_window_is_one_component_floating_and_docked():
    # A model tab is the impact model window docked: the same component, in a docked window frame
    assert "<${ModelView}" in body("ModelWindow")
    assert "<${ModelWindow} docked" in body("ModelTab")
    assert "<${ModelView}" not in body("ModelTab")
    assert "<${FloatingWindow}" not in body("ModelTab")
    assert "<${FloatingWindow}" not in body("ModelView")
    assert "<${Window} docked=${docked}" in body("ModelWindow")


def test_a_model_popup_docks_as_a_tab():
    popup = body("ModelWindow")
    assert "onDock=${asTab}" in popup
    assert '"Open in new tab"' in popup
    assert "{ model: state }" in popup
    # every place a model pop-up opens from (process tabs, flow tabs, model tabs) can make it a tab
    assert "onOpenTab=${onOpenModelTab}" in body("objectWindow")
    for name in ["TabTree", "FlowTab", "ModelTab"]:
        assert "onOpenModelTab:" in body(name), name


def test_a_model_tab_has_its_own_popups_and_answers_the_methods_panel():
    tab = body("ModelTab")
    assert "useWindowStack()" in tab
    assert "objectWindow(p," in tab
    assert "MODEL_WINDOW_OPENERS[id] =" in tab


def test_the_app_tells_model_tabs_apart():
    app = body("App")
    assert "const modelOf = (id)" in app
    assert "<${ModelTab}" in app
    assert "root?.model?.method !== undefined ? { model: root.model }" in app  # startFrom
    assert "s?.model ? modelTitle(i, s.model.method)" in app  # the titles of a saved workspace
    assert "snap.state?.model" in app  # the open history
    assert "treeless(focusedTab)" in app  # the search of the top bar opens a process in a new tab
    # titles of model tabs: { name, model } (the status bar shows "Model · ‹title›")
    assert "name: info.methods[method] ? methodTitle(info.methods[method]) : \"Model\", model: method" in APP
    # model tabs are not compared: only tabs with a process (``root``)
    assert "allTabs.filter((id) => states.current[id]?.root)" in app


def test_impact_models_are_called_impact_models_in_the_ui():
    assert "model pop-up" not in APP.lower() and "model card" not in APP.lower() and "method card" not in APP.lower()
    assert 'label="Impact model"' in body("ModelWindow")


def test_right_click_on_a_tree_flow_row_opens_its_popup_not_a_menu():
    assert "flowMenu" not in body("TabTree")


def test_view_options_open_from_each_process_of_the_processes_panel():
    # The view options left the side panel: each process row opens those of its tab, drawn by the tab on the page
    assert "VIEW_OPTIONS_OPENERS[t.id]" in body("TabsPanel")
    assert "VIEW_OPTIONS_OPENERS[id] =" in body("TabTree")
    assert "<${ViewOptionsWindow}" in body("TabTree") and "<${PagePortal}>" in body("TabTree")
    assert "VIEW_OPTIONS_OPENERS" not in body("FlowTab")  # flow tabs have no view options
    assert "header=${viewOptions}" not in body("TabTree")
    # key v: the view options of the tab in focus
    assert 'new CustomEvent("lca:custom-view", { detail: { id } })' in body("App")


def test_a_process_card_has_explore_then_exchanges():
    # The tree (a tab) and the explorer (a pop-up) are the Explore panel; the dataset's exchanges come second
    info = body("ProcessWindow")
    assert 'label: "Process" }' not in info and "`Exchanges · ${" in info
    assert info.index('{ id: "explore", label: "Explore" }') < info.index('{ id: "exchanges", label:')
    assert "<${ProcessExchanges}" in info


def test_the_exchanges_panel_follows_the_sections_of_the_process_form():
    panel = body("ProcessExchanges")
    assert "<${ListView}" in panel and "sections=${sections}" in panel
    assert 'const EXCHANGE_SECTIONS = [["product", "Products"], ...DATASET_SECTIONS' in APP


def test_the_exchanges_panel_edits_nothing():
    # Edit mode stays in the top bar: no Edit / Done editing / Edit process… here, no amount edited in place
    panel = body("ProcessExchanges")
    for gone in ("Done editing", "Edit process…", "enterEdit", "Editable", "patchExchange", "quickEdit", "EditorContext"):
        assert gone not in panel


def test_edit_mode_is_entered_from_the_top_bar():
    app = body("App")
    switch = app[app.index('<span class="mode-switch"'):]
    switch = switch[:switch.index("</span>")]
    assert 'label="View"' in switch and 'label="Compare"' in switch and 'label="Edit"' in switch
    assert '`has-key ${editing ? "primary" : ""}`' in switch and "disabled=${!origin}" in switch
    assert "(${stagedChanges.length} staged)" in switch  # the count of staged changes, on the button
    assert "const editor = { editing, origin, staged: stagedChanges, locked: stagedView.locked, stale, stage, openForm: setDatasetOpen };" in app
    assert "enterEdit" not in APP and "ctx.setMode" not in APP
    assert "Review and apply in Edit mode" in app  # the staged-changes warning still enters it


def test_the_exchanges_panel_shows_comments_in_a_column():
    panel = body("ProcessExchanges")
    assert '{ key: "comment", label: "Comment"' in panel and "value: (r) => oneLine(r.comment)" in panel
    assert "tip: (r) => r.comment?.trim()" in panel  # all of it in the tooltip
    assert "comment-mark" not in panel
    assert 'const DEFAULT_EXCHANGE_COLUMNS = ["place", "amount", "unit", "comment"];' in APP


def test_the_exchanges_panel_has_a_columns_menu():
    panel = body("ProcessExchanges")
    assert "onHeaderMenu=${" in panel and "<${ColumnMenu}" in panel and "options=${EXCHANGE_PANEL_COLUMNS}" in panel
    assert 'savePreference("exchangeColumns"' in panel and 'loadPreference("exchangeColumns"' in body("loadExchangeColumns")
    columns = APP[APP.index("const EXCHANGE_PANEL_COLUMNS = ["):]
    columns = columns[:columns.index("];")]
    for id_ in ("place", "amount", "unit", "comment", "uncertainty", "pedigree", "formula"):
        assert f'{{ id: "{id_}"' in columns
    # the menu takes other columns than the tree's; the tree's stays the default
    assert "function ColumnMenu({ at, columns, onChange, onClose, options = COLUMNS })" in APP


def test_popup_list_header_menu_replaces_the_filter_row_only_when_asked():
    plist = body("ListView")
    assert "if (onHeaderMenu) onHeaderMenu(e); else setFilters((f) => (f ? null : {}));" in plist
    assert '"Right-click: filter by column."' in plist  # the default, elsewhere


def test_the_exchanges_panel_has_the_keys_of_the_popup_lists():
    plist = body("ListView")
    # Enter: the process of the tab; Ctrl/⌘+Enter: of a new tab
    assert "onUse(r, inTab)" in plist and 'const inTab = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter";' in plist
    assert "onUse=${onUse}" in body("ProcessExchanges")  # processes and flows (Row clicks)
    # its rows are named by the Name display, as the tree and the tabs are
    assert "processNames(m)" in body("ProcessExchanges") and "flowTitleNames(" in body("ProcessExchanges")
    # in a tab (a docked window): the window has the keys of the floating ones on its panels, ↑ on the first row goes
    # back to the active panel of its panel bar, ↓ on the panel bar enters the panel, and the tree leaves those keys to it
    info = body("ProcessWindow")
    assert "onKeyDown=${docked ? dockedKeys : windowKeys(" in info and "toTabs: () => tabsBar.current" in info
    assert 'const first = body.current?.querySelector("[data-nav]");' in info
    assert "if (toTabs) toTabs(); else box.focus(" in body("windowKeys")
    assert 'tabindex="-1" onKeyDown=${onKeyDown}>' in body("DockedWindow")
    assert ".docked-window > .info-body" in body("TabTree")


def test_information_names_the_unit_and_the_location():
    info = body("ProcessWindow")
    assert "unitWithQuantity(info.unit)" in info and "info.location_name" in info
    assert '<tr><th>Location</th><td>${info.location ? html`<span class="loc-chip">' not in info


def test_pin_is_an_icon_of_the_header_not_a_menu_item():
    header = body("WindowHeader")
    assert "${onPin && html`<${PinButton} pinned=${pinned} onPin=${onPin} />`}" in header
    assert "pinned=${win.pinned} onPin=${win.onPin}" in body("FloatingWindow")
    assert 'label: win.pinned ? "Unpin" : "Pin"' not in APP and "pin-mark" not in APP
    assert "menu.length > 0" in header  # no empty ⋯ menu once Pin left it
    assert "aria-pressed=${!!pinned}" in APP and "<${PinIcon} filled=${!!pinned} />" in APP


def test_row_gestures_are_the_same_everywhere():
    # A click selects, a right-click is Space (its pop-up), a double-click is Enter (used in the tab), Ctrl/⌘ +
    # double-click is Ctrl/⌘+Enter (a new tab): on the rows of the pop-up lists, of ProcessRow, and of the tree's list,
    # graph and Sankey
    for name in ["ListView", "ProcessRow", "Tree", "GraphDisplay", "sankeyMarks"]:
        assert "dblUse(" in body(name), name
    assert "onDblClick=${() => r.expandable" not in APP  # the graph's double-click expanded; ± does
    assert "onDblClick=${() => expandable && setOpen(!open)}" not in body("ProcessRow")
    assert 'href="#"' not in body("NameCell")  # the name is no link: a click selects the row
    assert "onUse(r, inTab)" in body("ListView")  # Enter and Ctrl/⌘+Enter on a row of a list
    assert "return useRow(row, inTab);" in body("TabTree")  # Enter and the double-click of the tree are one
    assert 'row.kind === "flow" && row.flow && tabUse' in body("TabTree")  # a flow of the tree: a flow tab


def test_each_tab_says_what_a_double_click_does_there():
    for name in ["TabTree", "FlowTab", "ModelTab"]:
        assert "<${TabUseContext.Provider} value=" in body(name), name
    assert "const [method, setMethod] = useState(start.method);" in body("ModelTab")  # a model replaces the tab's
    assert "else if (target.flow !== current) setCurrent(target.flow);" in body("FlowTab")  # a flow replaces the tab's
    for name in ["FlowPanels", "ModelView", "ProcessWindow"]:
        assert "useContext(TabUseContext)" in body(name), name
    assert "use.model(f.method, inTab)" in body("FlowPanels") and "use.process(p.index, inTab)" in body("FlowPanels")
    assert "use.model(t.method, inTab)" in body("ProcessWindow")
    assert "use.flow({ flow: it.flows[0] }, inTab)" in body("ModelView")


def test_a_right_click_on_a_method_opens_its_model_card():
    assert "onContextMenu=${onModel ? (e) => { e.preventDefault(); onModel(i, e.clientX, e.clientY); }" in body("MethodTree")


def test_the_flow_characterisation_has_no_rank_column():
    assert 'key: "rank"' not in body("FlowPanels") and "ordinal(" not in APP


def test_the_focused_card_of_the_status_bar_is_plain_text():
    card = body("FocusField")
    assert "<button" not in card and "onClick" not in card and '<span class="status-field focus-field"' in card
    assert "<${FocusField} info=${info} title=${titles[focusedTab]} />" in body("App")


def test_the_shortcuts_list_the_mouse_gestures():
    shortcuts = APP[APP.index("const SHORTCUTS = ["):APP.index("\nfunction Modal(")]
    assert '["Double-click", "Use it in the tab (as Enter)"]' in shortcuts
    assert '["Ctrl/⌘ + double-click", "Open it in a new tab (as Ctrl/⌘ + Enter)"]' in shortcuts
    assert '["Right-click", "Its window (as Space)"]' in shortcuts


def test_view_mode_has_no_right_sidebar_its_panels_are_the_windows():
    # The side panel of View mode left: its contributions are the Contribution panel of a process tab's card (sub-panels
    # Characterisation first, then Process, Flow, Uncharacterised, Rules), its Explore chart's export is on the card's
    # Explore panel, its multi indicator chart and table are in Characterisation; the right panel is Edit mode's
    assert ('const IMPACTS_PANELS = [["characterisation", "Multi indicator"], ["chart", "By process"], ["flows", "By flow"], '
            '["missing", "Uncharacterised"], ["global", "By rule"]];') in APP
    for gone in ("SIDE_PANELS", "SidePanelTabs", "SidePanelTabIcon", "function ChartPanel", "onCollapseSide", "side-slot"):
        assert gone not in APP, gone
    fu = body("TabTree")
    assert "slot=${`side-${id}`}" not in fu and "slot=${`groups-${id}`}" in fu
    assert "<${TreeExport} data=${allData}" in fu.split("const treeNode")[1].split("</section>`;")[0] and "<${MultiIndicator}" in fu and "<${ImpactsPanels}" in fu and "treePanels=${treePanels}" in fu
    info = body("ProcessWindow")
    assert 'treePanels?.contribution && { id: "contribution", label: "Impacts" }' in info
    assert "${!idle && treePanels?.characterisation}" in info
    # in a tab's window, Multi indicator is a sub-panel of Impacts (a floating window keeps it as a panel of its own)
    assert 'info && !treePanels?.contribution && { id: "characterisation"' in info
    assert "treePanels?.contribution(characterisationNode," in info
    assert 'useState("characterisation")' in fu and "panel=${contributionPanel ? contributionPanel() : characterisation}" in fu


def test_contribution_names_processes_by_the_name_display():
    assert "label=${processLabel}" in body("ProcessContributions") and 'processCell(c, "loc-chip")' in body("ProcessContributions")
    assert "${processCell(c)}" in body("GlobalPanel") and "${processCell(c)}" in body("FlowContribution")
    assert "[items, others, total, unitLabel, chosen, nameStamp]" in body("ContributionList")
    # the tree's export: the rows as CSV, and the single indicator chart drawn off the page for its image
    export = body("TreeExport")
    assert 'downloadCsv("contributions.csv"' in export and "offscreenImage(singleChartOption(" in export
    multi = body("MultiIndicator")
    assert 'stack: "total"' in multi and 'class="results multi-table"' in multi and 'name="multi-indicator"' in multi
    app = body("App")
    assert "const rightVisible = rightOpen && editing;" in app
    assert '${editing && html`<aside class="right-sidebar"' in app
    assert 'if (e.key === "ArrowRight" && !editingRef.current) return;' in app


def test_the_tree_names_its_first_column_product():
    tree = body("Tree")
    assert "<tr><th>Product</th>" in tree and "Supply chain</th>" not in tree


def test_the_panels_are_fitted_to_the_window():
    # The workspace keeps its minimum; the left panel leaves the side panel its own, the side panel takes what is left
    assert "const WORKSPACE_MIN = 360;" in APP
    assert "panelRoom(true, rightOpen) - (rightOpen ? PANEL_MIN.right : 0)" in APP
    assert "panelRoom(left > 0, true) - left" in APP
    app = body("App")
    assert "rightWidthFor(rightWidth, leftOpen ? leftShown : 0)" in app
    assert "rightWidthFor(width + start - ev.clientX, leftOpen ? leftShown : 0)" in app
    assert "panelRoom(true, rightVisible) - (rightVisible ? rightShown : 0)" in app


def test_a_flow_or_model_tab_shows_the_panels_of_the_last_process_tab():
    app = body("App")
    assert "processFocus.current[0] ?? allTabs.find((id) => !treeless(id)) ?? null" in app
    assert "focusedTab=${panelTab} follow=${followNote}" in app
    assert "${!comparing && follow}" in body("LeftSidebar")
    follow = body("PanelsFollow")
    assert "the last process in focus" in follow and "This panel follows a process tab" in follow


def test_app_js_parses(tmp_path):
    copy = tmp_path / "app.mjs"  # an ES module (its imports)
    copy.write_text(APP, encoding="utf-8")
    result = subprocess.run(["node", "--check", str(copy)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr


def test_the_processes_panel_marks_compare_and_baseline_in_one_box():
    # One box per tab, as the methods of the Methods panel: ✓ compared, ★ the baseline (no tick and radio any more)
    panel = body("TabsPanel")
    assert "<${CompareMark}" in panel and "compareStep(tabs, compare, t.id)" in panel
    assert 'type="radio"' not in panel and 'type="checkbox"' not in panel
    assert "method-mark compare-mark" in body("CompareMark")


def test_name_display_is_a_setting_of_the_lens_not_of_the_tabs():
    assert "naming: namingOf(stored?.naming)" in body("initPicks")
    assert "naming: picks.naming" in body("savePicks")
    assert "<${NameDisplay}" in body("TabsPanel")
    assert 'aria-label="Names"' not in body("ViewBar") and "RecipeEditor" not in body("ViewBar")
    # the readers of a tab's view get the names of the picks
    assert "viewNaming(picks?.naming" in body("TabTree")
    # the titles of the cards follow it
    assert "processTitle(info)" in body("ProcessWindow")
    assert "tabTitleNames(titles[id])" in body("PaneView")
    assert "processNames(t.state.root)" in body("compareLabels")
    assert "flowTitleNames(info)" in body("flowHead")


def run_node(script: str) -> str:
    result = subprocess.run(["node", "-e", script], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    return result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_compare_mark_steps_like_the_method_boxes():
    script = body("compareSelection") + body("compareStep") + """
const compareLabels = () => ({ short: {}, full: {}, common: null });
const tabs = [{ id: "a" }, { id: "b" }, { id: "c" }];
const out = [
  compareStep(tabs, {}, "b"),                                  // ticked -> baseline (a stays compared)
  compareStep(tabs, { chosen: ["a", "b"], baseline: "a" }, "c"), // off -> compared
  compareStep(tabs, { chosen: ["a", "c"], baseline: "c" }, "c"), // baseline -> off: the first other becomes the baseline
  compareStep(tabs, { chosen: ["b"], baseline: "b" }, "b"),      // the baseline alone stays
];
console.log(JSON.stringify(out));
"""
    import json

    assert json.loads(run_node(script)) == [
        {"chosen": ["a", "b", "c"], "baseline": "b"},
        {"chosen": ["a", "b", "c"], "baseline": "a"},
        {"chosen": ["a"], "baseline": "a"},
        {},
    ]


def test_name_display_is_a_recipe_builder_with_a_default_button():
    # No preset buttons any more: the recipe of processes and of flows, always, and Default
    display = body("NameDisplay")
    assert "<${RecipeEditor}" in display and "kinds=" not in display
    assert "segmented" not in display and "PROCESS_NAMINGS" not in display and "FLOW_NAMINGS" not in display
    assert "setNaming({ recipe: { ...DEFAULT_RECIPE } })" in display and ">Default</button>" in display
    assert "Default</button>" not in body("RecipeEditor")


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_names_default_to_the_product_and_migrate_the_old_presets():
    start = APP.index("const RECIPE_TOKENS")
    end = APP.index("\nfunction chartItems(")
    script = APP[start:end] + """
const compartmentOf = (flow) => [flow.compartment, flow.subcompartment].filter(Boolean).join(", ");
const RECIPE_PREFERENCES = { main: "recipeMain", secondary: "recipeSecondary", flowMain: "recipeFlowMain", flowSecondary: "recipeFlowSecondary" };
let prefs = {};
const loadPreference = (k, fallback) => (k in prefs ? prefs[k] : fallback);
const market = { name: "market for electricity, high voltage", reference_product: "electricity, high voltage", location: "CH" };
const out = {
  product: processNames(market),
  activity: processNames(market, { recipe: { ...DEFAULT_RECIPE, main: "{name}" } }),
  legacyActivity: processNames(market, { process: "activity" }),
  view: viewNaming(DEFAULT_NAMING).naming,
  full: viewNaming({ recipe: { ...DEFAULT_RECIPE, main: "{name}" } }).naming,
  legacyFull: viewNaming({ process: "activity", flow: "full" }).naming,
  flow: flowTitleNames({ name: "Carbon dioxide", place: "air, urban air" }),
  bare: flowTitleNames({ name: "Carbon dioxide", compartment: "air", subcompartment: "" }),
  short: flowTitleNames({ name: "Carbon dioxide", compartment: "air", subcompartment: "x" }, { recipe: { ...DEFAULT_RECIPE, flowSecondary: "" } }),
  fresh: namingOf(undefined),
};
prefs = { naming: "short" }; out.wasShort = namingOf(undefined);
prefs = { naming: "custom", recipeMain: "{name}" }; out.wasCustom = namingOf(undefined);
out.stored = namingOf({ process: "activity", flow: "nonsense" });
out.storedCustom = namingOf({ process: "custom", flow: "custom", recipe: { main: "{name} ({unit})", flowSecondary: "{compartment}" } });
out.storedPreset = namingOf({ process: "product", flow: "short", recipe: { main: "{name}" } });
out.recipeOnly = namingOf({ recipe: { secondary: "{database}" } });
console.log(JSON.stringify({ out, DEFAULT_RECIPE }));
"""
    import json

    got = json.loads(run_node(script))
    out, default = got["out"], got["DEFAULT_RECIPE"]
    assert default == {"main": "{product}", "secondary": "{location}", "flowMain": "{substance}",
                       "flowSecondary": "{compartment}, {subcompartment}"}
    assert out["product"] == {"main": "electricity, high voltage", "qual": "CH"}
    assert out["activity"] == out["legacyActivity"] == {"main": "market for electricity, high voltage", "qual": "CH"}
    assert out["view"] == "custom" and out["full"] == "full" and out["legacyFull"] == "full"
    assert out["flow"] == {"main": "Carbon dioxide", "qual": "air, urban air"}
    assert out["bare"] == {"main": "Carbon dioxide", "qual": "air"}
    assert out["short"] == {"main": "Carbon dioxide", "qual": ""}
    # the picks keeps the recipe alone
    assert out["fresh"] == {"recipe": default}
    assert out["wasShort"]["recipe"] == {**default, "flowSecondary": ""}
    assert out["wasCustom"]["recipe"]["main"] == "{name}"
    assert out["stored"] == {"recipe": {**default, "main": "{name}"}}
    assert out["storedCustom"]["recipe"] == {**default, "main": "{name} ({unit})", "flowSecondary": "{compartment}"}
    assert out["storedPreset"]["recipe"] == {**default, "flowSecondary": ""}
    assert out["recipeOnly"]["recipe"] == {**default, "secondary": "{database}"}

def test_a_copy_of_many_methods_goes_by_chunks_with_its_progress():
    form = body("LibraryForm")
    assert "copyInChunks(copyBody, picked)" in form and "COPY_CHUNK" in form and "<${CopyProgress}" in form
    assert "stopped.current = true" in form


def test_the_build_forms_tell_the_factors_library_methods_lose():
    for name in ("BuildForm", "AddMethods"):
        assert "<${LibraryCoverage}" in body(name)
    coverage = body("LibraryCoverage")
    assert "are dropped" in coverage and "biosphere" in coverage
    assert "m.matched < m.factors" in body("MethodPicker")


def test_the_sections_of_a_popup_list_fold_with_the_side_arrows():
    # Exchanges (and any list with sections): a section's header is a stop of up/down, right unfolds it (unfolded: goes
    # to its first row), left folds it; left on a row goes to its header; the shortcuts say so
    src = body("ListView")
    assert 'class="list-section" ...${headerNav(section.key)}' in src
    assert '"data-nav": true' in src and "sectionKeys(k)" in src
    assert 'groups && (e.key === "ArrowLeft" || e.key === "ArrowRight")' in src and "go(headerOf(e.currentTarget))" in src
    assert "fold their section" in APP.split("const SHORTCUTS")[1].split("];")[0]


def test_used_by_expands_to_all_the_users_of_a_row():
    # Below a row of Used by, every user, as on the first level: keeping only those of the tab's supply chain said
    # "No activity uses it." of a process outside it (see test_used_by_lists_the_users_of_a_process_outside_...)
    src = body("ProcessWindow")
    users_of = src[src.index("const usersOf"):src.index("const inChain")]
    assert "Math.abs(c.flow) > 1e-12" not in users_of
    assert "items: found.users, more: found.count - found.users.length" in users_of


def test_the_alternatives_name_the_product_in_their_first_header():
    assert 'label: `Processing ${alternatives?.product' in body("ProcessWindow")


CSS = (STATIC / "style.css").read_text(encoding="utf-8")


def test_every_fold_has_its_title_then_a_chevron():
    # one disclosure style: the title first, its chevron after it, the open content in a box joined to the bar
    fold = body("Fold")
    assert "${title}<${Chevron} open=${shown} />" in fold and '<div class="fold-body">' in fold
    assert '<span class="caret">' not in APP  # the ▸/▾ before the title
    section = body("ListView")
    assert "${section.label}<${Chevron} open=${!folded.has(section.key)} />" in section
    assert ".fold-caret::before" in CSS and '.fold-caret[aria-expanded="true"]::before' in CSS  # the other fold buttons
    assert ".fold-body {" in CSS and "--btn-bg" in CSS and "--btn-border" in CSS


def test_a_section_of_a_list_counts_its_rows_only_while_folded():
    section = body("ListView")
    assert "${folded.has(section.key) && html`<span class=\"muted section-count\">${section.items.length} ${noun}" in section


def test_one_colour_per_kind_of_window():
    for kind in ["process", "flow", "model"]:
        assert f"--kind-{kind}:" in CSS, kind
        assert f".kind-{kind}" in CSS, kind
    assert "--category" not in CSS  # models take --kind-model
    assert "--flow-color" not in APP and "--flow-color" not in CSS  # a flow's colour no longer follows its type
    assert 'kind-${kindOfTitle(titles[id])}' in body("PaneView")
    assert 'className="flow-window exchange-window"' in APP


def test_the_focused_card_is_framed_and_its_tab_title_shown_in_full():
    pane = body("PaneView")
    assert '${focused ? "window-focus" : ""}' in pane
    assert ".pane.window-focus .pane-tab.active { flex-shrink: 0; max-width: 100%; border: 2px solid var(--kind)" in CSS
    assert ".pane.window-focus .pane-tab.active .pane-tab-title { white-space: normal;" in CSS
    assert ".floating-window:focus-within { border-color: var(--kind);" in CSS
    assert "body:has(.floating-window:focus-within) .pane.window-focus > .pane-body::after { display: none; }" in CSS


def test_a_pinned_popup_shows_it_by_its_pin_only():
    assert ".process-window.pinned" not in CSS and ".floating-window.pinned" not in CSS
    assert ".window-header-icons button.pin.active { color: var(--kind); border-color: var(--kind);" in CSS


def test_every_window_is_one_frame_floating_or_docked():
    # One window (docs/glossary.md, U4): a process, flow or impact model window is one component, drawn floating or
    # docked by ``Window``; a tab is that window docked, not a component of its own
    assert "return docked ? h(DockedWindow, props) : h(FloatingWindow, props);" in body("Window")
    for name in ["ProcessWindow", "FlowWindow", "ModelWindow"]:
        assert "<${Window} docked=${docked}" in body(name), name
    assert "<${ProcessWindow} docked" in body("TabTree")
    assert "<${FlowWindow} docked" in body("FlowTab") and "<${FlowPanels}" not in body("FlowTab")
    assert "<${ModelWindow} docked" in body("ModelTab")
    # the frames of before: the process tab's, the flow tab's, the model tab's (its own frame and empty keys)
    for gone in ["function ObjectWindow", "docked-panels", "flow-tab", "model-tab", "model-window-body", "function WindowFrame",
                 "function OthersWindow", "function FlowHead"]:
        assert gone not in APP, gone
        assert gone not in CSS, gone
    # a docked window: its kind's class (its colour), focusable for its keys; it does not dock again nor close itself
    docked = body("DockedWindow")
    assert 'class=${`window docked-window ${className}`}' in docked and 'tabindex="-1"' in docked
    assert "<${WindowHeader} head=${head} menu=${menu} />" in docked
    assert "const asTab = !docked && info && onOpenTab" in body("FlowWindow")
    assert "const asTab = !docked && onOpenTab" in body("ModelWindow")
    assert "onDock=${info && !exchange && !docked" in body("ProcessWindow")
    # the keys of a docked flow or model window: those of the windows, nothing closes it
    assert "onClose: docked ? () => {} : onClose" in body("FlowWindow") and "onClose: docked ? () => {} : onClose" in body("ModelWindow")
    assert ".docked-window > .panel-bar { padding: 0 6px;" in CSS and ".docked-window > .info-body { flex: 1;" in CSS


def test_every_window_has_one_header():
    # One window header (U11): kind mark, name, subtitle, then ←, ⋯, pin, × where they apply, floating or docked
    assert APP.count('class="window-header"') == 1
    header = body("WindowHeader")
    for part in ["${head.mark}${head.name}", "window-subtitle", "<${BackButton} onBack=${onBack} />", "<${MenuButton} items=${menu} />",
                 "<${PinButton}", 'aria-label="Close"']:
        assert part in header, part
    assert "<${WindowHeader} head=${head} menu=${menu} onBack=${onBack} pinned=${win.pinned} onPin=${win.onPin} onClose=${onClose}" in body("FloatingWindow")
    assert 'e.target.closest(".window-header")' in body("FloatingWindow")  # the header moves a floating window
    assert ".floating-window > .window-header { cursor: move;" in CSS and ".info-head { cursor: move" not in CSS
    # the heads of the kinds: data for the header, not markup of their own
    assert "return {\n    mark: html`<${FlowIcon}" in body("flowHead")
    assert 'mark: html`<span class="kind-mark model"' in body("ModelView")
    assert "head=${{\n        name: html`${target.direct" in body("ProcessWindow")
    assert 'class="info-head"' not in body("FloatingWindow") + body("DockedWindow") + body("ProcessWindow") + body("FlowWindow")


def test_the_members_of_a_row_are_one_tool_window():
    # The members of an others, group or merged row: one tool window (move, resize, pin; it does not dock)
    tool = body("ToolWindow")
    assert "<${FloatingWindow}" in tool and "onDock" not in tool and "className=${`tool-window ${className}`}" in tool
    members = body("MembersWindow")
    assert '<${ToolWindow} target=${target} win=${win} label="Members" className="members-window"' in members
    assert 'row.kind === "others" ? othersMembers(' in members
    windows = body("TabTree").split("function renderWindow(p)")[1].split("\n  }\n")[0]
    assert windows.count("<${MembersWindow} ...${common}") == 2 and "win: stack.win(p)" in windows
    assert "<${ToolWindow}" in body("ViewOptionsWindow")
    assert ".tool-window { --kind: var(--muted); }" in CSS
    assert ".members-window .details-list tr.member { cursor: pointer; }" in CSS


def test_window_names_follow_the_glossary():
    for gone in ["POPUP_OPENERS", "CATEGORY_OPENERS", "POPUP_MIN", "optionsPop", "card=${", "card?.", "treeSlot", "windowPanels",
                 "dockAt(x, y, popup)", '"Activity information"', '"Exchange information"', "PANEL_MIN.side"]:
        assert gone not in APP, gone
    assert "WINDOW_OPENERS[t.id]" in body("TabsPanel") and "MODEL_WINDOW_OPENERS[focusedTab]" in body("App")
