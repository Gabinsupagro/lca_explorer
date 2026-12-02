# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Settings › View options: the default columns of the tree and the columns of the lists (page source)."""

import re

from page_source import APP, body


def _settings_lists():
    block = APP.split("const SETTINGS_LISTS = [")[1].split("\n];")[0]
    lists = {}
    for key, columns in re.findall(r'\{ key: "(\w+)Columns", .*?columns: \[(.*?)\] \}', block, re.S):
        lists[f"{key}Columns"] = [(k, bool(hidden)) for k, hidden in
                                  re.findall(r'\{ key: "(\w+)", label: "[^"]*"(, hidden: true)? \}', columns)]
    return lists


def _declared(source):
    """(key, hidden at first) of the columns a list declares, the name left out."""
    found = []
    for entry in re.split(r'(?=\{ key: ")', source)[1:]:
        key = re.match(r'\{ key: "(\w+)"', entry).group(1)
        if key != "name":
            found.append((key, "hidden: true" in entry.split("value:")[0]))
    return found


def test_settings_lists_declare_the_columns_of_the_lists():
    window = body("ProcessWindow")
    exchanges = body("ProcessExchanges")
    coverage = APP.split('<${ListView} columnsKey="coverageColumns"')[1].split("]} />")[0]
    declared = {
        "exchangeColumns": _declared(exchanges.split("const columns = [")[1].split("\n  ];")[0]),
        "usedByColumns": _declared(window.split("const usersPanel = {")[1].split("const alternativesPanel")[0]),
        "alternativesColumns": _declared(window.split("const alternativesPanel = {")[1].split("\n  };")[0]),
        "coverageColumns": _declared(coverage.split("columns=${[")[1]),
    }
    assert _settings_lists() == declared


def test_view_options_choose_the_columns():
    view = body("ViewSettings")
    explore, columns = view.split('title="Columns"')
    assert 'title="Explore"' in explore and 'name="Display"' in explore and 'name="Columns"' not in explore
    assert 'name="Tree"' in columns and "SETTINGS_LISTS.map(" in columns and "set({ columns:" in view
    assert "chooseList(list.key, chooseColumns(" in view
    # a saved choice that does not read is the built-in one; the columns of the lists go back with Default settings
    assert "Array.isArray(view.columns)" in body("defaultView")
    assert "SETTINGS_LISTS.forEach((l) => chooseList(l.key, NO_CHOICE))" in body("SettingsDialog")
    # a list drawn follows a choice made in Settings
    assert "saveColumnChoice(columnsKey, next)" in body("ListView")
    assert "window.addEventListener(COLUMNS_EVENT, follow)" in body("ListView")


def test_view_strip_has_the_columns_of_the_list():
    strip = body("ViewStrip")
    assert 'display === "list" && html`<button' in strip and "Columns ▾" in strip
    assert "<${ColumnMenu}" in strip and "defaultColumns" in strip
    assert "explorer ? EXPLORER_COLUMNS : defaultView().columns" in APP
