# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The Impacts panel's sections and names, in the page's script (no browser here)."""

from page_source import APP, body  # noqa: E402


def test_each_impacts_panel_shows_its_table_first_then_its_chart_in_sections():
    contributions = body("ContributionList")
    assert contributions.index("impacts.${exportName}.table") < contributions.index("impacts.${exportName}.chart")
    assert "${detail}" in contributions and "detail=${details}" in body("FlowContribution")
    assert "<${ListView}" in contributions.split("impacts.${exportName}.table")[1]
    rule = body("GlobalPanel")
    assert rule.index('id="impacts.global.table"') < rule.index('id="impacts.global.chart"')
    assert rule.index("contributorsBlock}") < rule.index('id="impacts.global.chart"')  # the processes of a group: in the table
    multi = body("MultiIndicator")
    assert multi.index('id="impacts.multi.table"') < multi.index('id="impacts.multi.chart"')
    assert 'id="impacts.missing.table"' in body("UncharacterisedPanel")
    assert "impacts.multi.totals" in body("ProcessWindow") and 'title="Totals"' in body("ProcessWindow")


def test_the_png_of_a_chart_is_drawn_off_the_page_when_its_section_is_folded():
    assert "offscreenImage({ option, height }, opts)" in APP
    assert "function chartImage(chartRef, option, height)" in APP
    for name in ["ContributionList", "MultiIndicator", "GlobalPanel"]:
        assert "chartImage(chartRef, option, height)" in body(name), name
        assert "chart=${chartRef}" not in body(name), name


def test_elementary_flows_of_the_impacts_lists_are_named_by_the_name_display():
    assert "const flowNaming = (it) => flowTitleNames({ name: it.name, place: it.compartment });" in APP
    coverage = body("CoverageList")
    assert "value: flowText, cell: flowCell" in coverage and "match=${(it) => `${it.name} ${it.compartment} ${flowText(it)}`}" in coverage
    assert "flowCell(f)" in body("ProcessContributions")
    flows = body("FlowContribution")
    assert "const label = (it) => {" in flows and "flowNaming(it)" in flows and "flowNaming(flow)" in flows
    assert "const nameCell = (it) => (withName ? flowCell(it) : " in flows and "name=${nameCell}" in flows
    # the raw names stay in the tooltips, the rule of a group and the CSV files
    assert "tip: (it) => `${it.name} · ${it.compartment}`" in coverage
    assert 'predicate: { field: "name", op: "eq", value: flow.name }' in flows


def test_the_names_of_the_charts_follow_the_recipe_of_the_name_display():
    # the memos that hold names are rebuilt when the recipe changes, not only the method format
    assert "nameStamp = JSON.stringify([nameFormat, nameDisplay]);" in APP
    assert "<${NameDisplay} kind=" in APP  # set in the panels of the left sidebar
