# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The status bar, Settings and the Projects dialog in the page's script (no browser here)."""

import shutil
import subprocess

import pytest

from lca_viewer.server import STATIC

from page_source import APP, FILES, body  # noqa: E402,F401



def status_bar() -> str:
    """The status bar: its frame (``statusBar``: the notices of the project, the app's name) and the fields ``App`` gives
    it with a project open."""
    start = APP.index('<footer class="status-bar">')
    frame = APP[start:APP.index("</footer>", start)]
    fields = APP.index("${statusBar(html`\n        <${FocusField}")
    return frame + APP[fields:APP.index("</div>", fields)]


def test_the_source_link_and_the_shortcuts_are_in_settings():
    # Settings › About links the source code; Settings › Shortcuts lists the keys: the status bar has no icon for them
    assert "SOURCE_URL" not in status_bar() and "SourceIcon" not in status_bar() and "KeyboardIcon" not in status_bar()
    assert "source-link" not in APP
    assert "href=${SOURCE_URL}" in body("AboutSettings") and "info?.version" in body("AboutSettings")
    assert "SHORTCUTS.map(" in body("ShortcutSettings")
    assert "ShortcutsDialog" not in APP and "shortcutsOpen" not in APP


def test_settings_is_a_dialog_of_sections():
    dialog = body("SettingsDialog")
    sections = APP[APP.index("const SECTIONS = ["):APP.index("];", APP.index("const SECTIONS = ["))]
    for key in ['"view"', '"methods"', '"rules"', '"colours"', '"shortcuts"', '"about"']:
        assert key in sections, key
    assert '"names"' not in sections  # the name display is in the panels of the left sidebar
    assert "section" in dialog.split(")")[0] and 'class="settings-nav"' in dialog and "resetAll" in dialog
    # the Colours… links open its Colours section; the status bar's icon its first one
    assert 'showColours: () => setSettingsOpen("colours")' in body("App")
    assert "section=${settingsOpen}" in body("App")
    # each section resets its own settings; each setting says in one line what it does
    assert "<${SectionHead}" in body("ViewSettings") and "onReset=${onReset}" in body("ViewSettings")
    assert '<p class="setting-hint">' in body("Setting")


def test_the_defaults_of_settings_start_new_tabs_and_databases():
    # a new tab's view and its reset follow Settings › View options
    assert ": defaultView());" in APP[APP.index("const preferredView = "):]  # unless Settings says: the last tab's
    tab = body("TabTree")
    assert "preferredStart(!explorer && !!initial?.state).display" in tab and "useState(() => preferredStart().cutoff)" in tab
    assert "setView({ ...defaultView(), recipe:" in tab and "...DEFAULT_VIEW, recipe" not in tab
    assert "loadSetting(\"view\", {})" in body("defaultView")
    # a database opened with no picks yet starts with the models, rule set and names of Settings
    picks = body("initPicks")
    assert "defaultModels(info)" in picks and "defaultRuleSet()" in picks and "defaultNameFormat()" in picks and "defaultNaming()" in picks
    assert "defaultPicks(info)" in body("App")
    css = (STATIC / "style.css").read_text(encoding="utf-8")
    assert ".settings-nav" in css and ".setting-hint" in css and ".dialog.shortcuts-dialog" not in css


def test_no_shut_down_button_closing_the_last_tab_stops_the_app():
    assert "ShutDownButton" not in APP and "/api/shutdown" not in APP
    assert "/api/tab/bye" in APP and "/api/tab/alive" in APP


def test_storage_opens_from_the_projects_dialog():
    assert "Storage" not in status_bar()
    assert "<${StorageButton}" in body("ProjectsDialog") and "<${StorageDialog}" in body("ProjectsDialog")
    assert "storageOpen" not in body("App")


def test_the_status_bar_names_the_focused_card_and_has_no_left_panel_button():
    # the focused card is plain text: it no longer opens the pop-up of the tab (its row of the Processes panel does)
    assert "<${FocusField}" in status_bar() and "WINDOW_OPENERS[focusedTab]" not in status_bar()
    assert "SidebarIcon" not in status_bar()
    label = body("focusLabel")
    for kind in ["Model ·", "methodTitle(method)", '"Flow"', '"Process"', "tabTitleNames(title)"]:  # named as the tab is
        assert kind in label, kind


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_focused_card_labels(tmp_path):
    script = tmp_path / "label.mjs"
    script.write_text(body("focusLabel") + """
const methodTitle = (m) => m.name.join(" | ");
// the Name display's default: a process by its product, a flow by its substance, the location or compartment in grey
// (a compare window: "Compare", its process in grey)
const tabTitleNames = (t) => (t.compare ? { main: t.name, qual: t.process?.name || "" }
  : { main: t.flow === undefined ? t.reference_product || t.name : t.name, qual: t.location || "" });
const info = { methods: [{ name: ["EF v3.1", "climate change"] }] };
console.log(JSON.stringify([
  focusLabel(info, { name: "steel production, converter", reference_product: "steel", location: "GLO", index: 3 }),
  focusLabel(info, { name: "Carbon dioxide", location: "air", flow: 7 }),
  focusLabel(info, { model: 0 }),
  focusLabel(info, null),
  focusLabel(info, { compare: true, name: "Compare", process: { name: "steel production", location: "GLO" } }),
  focusLabel(info, { compare: true, name: "Compare", process: null }),
]));
""", encoding="utf-8")
    result = subprocess.run(["node", str(script)], capture_output=True, text=True, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == ('["Process · steel (GLO)","Flow · Carbon dioxide (air)",'
                                     '"Model · EF v3.1 | climate change",null,'
                                     '"Compare · steel production","Compare · no process"]')


def test_the_fields_of_the_status_bar_are_grey_and_set_apart():
    css = (STATIC / "style.css").read_text(encoding="utf-8")
    bar = status_bar()
    assert bar.count('class="status-field"') == 2  # the model and the rules; the focus field is the first
    assert '<span class="status-label">Model</span>' in bar and '<span class="status-label">Rules</span>' in bar
    assert '<span class="status-field focus-field"' in body("FocusField") and 'class="status-label">${kind}' in body("FocusField")
    assert ".status-bar .status-field + .status-field { border-left: 1px solid var(--border); }" in css
    assert "color: var(--muted)" in css[css.index(".status-bar .status-field {"):]
    assert "focus-field { max-width: 32vw; color: var(--text)" not in css
