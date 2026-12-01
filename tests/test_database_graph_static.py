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


def test_the_top_bar_and_its_search_are_above_the_floating_windows():
    css = (STATIC / "style.css").read_text(encoding="utf-8")
    assert ".top-bar { position: relative; z-index: 35000; }" in css
    assert 'document.querySelector(".top-bar")?.offsetHeight' in body("FloatingWindow")


def test_the_databases_take_the_state_of_their_project():
    # a project is built and opened whole: the server gives its state, none per database
    graph = body("graphOption")
    assert "const model = project.model;" in graph and "d.model" not in graph
