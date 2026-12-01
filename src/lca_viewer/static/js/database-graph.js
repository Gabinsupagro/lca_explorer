// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The database graph of a project (which database uses which).
import { useEffect, useMemo, useState } from "preact/hooks";
import { html } from "./html.js";
import { serverRequest } from "./api.js";
import { cssVar } from "./colors.js";
import { Popover, Status } from "./overlays.js";
import { Chart } from "./controls.js";

export {
  DatabaseGraph, isBiosphere
};

// ---------------------------------------------------------------- database graph
const GRAPH_INFO = "An arrow goes from a database to one it uses. Biosphere databases (diamonds: elementary flows, no "
  + "process) are at the bottom, the others (circles) above them. Changing a database rebuilds it and every database that uses it, "
  + "directly or not: editing ecoinvent rebuilds all the databases built on it. Databases that use each other are built "
  + "together. Lock the background databases you do not mean to change.";

// Strongly connected components (Tarjan): databases that use each other, directly or not. ``uses``: name -> [names];
// returns name -> the name standing for its component
function loopsOf(names, uses) {
  let index = 0;
  const at = {}, low = {}, on = new Set(), stack = [], comp = {};
  const visit = (v) => {
    at[v] = low[v] = index++; stack.push(v); on.add(v);
    for (const w of uses[v] || []) {
      if (!(w in at)) { visit(w); low[v] = Math.min(low[v], low[w]); } else if (on.has(w)) low[v] = Math.min(low[v], at[w]);
    }
    if (low[v] === at[v]) { let w; do { w = stack.pop(); on.delete(w); comp[w] = v; } while (w !== v); }
  };
  names.forEach((n) => { if (!(n in at)) visit(n); });
  return comp;
}

// A biosphere database holds elementary flows and no process; every other one is of the technosphere (an empty one too)
const isBiosphere = (d) => !d.processes && d.flows > 0;

// The ECharts option of a project's database graph: the biosphere databases in the bottom row, above them the others, the
// databases used by others lower (the order they are built in). An arrow that passes a row bows aside, so that it
// does not run through the databases between its ends (A uses B and C, B uses C: three arrows seen apart). ``links``:
// [[database, database it uses, exchanges]] counted on the server, or null while they are counted
function graphOption(project, links) {
  const dbs = project.databases, names = dbs.map((d) => d.name), known = new Set(names);
  const counts = new Map((links || []).map(([o, i, n]) => [`${o}\n${i}`, n]));
  const edges = [];
  for (const d of dbs) for (const u of d.depends || []) if (known.has(u) && u !== d.name) edges.push({ from: d.name, to: u, listed: true });
  for (const [o, i] of links || []) {
    if (known.has(o) && known.has(i) && !edges.some((e) => e.from === o && e.to === i)) edges.push({ from: o, to: i, listed: false });
  }
  const uses = {};
  edges.forEach((e) => (uses[e.from] ||= []).push(e.to));
  const biosphere = new Set(dbs.filter(isBiosphere).map((d) => d.name));
  const comp = loopsOf(names, uses);
  const size = {};
  names.forEach((n) => { size[comp[n]] = (size[comp[n]] || 0) + 1; });
  // Level of a component: 0 when it uses nothing, else one more than the highest one it uses. The biosphere is not
  // counted: it has the bottom row to itself, and the levels of the others start above it
  const level = {};
  const levelOf = (c) => {
    if (c in level) return level[c];
    level[c] = 0;  // the components form a DAG: no cycle reaches back here
    let l = 0;
    for (const n of names) if (comp[n] === c) for (const u of uses[n] || []) {
      if (comp[u] !== c && !biosphere.has(u)) l = Math.max(l, levelOf(comp[u]) + 1);
    }
    return (level[c] = l);
  };
  const rowOf = Object.fromEntries(names.map((n) => [n, biosphere.has(n) ? 0 : levelOf(comp[n]) + (biosphere.size ? 1 : 0)]));
  const top = Math.max(0, ...Object.values(rowOf));
  const rows = {};
  names.forEach((n) => (rows[rowOf[n]] ||= []).push(n));
  const text = cssVar("--text"), muted = cssVar("--muted"), accent = cssVar("--accent"), warn = cssVar("--bar-negative");
  const usedBy = (n) => edges.filter((e) => e.to === n).map((e) => e.from);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const nodes = dbs.map((d) => {
    const row = rows[rowOf[d.name]], i = row.indexOf(d.name), bio = biosphere.has(d.name);
    // A project is built and opened whole (``project.model``): its databases with processes share its state
    const model = project.model;
    const state = !d.processes ? "" : !model ? "not built" : model.key ? "open" : model.outdated ? "outdated" : "built";
    const together = size[comp[d.name]] > 1;
    const amount = d.processes ? `${d.processes.toLocaleString()} processes` : `${(d.flows || 0).toLocaleString()} flows`;
    return {
      name: d.name, x: (i - (row.length - 1) / 2) * 260, y: (top - rowOf[d.name]) * 110,
      symbol: bio ? "diamond" : "circle",
      symbolSize: d.processes ? 16 + 6 * Math.log10(d.processes + 1) : bio ? 20 : 12,
      itemStyle: { color: bio ? cssVar("--kind-flow") : !d.processes ? cssVar("--border")
        : state === "open" ? accent : state === "outdated" ? warn : state === "built" ? cssVar("--bar") : muted,
        borderColor: together ? warn : "transparent", borderWidth: together ? 3 : 0 },
      label: { show: true, position: "right", color: d.processes ? text : muted, fontSize: 12,
        formatter: `${d.name}${d.locked ? " (locked)" : ""}\n{m|${amount}${state ? ` · ${state}` : ""}}`, rich: { m: { color: muted, fontSize: 11 } } },
      tip: [`<b>${esc(d.name)}</b>`, bio ? `biosphere: ${amount}` : `technosphere: ${amount}`,
        state && `project: ${state}${model?.outdated ? ` (${esc(model.outdated)})` : ""}`, d.locked && "locked",
        together && "uses databases that use it: built together with them",
        (uses[d.name] || []).length && `uses: ${uses[d.name].map(esc).join(", ")}`,
        usedBy(d.name).length && `used by (rebuilt when it changes): ${usedBy(d.name).map(esc).join(", ")}`].filter(Boolean).join("<br>"),
    };
  });
  // An arrow past a row bows to the side it comes from (to the left when it is straight down: the labels are on the right)
  const x = Object.fromEntries(nodes.map((n) => [n.name, n.x]));
  const curve = (e) => (Math.abs(rowOf[e.from] - rowOf[e.to]) <= 1 ? 0.08 : x[e.from] > x[e.to] ? 0.35 : -0.35);
  // The graph keeps its proportions (no fixed margins: ECharts would scale its width and height apart) and has a width
  // and a height even when the databases are all in one column or one row, thanks to two unseen points; the one on the
  // right leaves room for the labels
  const half = Math.max(260, ...Object.values(rows).map((row) => (row.length - 1) * 130));
  const anchors = [[-half, top ? 0 : -55], [half + 220, top ? top * 110 : 55]].map(([x, y], i) => ({
    name: `unseen ${i}`, anchor: true, x, y, symbolSize: 0, label: { show: false }, tooltip: { show: false } }));
  return {
    textStyle: { color: text, fontFamily: cssVar("--font") },
    tooltip: { trigger: "item", confine: true, formatter: (p) => p.dataType === "edge"
      ? `${esc(p.data.source)} uses ${esc(p.data.target)}${p.data.n != null ? `: ${p.data.n.toLocaleString()} exchanges` : ""}`
        + (p.data.listed ? "" : "<br>found in the exchanges, not listed in the project's metadata (depends)")
      : p.data.tip },
    series: [{
      type: "graph", layout: "none", roam: true, data: [...nodes, ...anchors],
      edgeSymbol: ["none", "arrow"], edgeSymbolSize: 8,
      emphasis: { focus: "adjacency" },
      links: edges.map((e) => {
        const n = counts.get(`${e.from}\n${e.to}`);
        return { source: e.from, target: e.to, listed: e.listed, n,
          lineStyle: { color: muted, width: 1.2, type: e.listed ? "solid" : "dashed", curveness: curve(e) },
          label: { show: n != null, formatter: n != null ? n.toLocaleString() : "", color: muted, fontSize: 10 } };
      }),
    }],
  };
}

// The databases of a project and those each one uses (its ``depends``), opened from the project's options. The exchanges
// between them are counted on the server (seconds the first time), which also finds links ``depends`` does not list.
function DatabaseGraph({ folder, project, onClose }) {
  const [links, setLinks] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    serverRequest(`/api/brightway/links?folder=${encodeURIComponent(folder)}&project=${encodeURIComponent(project.name)}`)
      .then((r) => setLinks(r.links)).catch((e) => setError(e.message));
  }, [folder, project.name]);
  const option = useMemo(() => graphOption(project, links), [project, links]);
  const levels = new Set(option.series[0].data.filter((n) => !n.anchor).map((n) => n.y)).size;
  const missing = links && option.series[0].links.some((l) => !l.listed);
  return html`
    <div class="project-form graph-form">
      <h4>Databases of ${project.name} <${Popover} label="About the databases graph" text=${GRAPH_INFO} /></h4>
      <p class="muted small">${!links && !error ? html`<span class="spinner" aria-hidden="true"></span> Counting the exchanges between databases (once; seconds for ecoinvent)… `
        : error ? html`<${Status} kind="failed">Exchanges not counted: ${error}<//> `
        : missing ? "Dashed: links found in the exchanges that the project's metadata does not list. " : "Numbers on the arrows: exchanges. "}
        Diamonds: biosphere databases. Circles: technosphere databases, coloured as the project is: open (accent), built,
        outdated (red) or not built (grey); a red ring: built together. Scroll to zoom, drag to move.</p>
      <${Chart} option=${option} height=${Math.max(220, levels * 110 + 60)} />
      <div><button type="button" onClick=${onClose}>Close</button></div>
    </div>`;
}
