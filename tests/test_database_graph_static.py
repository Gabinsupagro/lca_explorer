# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The database graph of a project, and what stays above the floating windows, in the page's script (no browser here)."""

from lca_viewer.server import STATIC

from page_source import APP, body  # noqa: E402,F401


def test_the_biosphere_is_at_the_bottom_with_its_own_shape():
    graph = body("graphOption")
    assert "const isBiosphere = (d) => !d.processes && d.flows > 0;" in APP
    assert "biosphere.has(n) ? 0 :" in graph and "(biosphere.size ? 1 : 0)" in graph
    assert 'symbol: bio ? "diamond" : "circle"' in graph


def test_the_arrows_are_drawn_apart_with_their_heads():
    graph = body("graphOption")
    assert 'edgeSymbol: ["none", "arrow"], edgeSymbolSize: 8,\n' in graph  # not swallowed by a comment
    assert "curveness: curve(e)" in graph and "Math.abs(rowOf[e.from] - rowOf[e.to]) <= 1" in graph
    # databases in one column or row: two unseen points keep the graph's proportions; no fixed margins that stretch it
    assert "data: [...nodes, ...anchors]" in graph and "right: 200" not in graph


def test_the_search_is_above_the_floating_windows():
    css = (STATIC / "style.css").read_text(encoding="utf-8")
    assert ".search-backdrop { position: fixed; inset: 0; z-index: 38000;" in css
    # a window's header stays on the page, under the title bar
    assert "const top = Math.max(TITLE_BAR, Math.min(rect.top, window.innerHeight - 40));" in body("FloatingWindow")


def test_the_databases_take_the_state_of_their_project():
    # a project is built and opened whole: the server gives its state, none per database
    graph = body("graphOption")
    assert "const model = project.model;" in graph and "d.model" not in graph


def test_the_table_of_the_impact_methods_chooses_what_the_graph_draws():
    graph = body("DatabaseGraph")
    assert "/api/brightway/method-links" in graph and "/api/brightway/links" in graph
    assert "methodNodes(found, open, shown)" in graph and "onFiltered=${filtered}" in graph
    assert "m.models.some(kept)" in APP and "useEffect(() => { onFiltered?.(shown); }" in body("FolderTree")


def test_uncharacterised_flows_are_listed_and_the_explanations_are_in_the_header():
    assert "/api/brightway/method-uncharacterised" in body("UncharacterisedList")
    graph = body("DatabaseGraph")
    # one tooltip for the explanations, no text above the graph, and Close before it
    assert "${GRAPH_INFO} ${LEGEND} ${METHODS_INFO}" in graph
    assert graph.index(">Close</button>") < graph.index('class="graph-scroll"')
    # the words are those of the glossary: unlinked flows have a factor but no process exchanges them
    assert "Unlinked flows: flows with a factor that no process exchanges" in APP
