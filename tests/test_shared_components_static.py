"""The objects of the page that are one component each (docs/glossary.md, section 2: U5, U7, U8, U9, U12): panel bars,
menus, dialogs, notices and states, export menus. Checks of the page's script and styles (no browser here)."""

import re

from lca_viewer.server import STATIC

from page_source import APP, FILES, body  # noqa: E402,F401
CSS = (STATIC / "style.css").read_text(encoding="utf-8")



def test_one_panel_bar():
    # U5: the process window, the flow window and tab, the sub-panels of Impacts, the left sidebar and Compare
    # a flow tab is the flow window docked (``FlowTab`` draws ``FlowWindow``): its bar is the window's
    assert "<${FlowWindow} docked" in body("FlowTab")
    for name in ["ProcessWindow", "FlowWindow", "ImpactsPanels", "LeftSidebar", "ComparisonView"]:
        assert "<${PanelBar}" in body(name), name
    assert "FlowPanelBar" not in APP
    assert 'class="tabs' not in APP and 'class="tabs' not in body("PanelBar")
    # the one tablist other than the panel bar's: a pane's tab bar (its tabs are windows, not panels)
    assert APP.count('role="tablist"') == 2 and 'class="pane-tabs" role="tablist"' in APP
    bar = body("PanelBar")
    # icons when too narrow, measured against the width the names take; ← → between panels everywhere
    assert "new ResizeObserver(fit)" in bar and "setNarrow(true)" in bar and "<${PanelIcon} name=${p.icon} />" in bar
    assert "tabKeys(panels.map((p) => p.id), current, setCurrent, vertical)(e)" in bar
    # the left sidebar's panel bar stands vertically (icons, ↑ ↓); a click on the icon of the panel shown hides it
    assert "const icons = narrow || vertical;" in bar
    side = body("LeftSidebar")
    assert "<${PanelBar} vertical shown=${open}" in side and "if (id === tab && open) setOpen(false)" in side
    assert "<${DatabaseSelect} databases=${databases} compact=${!open} onProjects=${onProjects} />" in side and "onClick=${onSettings}" in side
    assert "<${DatabaseSelect}" not in body("App") and "sidebar-reopen left" not in APP
    # the Projects dialog opens from the database selector only (no button of the top bar)
    assert "onProjects=${() => setProjectsOpen(true)}" in APP and ">Projects</button>" not in APP
    assert "run: () => onProjects()" in body("DatabaseSelect") and 'label: "Open new…"' in body("DatabaseSelect")
    assert "database-title" not in APP and 'label="Database"' in body("DatabaseSelect")
    # every panel has an icon
    for line in re.findall(r"\{ id: \"[a-z]+\", label: [^\n]*", body("ProcessWindow")):
        assert "icon:" in line, line
    assert all(f'icon: "{icon}"' in APP for icon in ["factors", "emitters", "same"])
    assert ".panel-bar.narrow .panel-bar-list" in CSS and ".tabs {" not in CSS


def test_one_menu():
    # U7: MenuButton opens the one menu (MenuList); right-click menus are the same menu at the pointer
    assert body("MenuList").count('class="menu"') == 1
    assert APP.count('class="menu') == 1 + APP.count('class="menu-')  # no other menu drawn by hand
    assert "menu context" not in APP and "column-menu" not in APP
    assert "<${MenuList}" in body("MenuButton") and "<${MenuList}" in body("ContextMenu")
    assert "<${ContextMenu}" in body("ColumnMenu") and "<${ContextMenu}" in body("useContextMenu")
    assert "useContextMenu()" in body("useProcessMenu")
    assert "<${MenuButton}" in body("SaveMenu") and "useEffect" not in body("SaveMenu")
    for name in ["SetMenu", "PaletteSwitch", "DatabaseSelect"]:
        assert "<${MenuSelect}" in body(name) and "<select" not in body(name), name
    assert "<${MenuButton}" in body("MenuSelect")
    # a native list stays inside forms only: the project of a library form
    project = body("ProjectSelect")
    assert "if (!inForm)" in project and "<${MenuSelect}" in project
    assert "<${ProjectSelect} inForm" in body("LibraryForm") and "<${ProjectSelect} inForm" not in body("MethodEditor")
    # the keys of the menu
    for key in ['"ArrowDown"', '"ArrowUp"', '"Home"', '"End"', '"Escape"']:
        assert key in body("MenuList"), key
    assert ".menu-separator" in CSS and ".menu-heading" in CSS and ".menu-check" in CSS


def test_one_dialog():
    # U8: Modal is the dialog, with one dialog header; Esc closes the dialog on top only
    assert APP.count("modal-backdrop") - APP.count('querySelector(".modal-backdrop")') == 1
    assert "modal-backdrop" in body("Modal") and "<${DialogHeader}" in body("Modal")
    assert "dialogStack[dialogStack.length - 1] !== token" in body("Modal")
    for name in ["AttributionHelp", "DatasetForm", "ProjectsDialog", "StorageDialog", "SettingsDialog"]:
        assert "<${Modal}" in body(name), name
        assert 'class="info-head"' not in body(name), name
    # the welcome page shows the Projects dialog's content: the same Modal, drawn as the page
    assert "page=${!onClose}" in body("ProjectsDialog") and "load-page" not in APP
    assert "<${ProjectsDialog} missing=" in body("App")
    # the process form keeps its buttons in the dialog's footer, and Esc for the pickers inside
    form = body("DatasetForm")
    assert "footer=${footer}" in form and 'escapes=${(e) => !e.target.closest?.(".node-picker, .editing")}' in form
    assert "addEventListener" not in form and "addEventListener" not in body("AttributionHelp")
    assert ".dialog-header" in CSS and ".dialog-footer" in CSS and ".dialog.dialog-page" in CSS


def test_notices_status_and_empty_states():
    # U9: one notice (the foot of the page, above the tree), one status (the top bar), one empty state
    assert 'class="toast' not in APP and "setToast" not in APP
    assert '<${Notice} place="page"' in body("App") and 'action="Undo"' in body("App")
    tree = body("TabTree")
    assert '<${Notice} place="tree"' in tree and "undoLast();" in tree
    assert "undoable: true" in tree and "undoable: !!removed" in tree
    notice = body("Notice")
    assert "setTimeout(onDismiss, timeout)" in notice and "onMouseEnter" in notice
    assert APP.count('class=${`notice') == 1
    assert '<${Status} kind="failed"' in body("App") and '<${Status} kind="busy"' in body("App")
    assert "error-inline" not in APP and 'class="arriving' not in APP
    assert "Waiting" not in APP
    assert APP.count('class="empty') == 0 and 'class=${`empty' in body("EmptyState")
    follow = body("PanelsFollow")
    assert "<${EmptyState} inline" in follow and "<${EmptyState}>" in follow
    for gone in [".toast", ".error-inline", ".arriving", ".waiting", ".panels-follow"]:
        assert gone not in CSS, gone
    assert ".notice.at-page" in CSS and ".status.failed" in CSS and ".empty.busy" in CSS and ".empty.inline" in CSS


def test_one_export_menu():
    # U12: the tree's export is the export menu, its image drawn off the page by a function
    export = body("TreeExport")
    assert "<${ExportMenu} chart=${image}" in export and "window-tools" not in APP
    assert 'typeof chart === "function"' in body("ExportMenu")
    assert "getDataURL" not in export.replace("offscreenImage", "")
    for name in ["CompareBars", "CompareDifference", "CompareMethods", "MultiIndicator", "GlobalPanel"]:
        assert "<${ExportMenu}" in body(name), name
