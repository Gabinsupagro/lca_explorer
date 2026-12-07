"""Checks of the pop-ups in the page's script (no browser here): what an API test cannot see."""

import re
import shutil
import subprocess

import pytest

from lca_viewer.server import STATIC

from page_source import APP, FILES, body  # noqa: E402,F401



def test_the_methods_panel_opens_models_as_the_flows_are_opened():
    # a right-click (Space): a floating window whatever window is in focus; a double-click (Enter): a tab
    assert "MODEL_WINDOW_OPENERS" not in APP
    app = body("App")
    assert 'onModel=${(category, x, y) => floatFound("model", category, { clientX: x, clientY: y })}' in app
    assert 'onModelTab=${(category) => openFound("model", category)}' in app


def test_flow_popup_opens_the_model_popup_of_its_characterisation():
    assert "onModel" in body("FlowPanels")
    assert "onModel=${(category, e) => openLink({ category, ...at(e) })}" in body("FlowTab")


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
    # by the dock icon of its header (and Ctrl/⌘+Enter): no menu entry; ⋯ keeps Export CSV
    assert "menu=${menu}" in popup and "Open in new tab" not in popup
    assert 'label: "Export CSV"' in body("ModelView")
    assert "{ model: state }" in popup
    # a floating window of the workspace docks as it is (its state kept): the tab is that window
    for name in ["FlowTab", "ModelTab"]:
        assert "onOpenTab=${float ? (root, place) => float.onDock(place) : undefined}" in body(name), name
    assert "onDock: w.id ? (place) => dockWindow(w.key, place) : null" in body("App")


def test_a_tab_dropped_where_it_would_not_dock_floats():
    pane = body("PaneView")
    # the zones: a tab bar and a pane's edge dock; the rest of a pane (or an edge of its own pane, when it is the only
    # tab there) floats; a process dragged from a row still opens in the pane
    assert 'if (!dragging || !titles[dragging]) return edge || "center";' in pane  # an empty tab has no window to float
    assert "if (!titles[id] || !paneOfTab(current.current.layout, id)) return;" in body("App")
    assert 'return edge && !(pane.tabs.length === 1 && pane.tabs[0] === dragging) ? edge : "float";' in pane
    assert 'if (drop.zone === "float") actions.float(dragging, e.clientX, e.clientY);' in pane
    assert 'drop.zone !== "float" && html`<div class="drop-zone' in pane  # the float hint is the App's, not a zone
    assert 'if (z === "float") showUndock(e.clientX, e.clientY);' in pane
    app = body("App")
    # the reverse of dockWindow: the same window id, at the drop point, in focus; its pane closes if empty
    assert "setFloating((list) => [...list, { key, id, back: [], rect: undockedRect(x, y), at: { x, y } }]);" in app
    assert "setLayout((l) => layoutAfter(removeFromPane(l, paneOfTab(l, id).id, id)));" in app
    float = app[app.index("    float: (id, x, y) =>"):app.index("    // A process opened in a new tab")]
    assert "setFloatFocus(key);" in float and "delete states.current" not in float  # its state stays
    # a window that opens rises above the others and takes the keys; one restored with the workspace does not
    assert "if (win.restored || !box.current) return;" in body("FloatingWindow") and "restored: true" in app
    # over a floating window too, with the hint
    assert "...${undockOver}" in app and "actions.float(dragging, e.clientX, e.clientY)" in app
    assert '<div class="window-dock window-undock"' in app and "<span>Float here</span>" in app
    # a saved workspace keeps the undocked window as any floating window (rect, at)
    assert "filter((w) => w.id).map((w) => ({ id: w.id, rect: w.rect, at: w.at }))" in app


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_an_undocked_tab_is_held_by_its_header_inside_the_page():
    import json

    script = APP[APP.index("const UNDOCKED = "):APP.index("// Where the dragged tab is")] + """
const window = { innerWidth: 1200, innerHeight: 800 };
console.log(JSON.stringify([undockedRect(400, 300), undockedRect(1190, 790), undockedRect(0, 0)]));
"""
    out = json.loads(subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True).stdout)
    assert out[0] == {"left": 352, "top": 286, "width": 640, "height": 460}  # the pointer on its header
    assert out[1] == {"left": 548, "top": 328, "width": 640, "height": 460}  # kept inside the page
    assert out[2] == {"left": 12, "top": 36, "width": 640, "height": 460}


def test_the_tab_bar_has_no_split_buttons():
    # splitting is by dragging a tab to a pane's edge
    assert "SplitIcon" not in APP and "actions.split" not in APP and "split: (paneId" not in APP
    assert "Split right" not in APP and "Split down" not in APP
    assert '<span class="spacer"></span>' not in body("PaneView")
    css = (STATIC / "style.css").read_text(encoding="utf-8")
    assert ".pane-tabs .icon" not in css and ".pane-tabs .spacer" not in css


def test_a_model_tab_opens_the_floating_windows_of_the_workspace():
    tab = body("ModelTab")
    assert "useContext(WindowsContext)" in tab and "useWindowStack()" not in tab


def test_the_app_tells_model_tabs_apart():
    app = body("App")
    assert "const modelOf = (id)" in app
    assert "<${ModelTab}" in app
    assert "root?.model?.method !== undefined ? { model: root.model }" in app  # startFrom
    assert "s?.model ? modelTitle(i, s.model.method)" in app  # the titles of a saved workspace
    assert "snap.state?.model" in app  # the closed tabs
    assert "starts.current[id] = startFrom(tab, root);" in app  # a result of the search, in a tab
    # titles of model tabs: { name, model } (the status bar shows "Model · ‹title›")
    assert "name: info.methods[method] ? methodTitle(info.methods[method]) : \"Model\", model: method" in APP
    # model tabs are not compared: only the windows with a process (``root``), tabs or floating
    assert "windowIds.filter((id) => states.current[id]?.root)" in app


def test_impact_models_are_called_impact_models_in_the_ui():
    assert "model pop-up" not in APP.lower() and "model card" not in APP.lower() and "method card" not in APP.lower()
    assert 'label="Impact model"' in body("ModelWindow")


def test_right_click_on_a_tree_flow_row_opens_its_popup_not_a_menu():
    assert "flowMenu" not in body("TabTree")


def test_view_options_are_a_strip_at_the_top_of_explore():
    # The view options are a strip at the top of Explore, shown by key v: no icon of a list of tabs any more
    assert "VIEW_OPTIONS_OPENERS" not in APP and "SlidersIcon" not in APP
    tab = body("TabTree")
    assert "<${ViewStrip}" in tab and "ViewOptionsWindow" not in APP
    assert tab.index("${viewStrip}") < tab.index('<section class="tree-section"')  # above the tree, in Explore
    assert "collapseStrip" not in tab and "stripCollapsed" not in tab  # always shown: no thin line any more
    assert "Hide the view options" not in body("ViewStrip") and "view-strip-toggle" not in body("ViewStrip")
    assert "explore=${exploreStamp}" in tab and 'setTab("explore")' in body("ProcessWindow")
    assert "header=${viewOptions}" not in body("TabTree")
    # key v: the view options of the tab in focus
    assert 'new CustomEvent("lca:custom-view", { detail: { id } })' in body("App")


def test_a_process_card_has_explore_then_exchanges():
    # The tree (a tab) and the explorer (a pop-up) are the Explore panel; the dataset's exchanges come second
    info = body("ProcessWindow")
    assert '{ id: "process", label:' not in info and '{ id: "exchanges", label: "Exchanges", count: edited ?' in info
    assert info.index('{ id: "explore", label: "Explore", icon: "explore" }') < info.index('{ id: "exchanges", label:')
    assert "<${ProcessExchanges}" in info


def test_the_exchanges_panel_follows_the_sections_of_the_process_form():
    panel = body("ProcessExchanges")
    assert "<${ListView}" in panel and "sections=${sections}" in panel
    assert 'const EXCHANGE_SECTIONS = [["product", "Products"], ...DATASET_SECTIONS' in APP


def test_edit_mode_is_a_window_s_own():
    app = body("App")
    # the pencil at the top right of a process window, floating or docked; no sidebar panel turns editing on
    assert "const [editingWindows, setEditingWindows] = useState(() => new Set());" in app
    assert "<${EditButton} edit=${edit} />" in body("WindowHeader")
    assert "edit=${button}" in body("ProcessWindow") and "edit=${button}" in body("DatasetWindow")
    assert "ctx.setEditing(windowKey, !on)" in body("editButton")
    assert 'leftTab === "edit"' not in APP and "enterEdit" not in APP
    # docked or floating, it is edited or not
    assert "setEditing(w.id, editingRef.current.has(key))" in app and "setEditing(key, editingRef.current.has(id))" in app


def test_the_left_sidebar_only_tracks_the_changes():
    app = body("App")
    assert '["changes", "Changes", "changes"]' in APP and "<${ChangesPanel} />" in body("LeftSidebar")
    assert "right-sidebar" not in APP and "EditSidebar" not in APP and "mode-badge" not in APP
    # changes not shown are said in the status bar, which moves nothing of the page
    assert 'class="status-notice staged-notice"' in app and "staged-warning" not in APP + CSS
    assert "diffForms(base, form)" in body("Change")
    assert "<${StagedActions}" in body("ChangesPanel")


def test_staged_changes_are_previewed_or_written_into_brightway():
    actions, banner = body("StagedActions"), body("PreviewBanner")
    assert "previewChanges(ctx)" in actions and "updateBrightway(ctx)" in actions
    assert "not in Brightway" in banner and "Discard preview" in banner and "preview.left_out" in banner
    assert "updateBrightway(ctx)" in banner and "previewChanges(ctx)" in banner
    # the tooltips say what a preview does not do, and what an update costs
    assert "several minutes on large databases" in APP and "notebooks, Activity Browser" in APP
    assert "<${PreviewBanner} />" in body("App")
    assert '? "previewed" : ""' in body("Tree") and ".tree tr.previewed" in CSS


def test_a_new_process_is_made_from_the_changes_panel_empty_or_from_a_template():
    app = body("App")
    assert "new-process-button" not in app and "<${NewProcessDialog} from=${newProcess.from} pickTemplate=${newProcess.pickTemplate}" in app
    panel = body("ChangesPanel")
    assert "ctx.newProcess()}" in panel and "ctx.newProcess(undefined, true)" in panel and "New from template" in panel
    dialog = body("NewProcessDialog")
    assert "<${Modal}" in dialog and "<${NodePicker}" in dialog and "formOf(read, true)" in dialog  # the template: a copy
    assert "<${LocationField}" in dialog and "ctx.openDataset({ id })" in dialog  # then filled in, in its window


def test_an_exchange_being_edited_is_swapped_by_a_search_in_its_row():
    panel = body("ProcessExchanges")
    assert "<${NodePicker}" in panel and "value=${r.name}" in panel  # its process or flow, searched in its name
    # the search starts on the processes making its product (a flow: those of its name)
    assert "startingFilters=${startingFilters(r)}" in panel
    assert 'r.kind === "flow" ? ["name", node.name] : ["reference_product", node.reference_product || node.name]' in panel
    # ⇄ and × on every row; a right-click opens the window, a double-click (Enter) swaps
    assert '"⇄", () => startNaming(r)' in panel and '"×", () => remove(r)' in panel
    assert "onOpen=${fields ? openWindow : opens(onOpen)}" in panel
    assert "<${ExchangeEditor}" in panel and "<${UnitField}" in panel
    editor = body("ExchangeEditor")
    for field in ("Uncertainty type", "Pedigree", "Formula", "Variable name", "Comment on the exchange"):
        assert field in editor
    # the values of a filter ((?), drawn on the page) are part of the search
    assert 'to.closest(".help-menu")' in body("NodePicker")


def test_information_shows_whatever_fields_a_database_records():
    panel = body("ProcessInformation")
    for part in ("<${UnitField}", "<${LocationField}", "<${FieldRows}", "<${TextTree}", "<${AddField}", "values?.fields"):
        assert part in panel, part
    # no field of one database is named by the app
    for name in ("included_activities", "product_information", "ISIC", "authors", "synonyms", "start_date", "documentation"):
        assert name not in panel + body("Row") + body("TextTree"), name
    assert "ecoinvent" not in panel
    assert "<${MarkdownField}" in body("TextTree") and "<${Markdown} text=" in body("TextTree")  # descriptions: Markdown
    assert "innerHTML" not in body("blocks") + body("inline") + body("Markdown")  # only elements made by the page
    assert "quantityOf(name)" in body("unitChoices")  # units by what they measure


def test_the_secondary_field_of_a_name_is_grey_text():
    rule = next(line for line in CSS.splitlines() if line.startswith(".loc-chip {"))
    assert "var(--muted)" in rule and "border" not in rule


def test_processes_are_edited_in_the_panels_of_view_mode():
    # one Exchanges list and one Information panel, read or typed in: no panels built apart for editing
    window = body("ProcessWindow")
    assert window.count("<${ProcessExchanges}") == 1 and "exchanges=${exchanges} edit=${edited}" in window
    assert window.count("<${ProcessInformation}") == 1
    assert "DatasetExchanges" not in APP and "DatasetInformation" not in APP and "function DatasetForm(" not in APP
    panel = body("ProcessExchanges")
    assert "cell: edit ? amountCell : undefined" in panel and "<${ListView}" in panel
    assert "<${Field}" in body("ProcessInformation")
    # delete is in the menu of a window being edited
    assert "datasetMenu(ctx" in window
    menu = body("datasetMenu")
    assert "New process from this one" not in menu and 'label: "Delete"' in menu and "!editing" in menu
    assert "Use in this tab" not in body("ProcessWindow")
    # every edit is staged by itself
    assert "setTimeout(() => flushDraft(entry.key), STAGE_DELAY)" in body("editDraft")


def test_only_the_window_being_edited_changes_colour():
    rules = [line for line in CSS.splitlines() if ".editing" in line.split("{")[0] and "{" in line]
    assert rules and all(".window.editing" in line or ".process-window" in line or ".pane" in line for line in rules), rules
    assert ".app.editing" not in CSS


def test_the_exchanges_panel_shows_comments_in_a_column():
    panel = body("ProcessExchanges")
    assert '{ key: "comment", label: "Comment"' in panel and "value: (r) => oneLine(r.comment)" in panel
    assert "tip: (r) => r.comment?.trim()" in panel  # all of it in the tooltip
    assert "comment-mark" not in panel
    # shown at first: the location (after the name), the amount, the unit, the comment; the others are hidden
    for key in ("uncertainty", "pedigree", "formula"):
        line = next(x for x in panel.splitlines() if f'{{ key: "{key}"' in x)
        assert "hidden: true" in line, key
    for key in ("place", "amount", "unit", "comment"):
        line = next(x for x in panel.splitlines() if f'{{ key: "{key}"' in x)
        assert "hidden" not in line, key
    assert '{ key: "place", label: "Location / compartment", kind: "chip"' in panel


def test_every_list_chooses_its_columns_on_a_right_click_of_its_headers():
    plist = body("ListView")
    # the right-click on the headers opens the column menu of the list (the tree's ColumnMenu), no row of filter boxes
    assert "<thead onContextMenu=${headerMenu}>" in plist and "<${ColumnMenu} at=${columnMenu}" in plist
    assert "filter-row" not in APP and "filter-row" not in CSS and "setFilters((f) => (f ? null : {}))" not in APP
    assert "Right-click: filter" not in APP and '"Right-click: choose the columns."' in plist
    assert "onHeaderMenu" not in APP and "EXCHANGE_PANEL_COLUMNS" not in APP
    assert "function ColumnMenu({ at, columns, onChange, onClose, onReset, options = COLUMNS })" in APP
    # kept in the browser, one key per list; the Exchanges panel keeps its key
    assert "useState(() => readColumnChoice(columnsKey))" in plist and "saveColumnChoice(columnsKey, next)" in plist and "savePreference(key, JSON.stringify(choice))" in body("saveColumnChoice")
    assert 'columnsKey="exchangeColumns"' in body("ProcessExchanges")
    keys = re.findall(r'columnsKey[=:] ?"([A-Za-z]+)"', APP)
    assert len(keys) == len(set(keys)) and len(keys) >= 18, keys
    # the rows that draw their own cells take the columns shown; section headers give their cells by column
    assert "useContext(ListColumnsContext) || panel.columns" in body("ProcessRow")
    assert "<${ListColumnsContext.Provider} value=${columns}>" in plist
    assert "cells: html`" not in APP and "foot(columns)" in plist


def test_the_filter_of_a_list_is_its_box_and_a_builder_of_conditions():
    plist = body("ListView")
    # the box is the words of the text columns (never saved); the conditions are a builder (filters.js) in groups, on the
    # list's columns, as the search's; the Filter and Sort buttons open their panel under the toolbar
    assert ("<${FilterGroup} group=${conditions} onChange=${setConditions} fields=${[ANY_TEXT, ...fields.map((c) => c.key)]}"
            " schema=${schema} source=${source} />") in plist
    assert 'class="list-filter" type="search"' in plist and 'onClick=${() => togglePanel("filter")}' in plist
    assert 'onClick=${() => togglePanel("sort")}' in plist and "<${SortEditor}" in plist
    assert 'conditions: [newCondition(ANY_TEXT, "contains", text)]' not in APP and "+ condition" not in plist
    # a filter made by the server (the coverage lists) still gets the words of the box, and the box tells the server
    assert "if (setQuery && value !== text) setQuery(value);" in plist
    assert "if (query !== undefined && query !== text) setTextState(query);" in plist
    # the builder's groups and the search's conditions: the search's components take the fields of a list; the search of a process keeps the database's
    for name in ("Condition", "QueryBuilder", "FieldHelp"):
        assert "schema = databaseSchema(flows)" in body(name), name
    assert "schema.next()" in body("FilterGroup") and "schema.ops(" in body("Condition")
    assert "<${QueryBuilder} query=${filters} setQuery=${setFilters} fields=${fields} />" in body("ProcessSearch")
    assert ".list-conditions {" in CSS and ".list-filter-box {" in CSS and ".filter-group.nested {" in CSS


def test_the_toolbar_of_a_list_keeps_the_defaults_of_the_list():
    plist = body("ListView")
    # the saved default of a list (its conditions and sort keys) under its columnsKey, with its owner's in the same menu
    assert "useDefault(columnsKey ? `list.${columnsKey}` : null" in plist
    assert "toStored: (v) => ({ filter: storedGroup(v.filter), sort: storedSort(v.sort) })" in plist
    assert "<${DefaultsMenu} state=${menu} />" in plist and "bothDefaults(defaults, ownerDefaults)" in plist
    assert "menu.custom || !!ownerDefaults?.changed" in plist  # the toolbar shows when there is a default to undo
    # a click on a header sorts by that key (again: the other way); the rank shows when there are several
    assert "else setSort([newSortKey(c.key, c.kind === \"num\" || c.kind === \"share\")]);" in plist
    assert "${sortBy.length > 1 ? ` ${i + 1}` : \"\"}" in plist
    # the columns: the Columns button opens the column menu under itself (the header's right-click too)
    assert "const openColumns = (e) =>" in plist and "onClick=${openColumns}" in plist
    # the impacts lists: their cut-off and grouping are saved with the list's conditions and sort, by its one menu
    contributions = body("ContributionList")
    assert "ownerDefaults=${defaults}" in contributions and "DefaultsMenu" not in contributions
    assert "key=${what}" in contributions  # another grouping is another list: its own saved default
    assert 'useDefault("impacts.processes", PROCESSES_DEFAULT' in body("ProcessContributions")
    assert 'useDefault("impacts.flows", FLOWS_DEFAULT' in body("FlowContribution")
    assert "defaults=${defaults}" in body("ProcessContributions") and "defaults=${defaults}" in body("FlowContribution")


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_two_defaults_under_one_menu_save_only_what_changed():
    start = APP.index("const bothDefaults = ")
    source = APP[start:APP.index("// The *Default ▾* menu", start)]
    script = source + """
const log = [];
const state = (name, changed, custom) => ({ changed, custom, save: () => log.push(`save ${name}`),
  reset: () => log.push(`reset ${name}`), restore: () => log.push(`restore ${name}`) });
const one = state("list", false, false);
const both = bothDefaults(one, state("cut", true, false));
both.save(); both.restore();
console.log(JSON.stringify([bothDefaults(one) === one, both.changed, both.custom, log]));
"""
    import json

    assert json.loads(run_node(script)) == [True, True, False, ["save cut", "restore list", "restore cut"]]


def test_default_settings_all_clears_the_saved_defaults_of_the_lists():
    settings = body("SettingsDialog")
    # the footer: a reset also when only a list default is saved; the confirm says so; then the defaults are removed
    assert "disabled=${!anyChanged && !hasDefaults()}" in settings
    assert "clearDefaults();" in settings and "The defaults saved for the lists" in settings
    prefs = (STATIC / "js" / "prefs.js").read_text(encoding="utf-8")
    assert "function clearDefaults(" in prefs and 'const DEFAULT_PREFIX = "lca_viewer.settings.default.";' in prefs


def list_block() -> str:
    """The pieces of the lists' filter and columns, with what they use, to run in node."""
    start = APP.index("// The columns of a list that can be hidden")
    end = APP.index("\nfunction ListView(")
    ops = APP[APP.index("const OPS = "):APP.index("const NUMBER_FIELDS = ")]
    return f"""
let conditionIds = 0;
const newCondition = (field = "name", op = "contains", value = "") => ({{ id: ++conditionIds, field, op, value }});
const createContext = () => ({{}});
const store = {{}};
const loadPreference = (k, fallback) => store[k] ?? fallback;
{ops}
{APP[start:end]}
"""


def filters_block() -> str:
    """The pure part of the builder of the lists (filters.js: the groups and the sort keys), to run in node after ``list_block``."""
    start = APP.index("let groupIds = 0;")
    end = APP.index("\nfunction FilterGroup(")
    return APP[start:end]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_a_group_of_conditions_tests_the_rows_all_any_none_and_nested():
    script = list_block() + filters_block() + """
const rows = [
  { name: "carbon dioxide", unit: "kg", amount: 12.3 },
  { name: "methane", unit: "kg", amount: 0.12 },
  { name: "water", unit: "m3", amount: null },
];
const cols = {
  name: { key: "name", label: "Flow", value: (r) => r.name },
  unit: { key: "unit", label: "Unit", kind: "unit", value: (r) => r.unit },
  amount: { key: "amount", label: "Amount", kind: "num", value: (r) => r.amount },
};
const leaf = (c) => listTest(c, cols[c.field], (r) => r.name);
const group = (combinator, items) => ({ id: 0, combinator, items });
const cond = (field, op, value) => newCondition(field, op, value);
const names = (g) => { const t = groupTest(g, leaf); return t ? rows.filter(t).map((r) => r.name) : null; };
console.log(JSON.stringify({
  all: names(group("all", [cond("unit", "eq", "kg"), cond("amount", "gt", "1")])),
  any: names(group("any", [cond("unit", "eq", "m3"), cond("amount", "lt", "1")])),
  none: names(group("none", [cond("unit", "eq", "kg"), cond("name", "startswith", "car")])),
  nested: names(group("all", [cond("unit", "eq", "kg"), group("none", [cond("name", "contains", "methane")])])),
  nestedAny: names(group("any", [group("all", [cond("unit", "eq", "kg"), cond("amount", "lt", "1")]), cond("unit", "eq", "m3")])),
  emptyValues: names(group("all", [cond("unit", "eq", " "), cond("amount", "gt", "abc")])),
  emptyGroup: names(group("all", [])),
  emptyNested: names(group("none", [group("any", [])])),
  noneOfEmptyValue: names(group("none", [cond("unit", "eq", "")])),
  unknownField: names(group("all", [cond("gone", "eq", "x"), cond("unit", "eq", "kg")])),
}));
"""
    import json

    got = json.loads(run_node(script))
    assert got["all"] == ["carbon dioxide"] and got["any"] == ["methane", "water"]
    assert got["none"] == ["water"] and got["nested"] == ["carbon dioxide"]
    assert got["nestedAny"] == ["methane", "water"]
    # no value: no test, so no filter at all (every row is kept)
    assert got["emptyValues"] is None and got["emptyGroup"] is None and got["emptyNested"] is None
    assert got["noneOfEmptyValue"] is None
    # a condition on a column the list has not: ignored
    assert got["unknownField"] == ["carbon dioxide", "methane"]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_query_of_a_rule_as_text_reads_back_as_it_was():
    def part(start, end):
        source = APP[APP.index(start):]
        return source[:source.index(end)]

    script = "\n".join([
        'const CLASSIFICATION = "classification.";',
        "let conditionIds = 0;",
        part("const OPS = ", "const FIELD_LABELS = "),
        part("const newCondition = ", "function toPredicate("),
        part("function toPredicate(", "\n}\n") + "\n}",
        part("const SYMBOLS = ", "// ---------------------------------------------------------------- shared query builder"),
        part("const PRESETS = [", "const NO_MATCH = "),
        part("function queryOf(", "const MANUAL_EXAMPLE = "),
    ]) + r"""
const fields = ["name", "reference_product", "location", "unit", "cpc", "cpc_section", "flow_type", "exchange_amount"];
const same = (p) => JSON.stringify(parseQuery(writeQuery(p), fields).predicate) === JSON.stringify(p);
const a = { field: "unit", op: "eq", value: "kg" }, b = { field: "location", op: "in", value: ["FR", "a, \"b\""] };
const c = { field: "classification.CPA 2.1", op: "regex", value: "^(x|y)\\b\\" }, n = { field: "exchange_amount", op: "lt", value: -0.5 };
const read = (t) => parseQuery(t, fields);
console.log(JSON.stringify({
  presets: PRESETS.filter((q) => !same(q.rule.predicate)).map((q) => q.label),
  round: [a, b, c, n, { not: a }, { not: { any: [a, b] } }, { any: [n, { all: [c, { not: { all: [a, b] } }] }] },
    { all: [a, { all: [a, b] }] }].map(same),
  precedence: read('unit = kg or unit eq "g" AND location != FR').predicate,
  single: writeQuery({ all: [{ any: [{ any: [a, a] }] }, a] }, " "),
  empty: read("  \n "),
  errors: ['unit eq "kg', "colour eq red", "unit under kg", "unit eq", "(unit eq kg", "unit eq kg unit eq g", "location in FR",
    "exchange_amount < much", "unit lt 3"].map((t) => !!read(t).error && read(t).predicate === undefined),
  builder: PRESETS.filter((q) => !draftOf(q.rule.predicate).query).map((q) => q.label),
  comma: draftOf(b).text !== undefined,
  rows: [{ products: [1] }, { any: [a, { flows: [2] }] }, { all: [] }].map(draftOf),
}));
"""
    import json

    got = json.loads(run_node(script))
    assert got["presets"] == [] and got["round"] == [True] * 8
    assert got["precedence"] == {"any": [{"field": "unit", "op": "eq", "value": "kg"}, {"all": [
        {"field": "unit", "op": "eq", "value": "g"}, {"field": "location", "op": "ne", "value": "FR"}]}]}
    assert got["single"] == '(unit eq "kg" or unit eq "kg") and unit eq "kg"'
    assert got["empty"] == {"predicate": None} and got["errors"] == [True] * 9
    # only the nested quick rule opens as text; so does a list value the builder would split; selected rows open in neither
    assert got["builder"] == ["Infrastructure"] and got["comma"] is True and got["rows"] == [None] * 3


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_a_saved_group_is_kept_without_ids_and_restored_with_new_ones():
    script = list_block() + filters_block() + """
const saved = { combinator: "any", items: [
  { field: "unit", op: "eq", value: "kg" },
  { combinator: "none", items: [{ field: "name", op: "contains", value: "methane" }] },
] };
const back = restoredGroup(saved);
const groupIdList = [back.id, back.items[1].id], conditionIdList = [back.items[0].id, back.items[1].items[0].id];
console.log(JSON.stringify({
  same: JSON.stringify(storedGroup(back)) === JSON.stringify(saved),
  distinct: new Set(groupIdList).size === 2 && new Set(conditionIdList).size === 2,
  shape: [back.combinator, back.items.length, back.items[1].combinator, back.items[1].items.length],
  bad: storedGroup(restoredGroup({ combinator: "xor", items: [null, 5, "x", { field: 3, op: "eq" }, { field: "unit", op: "eq", value: 7 }, { items: "no" }] })),
  missing: storedGroup(restoredGroup(null)),
  empty: storedGroup(emptyGroup()),
  count: [countConditions(back), countConditions(restoredGroup({ items: [{ field: "a", op: "eq", value: " " }, { field: "a", op: "eq", value: "x" },
    { items: [{ field: "b", op: "eq", value: "y" }] }] }))],
  sort: storedSort(restoredSort([{ key: "amount", desc: true }, { key: 4 }, null, "x"])),
}));
"""
    import json

    got = json.loads(run_node(script))
    assert got["same"] is True and got["distinct"] is True
    assert got["shape"] == ["any", 2, "none", 1]
    assert got["bad"] == {"combinator": "all", "items": [{"field": "unit", "op": "eq", "value": ""}]}
    assert got["missing"] == {"combinator": "all", "items": []} and got["empty"] == {"combinator": "all", "items": []}
    assert got["count"] == [2, 2]
    assert got["sort"] == [{"key": "amount", "desc": True}]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_conditions_of_a_list_test_its_rows():
    script = list_block() + """
const rows = [
  { name: "carbon dioxide", unit: "kg", amount: 12.3, share: 0.6 },
  { name: "methane", unit: "kg", amount: 0.12, share: 0.3 },
  { name: "water", unit: "m3", amount: null, share: 0.1 },
];
const cols = {
  name: { key: "name", label: "Flow", value: (r) => r.name },
  unit: { key: "unit", label: "Unit", kind: "unit", value: (r) => r.unit },
  amount: { key: "amount", label: "Amount", kind: "num", value: (r) => r.amount },
  share: { key: "share", label: "Share", kind: "share", value: (r) => r.share },
};
const text = (r) => r.name;
const names = (field, op, value) => { const t = listTest({ field, op, value }, cols[field], text); return t ? rows.filter(t).map((r) => r.name) : null; };
const schema = listSchema(Object.values(cols));
console.log(JSON.stringify({
  words: names("*", "contains", "car diox"),
  gt: names("amount", "gt", "10"), lt: names("amount", "lt", "1"), eq: names("amount", "eq", "0.12"), ne: names("amount", "ne", "12.3"),
  share: names("share", "ge", "30"), unit: names("unit", "eq", "KG"), oneOf: names("unit", "in", "m3, t"),
  starts: names("name", "startswith", "meth"), empty: names("amount", "gt", " "), bad: names("amount", "gt", "abc"),
  ops: [schema.ops("*").map(([o]) => o), schema.ops("unit").map(([o]) => o), schema.ops("amount").map(([o]) => o)],
  next: [schema.next().field, schema.next().op], help: [schema.help("unit"), schema.help("amount"), schema.help("*")],
  label: [schema.label("*"), schema.label("amount")],
  values: columnValues(rows, cols.unit, "", 10).items,
}));
"""
    import json

    got = json.loads(run_node(script))
    assert got["words"] == ["carbon dioxide"]
    assert got["gt"] == ["carbon dioxide"] and got["lt"] == ["methane"] and got["eq"] == ["methane"]
    assert got["ne"] == ["methane", "water"]  # a row with no number is not equal to it
    assert got["share"] == ["carbon dioxide", "methane"]  # shares in %
    assert got["unit"] == ["carbon dioxide", "methane"] and got["oneOf"] == ["water"] and got["starts"] == ["methane"]
    assert got["empty"] is None and got["bad"] is None  # no value: no test
    assert got["ops"] == [["contains"], ["eq", "ne", "in"], ["lt", "le", "gt", "ge", "eq", "ne"]]
    assert got["next"] == ["amount", "gt"] and got["help"] == [True, False, False]
    assert got["label"] == ["any text column", "Amount"]
    assert got["values"] == [{"value": "kg", "count": 2}, {"value": "m3", "count": 1}]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_columns_chosen_in_a_list_are_kept_and_read_back():
    script = list_block() + """
const cols = [
  { key: "name", label: "Exchange" }, { key: "amount", label: "Amount" }, { key: "unit", label: "Unit" },
  { key: "formula", label: "Formula", hidden: true }, { key: "actions", label: "", kind: "actions" },
];
const options = cols.filter(choosable);
const shown = (choice) => options.filter((c) => columnShown(choice, c)).map((c) => c.key);
store.exchangeColumns = JSON.stringify(["amount", "formula"]);  // as the Exchanges panel kept it before
const legacy = readColumnChoice("exchangeColumns");
const chosen = chooseColumns({ shown: ["inChain"], hidden: [] }, options, ["unit"]);
store.other = "not json";
console.log(JSON.stringify({
  options: options.map((c) => c.key), first: shown(NO_CHOICE), legacy: shown(legacy),
  chosen, after: shown(chosen), unreadable: readColumnChoice("other"), none: readColumnChoice(undefined),
}));
"""
    import json

    got = json.loads(run_node(script))
    assert got["options"] == ["amount", "unit", "formula"]  # not the name, not the buttons
    assert got["first"] == ["amount", "unit"]  # hidden at first: the formula
    assert got["legacy"] == ["amount", "formula"]  # an array: the columns shown, the others hidden
    assert got["chosen"] == {"shown": ["inChain", "unit"], "hidden": ["amount", "formula"]}  # one not there now keeps its choice
    assert got["after"] == ["unit"]
    assert got["unreadable"] == {"shown": [], "hidden": []} and got["none"] == {"shown": [], "hidden": []}


def test_the_exchanges_panel_has_the_keys_of_the_popup_lists():
    plist = body("ListView")
    # Enter: the process of the tab; Ctrl/⌘+Enter: of a new tab
    assert "onUse(r, inTab)" in plist and 'const inTab = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter";' in plist
    # processes and flows (Row clicks); a window being edited uses no row in the tab: Enter edits its name
    assert "onUse=${edit ? (fields ? startNaming : undefined) : opens(onUse)}" in body("ProcessExchanges")
    # its rows are named by the Name display, as the tree and the tabs are
    assert "const n = processNames(m);" in APP and "const n = flowTitleNames({ name: f.name" in APP
    assert "...named(e)" in body("builtRows") and "...namedFlow(f)" in body("builtRows")
    # in a tab (a docked window): the window has the keys of the floating ones on its panels, ↑ on the first row goes
    # back to the active panel of its panel bar, ↓ on the panel bar enters the panel, and the tree leaves those keys to it
    info = body("ProcessWindow")
    assert "full ? dockedKeys : windowKeys(" in info and "toTabs: () => tabsBar.current" in info
    assert 'const first = body.current?.querySelector("[data-nav]");' in info
    assert "if (toTabs) toTabs(); else box.focus(" in body("windowKeys")
    assert 'tabindex="-1" onKeyDown=${onKeyDown}>' in body("DockedWindow")
    assert ".window > .info-body" in body("TabTree")  # floating or docked


def test_information_names_the_unit_and_the_location():
    info = body("ProcessInformation")
    assert "unitWithQuantity(unitName)" in info and "info.location_name" in info
    assert '<tr><th>Location</th><td>${info.location ? html`<span class="loc-chip">' not in info


def test_floating_windows_stay_open_until_closed():
    header = body("WindowHeader")
    assert "PinButton" not in APP and "onPin=${win" not in APP and "closeUnpinned" not in APP
    assert "menu.length > 0" in header  # no empty ⋯ menu
    keys = body("useWindowKeys")  # Esc closes the one in focus; a press elsewhere closes none
    assert 'if (!box.current?.matches(":focus-within")) return;' in keys and "mousedown" not in keys


def test_a_tab_goes_back_to_the_process_shown_before():
    tab = body("TabTree")
    app = body("App")
    # what a window shows is replaced, and left to come back to: from ← of its header and the title bar
    assert "leaveContent(id)" in body("App") and "showContent(" in app and "onBack=${backOf(id)}" in app
    assert "onReplace(id, row.meta)" in tab
    assert "onBack=${onBack || (float ? float.onBack : null)}" in tab
    assert "onBack=${onBack}" in body("DockedWindow")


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


def test_the_lists_of_impacts_and_the_members_take_the_row_gestures():
    # Impacts: a process or a flow listed (By process, By flow) or a contributor (By rule, By flow) is used by a
    # double-click as a row of the tree, and its right-click opens its window, no menu
    assert "useProcessMenu" not in APP and "Go to in tree" not in APP
    assert "onUse=${use && ((c, inTab) => use.process(c.index, inTab))}" in body("ProcessContributions")
    flows = body("FlowContribution")
    assert "onUse=${use && ((it, inTab) => use.flow(flowTarget(it), inTab))}" in flows and "rowMenu" not in flows
    rows = body("useContributorRows")
    assert "dblUse(use && ((inTab) => use.process(c.index, inTab)))" in rows and "onInfo(c.index, e.clientX, e.clientY)" in rows
    assert "goTo(c)" in rows  # its ⌖: the tree, at it
    for name in ["GlobalPanel", "FlowContribution"]:
        assert "contributorRows.props(c)" in body(name) and "onDblClick=${() => goTo(c)}" not in body(name), name
    assert "setExploreStamp((n) => n + 1);  // the window shows Explore" in body("TabTree")
    members = body("MembersWindow")  # a click selects a member; its right-click: its window
    assert "onClick: (e) => { if (!e.target.closest(\"input\")) setChosen(key); }" in members
    assert "onContextMenu: (e) => { e.preventDefault(); onMember(member); }" in members and "dblUse(onUse" in members
    assert "onUse=${useRow}" in body("TabTree")
    # the comparison lists: a double-click opens the process, flow or model in a new tab
    for name in ["CompareTab", "ObjectCompareTab"]:
        assert "<${TabUseContext.Provider} value=${use}>" in body(name) and "useTabOpening(id, onOpenTab)" in body(name), name
    for name in ["ComparisonList", "ComparisonAlternatives", "ObjectList"]:
        assert "onUse=${use && (" in body(name), name


def test_a_window_keeps_where_it_was_scrolled():
    # display: none loses the scroll of a view: a docked window behind another tab, a panel of the left sidebar
    for name in ["TabTree", "FlowTab", "ModelTab", "CompareTab", "ObjectCompareTab"]:
        assert "useKeptScroll(" in body(name), name
    assert "useKeptScroll(panels, open && tab)" in body("LeftSidebar")
    # the panels of a window share one body: each is shown where it was left
    assert "usePanelScroll(body, shown, target.index)" in body("ProcessWindow") and "scrollTo(0, 0)" not in body("ProcessWindow")
    assert "usePanelScroll(body, shown, current)" in body("FlowWindow")
    assert "requestAnimationFrame(step)" in body("scrollBack")  # back where it was once its content has come
    # a panel of the sidebar out of sight keeps its list (not read again, not drawn again)
    for name in ["ProcessesPanel", "BiospherePanel"]:
        assert ", !shown);" in body(name), name
    assert "if (paused) return { found: answer.found" in body("useFound")


def test_each_tab_says_what_a_double_click_does_there():
    for name in ["TabTree", "FlowTab", "ModelTab"]:
        assert "<${TabUseContext.Provider} value=" in body(name), name
    # a double-click replaces what the tab shows, a process, a flow or a model alike; Ctrl/⌘: a new tab
    for name in ["FlowTab", "ModelTab"]:
        assert "const open = (inTab) => (inTab ? onOpenTab : onReplace);" in body(name), name
    assert "(inTab ? onOpenTab : onReplace)(id" in body("TabTree")
    for name in ["FlowPanels", "ModelView", "ProcessWindow"]:
        assert "useContext(TabUseContext)" in body(name), name
    assert "use.model(f.method, inTab)" in body("FlowPanels") and "use.process(p.index, inTab)" in body("FlowPanels")
    assert "use.model(t.method, inTab)" in body("ProcessWindow")
    assert "use.flow({ flow: it.flows[0] }, inTab)" in body("ModelView")


def test_a_right_click_on_a_method_opens_its_model_card():
    # the impact models are a list: right-click or Space opens the impact model window, double-click or Enter opens the
    # model in a new tab (the mark box chooses the main one); no list icon of its own
    menu = body("MethodMenu")
    assert "const open = onModel && ((r, e) => { const [x, y] = pointOf(e); onModel(r.key, x, y); });" in menu and "onOpen=${open}" in menu
    assert "onUse=${onModelTab && ((r) => onModelTab(r.key))}" in menu and "makeMain" not in menu
    assert "model-open" not in APP and "function MethodTree(" not in APP and "function MethodPicker(" not in APP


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
            '["global", "By rule"], ["missing", "Uncharacterised"]];') in APP
    for gone in ("SIDE_PANELS", "SidePanelTabs", "SidePanelTabIcon", "function ChartPanel", "onCollapseSide", "side-slot"):
        assert gone not in APP, gone
    fu = body("TabTree")
    assert "slot=${`side-${id}`}" not in fu and "slot=${`groups-${id}`}" in fu
    assert "<${TreeExport} data=${allData}" in fu.split("const treeNode")[1].split("</section>`;")[0] and "<${MultiIndicator}" in fu and "<${ImpactsPanels}" in fu and "treePanels=${treePanels}" in fu
    info = body("ProcessWindow")
    assert 'treePanels?.contribution && { id: "contribution", label: "Impacts", icon: "impacts" }' in info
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


def test_the_tree_names_its_first_column_product():
    tree = body("Tree")
    assert "<tr><th>Product</th>" in tree and "Supply chain</th>" not in tree


def test_the_sidebar_is_fitted_to_the_window():
    # The workspace keeps its minimum; the left sidebar takes at most what is left
    assert "const WORKSPACE_MIN = 360;" in APP
    assert "clampWidth(width ?? FIRST_PANELS.leftWidth, PANEL_MIN, viewportWidth() - WORKSPACE_MIN - RESIZER)" in APP
    app = body("App")
    assert "leftWidthFor(width + ev.clientX - start)" in app


def test_a_flow_or_model_tab_shows_the_panels_of_the_last_process_tab():
    app = body("App")
    assert "processFocus.current[0] ?? windowIds.find((id) => !treeless(id)) ?? null" in app
    assert "focusedTab=${panelTab} follow=${followNote}" in app
    assert "${follow}" in body("LeftSidebar")
    follow = body("PanelsFollow")
    assert "the last process in focus" in follow and "This panel follows a process tab" in follow
    assert "A flow, model or compare window has none" in follow and "Open in new tab" not in follow


def test_app_js_parses(tmp_path):
    checks = {}
    for path in FILES:  # one node per file (--check takes one), all at once
        copy = tmp_path / f"{path.stem}.mjs"  # an ES module (its imports)
        copy.write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
        checks[path.name] = subprocess.Popen(["node", "--check", str(copy)], stdout=subprocess.PIPE,
                                             stderr=subprocess.PIPE, text=True)
    for name, process in checks.items():
        _, stderr = process.communicate()
        assert process.returncode == 0, f"{name}: {stderr}"


def test_compare_with_marks_compare_and_baseline_in_one_box():
    # The comparison list of a compare window is a list whose processes have the cycle mark, as the impact models:
    # ✓ compared, ★ the baseline; the box of its header ticks them all
    panel = body("ComparisonList")
    assert "<${ListView}" in panel and 'kind: "cycle"' in panel and "compareStep(usable, compare, e.id)" in panel
    assert "compareAll(usable, compare, list.map((e) => e.id), on)" in panel
    assert 'type="radio"' not in panel and 'type="checkbox"' not in panel
    assert "function CompareMark(" not in APP and "method-mark" not in APP


def test_name_display_is_a_setting_of_the_lens_not_of_the_tabs():
    # the names are the app's settings (the name display): the picks are fed from them, and saved with none of them
    assert "migrateNames(stored)" in body("initPicks")
    assert "naming: defaultNaming() || { recipe: { ...DEFAULT_RECIPE } }" in body("initPicks")  # else the app's setting
    assert "nameFormat: defaultNameFormat()" in body("initPicks")
    assert "naming" not in body("savePicks") and "nameFormat" not in body("savePicks")
    assert 'aria-label="Names"' not in body("ViewBar") and "RecipeEditor" not in body("ViewBar")
    # the readers of a tab's view get the names of the picks
    assert "viewNaming(picks?.naming" in body("TabTree")
    # the titles of the cards follow it
    assert "processTitle(info)" in body("ProcessWindow")
    assert "tabTitleNames(titles[id])" in body("PaneView")
    assert "processNames(t.state.root)" in body("compareLabels")
    assert "flowTitleNames(info)" in body("flowHead")


def run_node(script: str) -> str:
    result = subprocess.run(["node", "-e", script], capture_output=True, text=True, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    return result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_compare_mark_steps_like_the_method_boxes():
    script = body("compareSelection") + body("chosenOf") + body("compareStep") + """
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


def test_the_name_display_of_each_kind_is_in_its_panel():
    # No preset buttons any more: a recipe of processes and one of flows, a format of the impact models, each in the panel
    # that lists the kind (*Name display…* in its title) and in Settings; the project open follows at once
    display = body("NameDisplay")
    assert "<${RecipeEditor}" in display and "kinds=${[kind]}" in display and "<${ModelNameFormat}" in display
    assert "segmented" not in display and "PROCESS_NAMINGS" not in display and "FLOW_NAMINGS" not in display
    assert "picks.setNaming({ recipe: merged })" in display and "picks.setNameFormat(next)" in display
    assert 'saveSetting("naming"' in display and 'saveSetting("modelNames"' in display
    assert "example-main" in display and "flowTitleNames(SAMPLE_FLOW, { recipe })" in display
    for panel, kind in (("ProcessesPanel", "process"), ("BiospherePanel", "flow"), ("MethodMenu", "model")):
        assert f'html`<${{NameDisplay}} kind="{kind}"' in body(panel) and "names=${names}" in body(panel), panel
    settings = body("NameSettings")
    assert all(f'["{panel}", "{kind}"]' in settings for panel, kind in (("Processes", "process"), ("Biosphere", "flow"), ("Methods", "model")))
    # *Default settings (all)* clears them too
    dialog = body("SettingsDialog")
    assert "const kept = SECTIONS.map(([key]) => key);" in dialog
    assert 'key === "names" && picks' in dialog and "setNameFormat({ ...DEFAULT_NAME_FORMAT })" in dialog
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
                       "flowSecondary": "{compartment}, {subcompartment}",
                       "header": "{type} · {product} · {unit}", "flowHeader": "Flow · {kind} · {unit}"}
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
    for name in ("BuildForm", "AddModels"):
        assert "<${LibraryCoverage}" in body(name)
    coverage = body("LibraryCoverage")
    assert "are dropped" in coverage and "biosphere" in coverage
    assert "m.matched < m.factors" in body("ImpactModelList")


def test_the_sections_of_a_popup_list_fold_with_the_side_arrows():
    # Exchanges (and any list with sections): a section's header is a stop of up/down, right unfolds it (unfolded: goes
    # to its first row), left folds it; left on a row goes to its header; the shortcuts say so
    src = body("ListView")
    assert 'class=${`list-section ${section.className || ""}`} data-nav' in src and "onKeyDown=${sectionKeys(section)}" in src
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
    assert '<span class="section-title">${section.label}</span><${Chevron} open=${open} />' in section
    # no other fold button: the impact methods, the projects and the methods library are sections too
    assert "fold-caret" not in APP and "fold-caret" not in CSS
    assert ".fold-body {" in CSS and "--btn-bg" in CSS and "--btn-border" in CSS


def test_a_section_of_a_list_counts_its_rows_only_while_folded():
    section = body("ListView")
    assert "${!open && html`<span class=\"muted section-count\">${section.count ?? `${n} ${noun}" in section
    assert "${!shown && count != null" in body("Fold")


def test_one_colour_per_kind_of_window():
    for kind in ["process", "flow", "model", "compare"]:
        assert f"--kind-{kind}:" in CSS, kind
        assert f".kind-{kind}" in CSS, kind
    assert "--category" not in CSS  # models take --kind-model
    assert "--flow-color" not in APP and "--flow-color" not in CSS  # a flow's colour no longer follows its type
    assert 'kind-${kindOfTitle(titles[id])}' in body("PaneView")
    assert "exchange-window" not in APP  # an exchange is read under its row, not in a window


def test_the_focused_card_is_framed_and_its_tab_title_shown_in_full():
    pane = body("PaneView")
    assert '${focused ? "window-focus" : ""}' in pane
    assert ".pane.window-focus .pane-tab.active { flex-shrink: 0; max-width: min(480px, calc(100% - 36px)); border: 2px solid var(--kind)" in CSS
    assert ".pane.window-focus .pane-tab.active .pane-tab-title { white-space: normal;" in CSS
    assert ".floating-window:focus-within { border-color: var(--kind);" in CSS
    assert "body:has(.floating-window:focus-within) .pane.window-focus > .pane-body::after { display: none; }" in CSS


def test_a_floating_window_has_no_pin():
    assert ".window-header-icons button.pin" not in CSS and ".floating-window.pinned" not in CSS


def test_the_list_has_a_mark_column_and_a_tick_on_its_section_headers():
    # U1, U6: the mark is a tick (on, off; partly ticked: –) or a cycle (off, ✓, ★); a section header ticks all its rows
    src = body("ListView")
    assert "${mark && rowMark(r)}" in src and "tickAll(section.items" in src
    assert 'e.key === "x" && mark' in src  # x steps the mark of a row, or ticks a section
    assert 'const MARK_SIGNS = { off: "", on: "✓", some: "–", ticked: "✓", main: "★" };' in APP
    assert "row-mark ${kind} ${state}" in body("Mark")
    assert ".row-mark.on, .row-mark.some, .row-mark.ticked" in CSS


def test_the_impact_models_are_one_list_everywhere():
    # the Methods panel (cycle) and the models chosen at a build, a copy or an addition (tick)
    assert "<${ImpactModelList} rows=${rows} mark=${mark}" in body("MethodMenu")
    for name in ("BuildForm", "LibraryForm", "AddModels"):
        assert "<${ImpactModelList} methods=" in body(name), name
    models = body("ImpactModelList")
    assert "<${ListView}" in models and "sections=${sections}" in models and 'kind: "unit"' in models
    assert "picking ? tickMark(chosen, setChosen) : cycle" in models


def test_sections_fold_by_their_header_everywhere():
    # U2: the projects table is sections; the unlinked flows are a Fold
    dialog = body("ProjectsDialog")
    assert "isFolded=${isFolded} onFold=${toggleFold}" in dialog and ": !unfolded.has(key)" in dialog
    assert 'savePreference("unfoldedProjects"' in dialog
    assert '<${Fold} className="model-unlinked"' in body("UnlinkedFlows")
    assert "model-unlinked > .fold-toggle" not in CSS


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_tick_of_a_section_and_the_cycle_of_the_models():
    import json

    script = "const html = () => null;\n" + APP[APP.index("const tickOf = "):APP.index("// A cell after the name")] + body("modelCycle") + """
const methodLabel = (m) => m.name.join(" | ");
const out = [tickOf([1, 2], () => "on"), tickOf([1, 2], (r) => (r === 1 ? "ticked" : "off")), tickOf([1, 2], () => "off")];
let main = 0, selected = [0, 1];
const cycle = () => modelCycle({ main, setMain: (i) => { main = i; }, selected, setSelected: (s) => { selected = s; } });
cycle().mark.step({ key: 2 }); out.push([main, selected]);          // off -> shown together
cycle().mark.step({ key: 1 }); out.push([main, selected]);          // ticked -> main, the main before stays ticked
cycle().makeMain(2); out.push([main, [...selected].sort()]);        // a double-click: the main model
cycle().mark.setAll([{ key: 0 }, { key: 1 }, { key: 2 }], false); out.push([main, selected]);  // the main stays ticked
console.log(JSON.stringify(out));
"""
    assert json.loads(run_node(script)) == ["on", "some", "off", [0, [0, 1, 2]], [1, [0, 1, 2]], [2, [0, 1, 2]], [2, [2]]]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_comparison_list_ticks_all_its_processes_and_keeps_a_baseline():
    import json

    script = body("compareSelection") + body("chosenOf") + body("compareStep") + body("compareAll") + """
const compareLabels = () => ({ short: {}, full: {}, common: null });
const tabs = [{ id: "a" }, { id: "b" }, { id: "c" }];
console.log(JSON.stringify([
  compareAll(tabs, { chosen: ["a"], baseline: "a" }, ["b", "c"], true),
  compareAll(tabs, { chosen: ["a", "b", "c"], baseline: "b" }, ["b", "c"], false),
  compareAll(tabs, { chosen: ["b"], baseline: "b" }, ["b"], false),
]));
"""
    assert json.loads(run_node(script)) == [
        {"chosen": ["a", "b", "c"], "baseline": "a"},
        {"chosen": ["a"], "baseline": "a"},
        {"chosen": ["b"], "baseline": "b"},
    ]


def test_the_methods_library_is_managed_in_settings():
    # a section of Settings, not a section under the projects: its panels, folder trees and mapping files
    assert '["library", "Methods library"]' in APP and "<${MethodsLibrary} />" in body("LibrarySettings")
    assert "MethodsLibrary" not in body("ProjectsDialog")
    page = body("MethodsLibrary")
    panel = body("DatabaseFlowsPanel")
    assert "<${DatabaseFlowsPanel}" in page and "<${CoverageBar}" in panel and "<${FlowsWithoutFactor}" in panel
    assert "<${PanelBar}" in page and all(f"<${{{p}}}" in page for p in ("LibraryPanel", "ProjectsPanel", "MappingFiles"))
    for name in ("LibraryPanel", "ProjectsPanel"):
        assert "<${FolderTree}" in body(name) and "<${CoverageBar}" in body(name) and "coverageColumns(" in body(name), name
    # mapping files are chosen where models meet a database: a build, an addition, a CSV import, the coverage
    for name in ("BuildForm", "AddModels", "LibraryForm", "CoverageBar"):
        assert "<${MappingMenu}" in body(name), name
    assert "mappings: used" in body("BuildForm") and "project: origin.project, mappings," in body("AddModels")
    assert "SETTINGS.open = " in body("App")


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_folders_of_the_methods():
    import json

    script = APP[APP.index("const byLabel = "):APP.index("// The impact models as a tree of folders")] + """
const names = [["EF", "climate", "GWP100"], ["EF", "climate", "GWP20"], ["EF", "water", "use"], ["Mine"], ["IPCC", "climate", "GWP100"]];
const shape = (nodes) => nodes.map((n) => (n.folder ? [n.label, n.folder.path.length, n.folder.items.length, shape(n.folder.children)] : n.label));
console.log(JSON.stringify(shape(folderTree(names.map((name) => ({ name })), (m) => m.name))));
"""
    # a folder holding one thing is joined to it
    assert json.loads(run_node(script)) == [
        ["EF", 1, 3, [["climate", 2, 2, ["GWP20", "GWP100"]], "water | use"]], "IPCC | climate | GWP100", "Mine"]


def test_the_lists_built_apart_are_lists():
    # U3: the coverage lists, the contributions, the flows of the Biosphere panel, the rules, the projects, the storage,
    # the library
    for name in ("CoverageList", "ContributionList", "BiospherePanel", "GroupPanel", "ProjectsDialog", "StorageDialog",
                 "FolderTree", "MappingFiles", "CurateNames", "MethodEditor"):
        assert "<${ListView}" in body(name) or "${list({" in body(name), name
    for gone in ("function CoverageTable(", "function FlowSearch(", "function MethodSelect(", '<ul class="rules">',
                 "storage-table", "coverage-tree", 'class="process-row', "pane-group", "method-filter", "method-tree"):
        assert gone not in APP, gone
    assert "selectable=${false}" in body("StorageDialog")  # no rows of objects: no selection, no gestures
    # the coverage filter box is the server's search, its sections are kept folded in the browser as before
    coverage = body("CoverageList")
    assert "query=${query} setQuery=${setQuery}" in coverage and "isFolded=${isFolded} onFold=${fold}" in coverage
    assert 'loadPreference("foldedUnits"' in body("useFoldedUnits")
    # Compare with (not in a form): a menu, not a native list
    assert "<${MenuButton}" in body("ReferenceMenu") and "<select" not in body("ReferenceMenu")


def test_a_row_takes_no_keys_typed_in_its_fields_and_the_filter_sends_no_form():
    src = body("ListView")
    assert 'e.target.closest("input, textarea, select, [contenteditable]")' in src
    assert 'else if (e.key === "Enter") e.preventDefault();' in src  # in a form (the build's picker)
    assert 'type="button" class="link"' in src


def test_list_rows_look_alike_outside_windows():
    # the list's look is the list's own, not that of the windows' bodies
    assert ".info-body table.plist" not in CSS and ".list-view table.plist tr.selected > td" in CSS




def test_every_window_is_one_frame_floating_or_docked():
    # One window (docs/glossary.md, U4): a process, flow or impact model window is one component, drawn floating or
    # docked by ``Window``; a tab is that window docked, not a component of its own
    assert "return docked ? h(DockedWindow, props) : h(FloatingWindow, props);" in body("Window")
    for name in ["ProcessWindow", "FlowWindow", "ModelWindow"]:
        assert "<${Window} docked=${docked}" in body(name), name
    assert "<${ProcessWindow} windowKey=${float ? float.key : id} docked=${!float}" in body("TabTree")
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
    assert "<${WindowHeader} head=${head} compare=${compare} edit=${edit} menu=${menu} onBack=${onBack} />" in docked  # no ×, no dock
    assert "const asTab = !docked && info && onOpenTab" in body("FlowWindow")
    assert "const asTab = !docked && onOpenTab" in body("ModelWindow")
    assert "onClose=${onClose} onBack=${onBack} onDock=${onDock}" in body("ProcessWindow")  # a tab's floating window gives it
    # the keys of a docked flow or model window: those of the windows, nothing closes it
    assert "onClose: docked ? () => {} : onClose" in body("FlowWindow") and "onClose: docked ? () => {} : onClose" in body("ModelWindow")
    assert ".docked-window > .panel-bar { padding: 0 6px;" in CSS and ".docked-window > .info-body { flex: 1;" in CSS


def test_every_window_has_one_header():
    # One window header (U11): kind mark, name, subtitle, then ←, compare, pencil, ⋯, dock, × where they apply
    assert APP.count('class="window-header"') == 1
    header = body("WindowHeader")
    for part in ["${head.mark}", "${head.name}", "${head.chips}", "window-subtitle", "<${BackButton} onBack=${onBack} />", "<${MenuButton} items=${menu} />",
                 "<${CompareButton} compare=${compare} />", "<${DockButton} onDock=${onDock} />", 'aria-label="Close"']:
        assert part in header, part
    assert "<${WindowHeader} head=${head} compare=${compare} edit=${edit} menu=${menu} onBack=${onBack} onDock=${onDock} onClose=${onClose}" in body("FloatingWindow")
    assert 'e.target.closest(".window-header")' in body("FloatingWindow")  # the header moves a floating window
    assert ".floating-window > .window-header { cursor: move;" in CSS and ".info-head { cursor: move" not in CSS
    # the heads of the kinds: data for the header, not markup of their own
    assert "return {\n    mark: html`<${FlowIcon}" in body("flowHead")
    assert 'mark: html`<span class="kind-mark model"' in body("ModelView")
    assert "head=${{\n        mark: html`<${ProcessIcon}" in body("ProcessWindow")
    assert 'class="info-head"' not in body("FloatingWindow") + body("DockedWindow") + body("ProcessWindow") + body("FlowWindow")


def test_the_members_of_a_row_are_one_tool_window():
    # The members of an others, group or merged row: one tool window (move, resize, pin; it does not dock)
    tool = body("ToolWindow")
    assert "<${FloatingWindow}" in tool and "onDock" not in tool and "className=${`tool-window ${className}`}" in tool
    members = body("MembersWindow")
    assert '<${ToolWindow} target=${target} win=${win} label="Members" className="members-window"' in members
    assert 'row.kind === "others" ? othersMembers(' in members
    tree = (STATIC / "js" / "tree.js").read_text(encoding="utf-8")
    assert 'import { ToolWindow } from "./windows.js";' in tree  # without it the window does not open
    windows = body("TabTree").split("function renderWindow(p)")[1].split("\n  }\n")[0]
    assert windows.count("<${MembersWindow} ...${common}") == 2 and "win: stack.win(p)" in windows
    assert ".tool-window { --kind: var(--muted); }" in CSS
    assert ".members-window .details-list tr.member { cursor: pointer; }" in CSS


def test_window_names_follow_the_glossary():
    for gone in ["POPUP_OPENERS", "CATEGORY_OPENERS", "POPUP_MIN", "optionsPop", "card=${", "card?.", "treeSlot", "windowPanels",
                 "dockAt(x, y, popup)", '"Activity information"', '"Exchange information"', "PANEL_MIN.side"]:
        assert gone not in APP, gone


def test_floating_windows_belong_to_the_workspace_not_to_a_tab():
    # The floating windows are the workspace's (App), drawn above the panes: they stay when another tab is shown
    app = body("App")
    assert "const [floating, setFloating] = useState([]);" in app
    assert '<div class="floating-layer"' in app and "${floating.map(renderFloating)}" in app
    assert "<${WindowsContext.Provider} value=${windowsApi}>" in app
    # a tab opens its objects there, or, floating, follows the link in place (← comes back)
    for name in ["FlowTab", "ModelTab"]:
        assert "const openLink = (target) => (float ? float.follow(target) : windows.open(target, id));" in body(name), name
    tree = body("TabTree")
    assert "return float ? float.follow(next) : windows.open(next, id);" in tree
    assert "objectWindow" not in APP and "embedded" not in tree and "PLAIN_VIEW" not in APP
    # the exchange of a tree row is read under it, with what the tree knows of it; Esc closes it
    assert "parents=${row.kind === \"process\" ? suppliedTo(row, rowsById) : []}" in tree
    assert 'document.addEventListener("keydown", onKey, true)' in body("DetailRow")


def test_a_floating_process_window_is_the_window_of_a_tab():
    # The same component, tree and panels (Impacts and its sub-panels), floating or docked
    app = body("App")
    assert "h(TabTree, { ...props, onNewTab: () => actions.add(focus), onCloseTab: () => closeWindow(w.key) })" in app
    tree = body("TabTree")
    assert "docked=${!float} active=${visible} tree=${treeNode}" in tree
    window = body("ProcessWindow")
    assert "const full = !!tree;" in window and "full && { id: \"explore\"" in window
    assert "${full && html`<div class=\"docked-tree\"" in window


def test_a_floating_window_takes_the_focus_when_pressed():
    assert "win.onFocus?.();" in body("FloatingWindow")
    app = body("App")
    assert "onFocus: () => setFloatFocus(w.key)" in app
    assert "const focusedTab = focusedFloat?.id ?? (focusedFloat ? null : activeTabOf(focus));" in app
    # a press in a pane gives the focus back to its tab
    assert "focus: (paneId) => { setFloatFocus(null); if (paneId !== focus) setFocus(paneId); }," in app
    # the tree of a floating window takes its keys in its window
    assert "|| (!own && e.target.closest?.(\".floating-window\"))) return;" in body("TabTree")


def test_the_graph_and_sankey_write_shares_or_absolute_values():
    strip, graph = body("ViewStrip"), body("GraphDisplay")
    assert 'k !== "values" || display !== "list"' in strip  # the list has both columns
    assert 'bar.setView({ ...bar.view, values: k })' in strip
    assert 'view.values === "absolute"' in graph and "truncate(written(r, s), 30)" in graph
    assert 'values: "share",' in APP.split("const DEFAULT_VIEW = {")[1].split("columns:")[0]  # kept with the view options


def test_floating_windows_are_kept_with_the_workspace():
    app = body("App")
    assert "floating: (current.current.floating || []).filter((w) => w.id).map((w) => ({ id: w.id, rect: w.rect, at: w.at }))" in app
    assert "setFloating((saved.floating || []).filter((w) => states.current[w.id])" in app


def test_the_view_options_strip_is_one_line_of_icons():
    # One icon per section; a click shows its choices under the line (one at a time), again or Esc hides them
    strip = body("ViewStrip")
    for key in ["display", "cutoff", "organize", "group", "color", "rows", "values"]:
        assert f'["{key}", ' in APP.split("const VIEW_SECTIONS =")[1].split(";")[0]
    assert "setOpen((o) => (o === key ? null : key))" in strip
    assert 'e.key !== "Escape" || !open' in strip and "e.stopPropagation()" in strip
    assert "<${ViewIcon} name=${key === \"display\" ? display : key} />" in strip  # the display's icon is the display shown
    assert "<${ViewBar} ...${bar} section=${open} />" in strip and "section ? sections[section]" in body("ViewBar")
    assert "collapsed" not in strip and "onCollapse" not in strip  # always one line: no collapsed strip
    assert ".view-strip-box {" in CSS and ".view-options-window" not in CSS
    assert ".view-strip-toggle" not in CSS and ".view-strip-summary" not in CSS and ".view-strip-box.collapsed" not in CSS
    # The tree's keys leave the strip alone (Enter, Space on its buttons)
    assert ".view-strip-box, .window > .window-header" in body("TabTree")


def exchange_sections_script() -> str:
    # The sections of the Exchanges panel as the page has them: the form's sections (edit.js's DATASET_SECTIONS, read by
    # EXCHANGE_SECTIONS) and the functions that build the sections. ``plural`` is format.js's without the separators.
    start = APP.index("const DATASET_SECTIONS = [")
    sections = APP[start:APP.index("];", start) + 2]
    chunk = APP[APP.index("const EXCHANGE_SECTIONS = ["):APP.index("\nfunction ProcessExchanges(")]
    return sections + "\n" + chunk + "\nconst plural = (n, one) => `${n} ${one}${n === 1 ? \"\" : \"s\"}`;\n"

@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_exchanges_sections_nest_and_drop_the_empty_ones():
    import json

    script = exchange_sections_script() + """
const row = (section, compartment) => ({ section, compartment });
const shown = [
  row("product"), row("technosphere"), row("technosphere"), row("waste"), row("avoided"), row("resource"),
  row("emission", "water"), row("emission", "air"), row("emission", "air"), row("emission", ""), row("emission", "Soil"),
  row("emission", "biosphere"),
];
const flat = (sections) => sections.map((s) => ({ key: s.key, label: s.label, parent: s.parent ?? null, depth: s.depth || 0,
  n: s.items.length, count: s.count ?? null }));
console.log(JSON.stringify({
  nested: flat(exchangeSections(shown, "nested")),
  form: flat(exchangeSections(shown, "form")),
  onlyProducts: flat(exchangeSections([row("product")], "nested")),
  none: flat(exchangeSections([], "nested")),
  noAvoided: exchangeSections([row("technosphere"), row("emission", "air")], "nested").map((s) => s.key),
  noCompartment: exchangeSections([row("emission", "")], "nested").map((s) => s.label),
}));
"""
    got = json.loads(run_node(script))
    nested = [(s["key"], s["label"], s["parent"], s["depth"], s["n"], s["count"]) for s in got["nested"]]
    assert nested == [
        ("tech", "Technosphere", None, 0, 0, "5 exchanges"),
        ("tech:product", "Products", "tech", 1, 1, "1 exchange"),
        ("tech:in", "Inputs", "tech", 1, 2, "2 exchanges"),
        ("tech:waste", "Outputs (waste)", "tech", 1, 1, "1 exchange"),
        ("tech:avoided", "Avoided products", "tech", 1, 1, "1 exchange"),
        ("elem", "Elementary", None, 0, 0, "7 exchanges"),
        ("elem:in", "Inputs", "elem", 1, 1, "1 exchange"),
        ("elem:out", "Outputs", "elem", 1, 6, "6 exchanges"),  # not split by compartment
    ]
    # the form: its sections in the order of the process form, the empty ones dropped
    assert [(s["key"], s["n"]) for s in got["form"]] == [
        ("product", 1), ("technosphere", 2), ("resource", 1), ("emission", 6), ("waste", 1), ("avoided", 1)]
    assert all(s["count"] is None and s["depth"] == 0 for s in got["form"])
    assert [(s["key"], s["parent"], s["n"], s["count"]) for s in got["onlyProducts"]] == [
        ("tech", None, 0, "1 exchange"), ("tech:product", "tech", 1, "1 exchange")]
    assert got["none"] == []
    assert got["noAvoided"] == ["tech", "tech:in", "elem", "elem:out"]
    assert got["noCompartment"] == ["Elementary", "Outputs"]


def test_the_exchanges_panel_setting_chooses_the_sections():
    # The Settings' view section has the setting (*Default settings* clears it); the panel reads it, the list keeps
    # its key per layout; the nested headers are drawn by the list's sections, not by the panel
    dialogs = body("SettingsDialog") + body("ViewSettings")
    assert '"exchangeSections"' in APP.split("const SECTION_SETTINGS")[1].split(";")[0]
    assert "exchangeSections: useSetting(\"exchangeSections\")" in dialogs
    assert 'title="Exchanges panel"' in dialogs and 'label="Sections"' in dialogs
    assert 'value=${exchangeSections === "form" ? "form" : "nested"}' in dialogs
    assert 'setExchangeSections(k === "form" ? "form" : null)' in dialogs  # the default is saved as null
    panel = body("ProcessExchanges")
    assert 'loadSetting("exchangeSections", "nested")' in panel and "exchangeSections(shown, layout)" in APP
    assert 'dataset-${index ?? "new"}-${layout}' in panel
    plist = body("ListView")
    assert "underFolded(section)" in plist and "data-depth=${section.depth || 0}" in plist
    assert "depth=${depth}" in plist and "top.map((r) => row(r))" in plist


def test_the_graph_and_sankey_controls_are_the_orientation_and_fit_view():
    # No Cycles toggle (the Graph always shows each process once) and no 100 % button
    graph = body("GraphDisplay")
    assert ">Fit view</button>" in graph and "100 %</button>" not in graph and ">Cycles</button>" not in graph
    assert "if (!sankey) return layoutGraph(rows, orientation, rootImpact, shareBasis);" in graph
    assert "function layoutTree(" not in APP and "setCycles" not in APP and 'savePreference("cycles"' not in APP
