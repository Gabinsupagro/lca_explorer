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
  DatabaseGraph
};

// ---------------------------------------------------------------- database graph
const GRAPH_INFO = "An arrow goes from a database to one it uses. Changing a database rebuilds it and every database that uses it, "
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

// The ECharts option of a project's database graph: the databases used by others at the bottom (the order they are built
// in). ``links``: [[database, database it uses, exchanges]] counted on the server, or null while they are counted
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
  const comp = loopsOf(names, uses);
  const size = {};
  names.forEach((n) => { size[comp[n]] = (size[comp[n]] || 0) + 1; });
  // Level of a component: 0 when it uses nothing, else one more than the highest one it uses
  const level = {};
  const levelOf = (c) => {
    if (c in level) return level[c];
    level[c] = 0;  // the components form a DAG: no cycle reaches back here
    let l = 0;
    for (const n of names) if (comp[n] === c) for (const u of uses[n] || []) if (comp[u] !== c) l = Math.max(l, levelOf(comp[u]) + 1);
    return (level[c] = l);
  };
  names.forEach((n) => levelOf(comp[n]));
  const top = Math.max(0, ...Object.values(level));
  const rows = {};
  names.forEach((n) => (rows[level[comp[n]]] ||= []).push(n));
  const text = cssVar("--text"), muted = cssVar("--muted"), accent = cssVar("--accent"), warn = cssVar("--bar-negative");
  const usedBy = (n) => edges.filter((e) => e.to === n).map((e) => e.from);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const nodes = dbs.map((d) => {
    const row = rows[level[comp[d.name]]], i = row.indexOf(d.name);
    const state = d.model ? (d.model.key ? "open" : d.model.outdated ? "outdated" : "built") : d.processes ? "not built" : "";
    const together = size[comp[d.name]] > 1;
    const amount = d.processes ? `${d.processes.toLocaleString()} processes` : `${(d.flows || 0).toLocaleString()} flows`;
    return {
      name: d.name, x: (i - (row.length - 1) / 2) * 260, y: (top - level[comp[d.name]]) * 110,
      symbolSize: d.processes ? 16 + 6 * Math.log10(d.processes + 1) : 12,
      itemStyle: { color: !d.processes ? cssVar("--border") : state === "open" ? accent : state === "outdated" ? warn : state === "built" ? cssVar("--bar") : muted,
        borderColor: together ? warn : "transparent", borderWidth: together ? 3 : 0 },
      label: { show: true, position: "right", color: d.processes ? text : muted, fontSize: 12,
        formatter: `${d.name}${d.locked ? " (locked)" : ""}\n{m|${amount}${state ? ` · ${state}` : ""}}`, rich: { m: { color: muted, fontSize: 11 } } },
      tip: [`<b>${esc(d.name)}</b>`, d.processes ? amount : `biosphere: ${amount}`,
        state && `model: ${state}${d.model?.outdated ? ` (${esc(d.model.outdated)})` : ""}`, d.locked && "locked",
        together && "uses databases that use it: built together with them",
        (uses[d.name] || []).length && `uses: ${uses[d.name].map(esc).join(", ")}`,
        usedBy(d.name).length && `used by (rebuilt when it changes): ${usedBy(d.name).map(esc).join(", ")}`].filter(Boolean).join("<br>"),
    };
  });
  return {
    textStyle: { color: text, fontFamily: cssVar("--font") },
    tooltip: { trigger: "item", confine: true, formatter: (p) => p.dataType === "edge"
      ? `${esc(p.data.source)} uses ${esc(p.data.target)}${p.data.n != null ? `: ${p.data.n.toLocaleString()} exchanges` : ""}`
        + (p.data.listed ? "" : "<br>found in the exchanges, not listed in the project's metadata (depends)")
      : p.data.tip },
    series: [{
      type: "graph", layout: "none", roam: true, left: 40, right: 200, top: 30, bottom: 40, data: nodes,  // room for the labels edgeSymbol: ["none", "arrow"], edgeSymbolSize: 8,
      emphasis: { focus: "adjacency" },
      links: edges.map((e) => {
        const n = counts.get(`${e.from}\n${e.to}`);
        return { source: e.from, target: e.to, listed: e.listed, n,
          lineStyle: { color: muted, width: 1.2, type: e.listed ? "solid" : "dashed", curveness: 0.08 },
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
  const levels = new Set(option.series[0].data.map((n) => n.y)).size;
  const missing = links && option.series[0].links.some((l) => !l.listed);
  return html`
    <div class="project-form graph-form">
      <h4>Databases of ${project.name} <${Popover} label="About the databases graph" text=${GRAPH_INFO} /></h4>
      <p class="muted small">${!links && !error ? html`<span class="spinner" aria-hidden="true"></span> Counting the exchanges between databases (once; seconds for ecoinvent)… `
        : error ? html`<${Status} kind="failed">Exchanges not counted: ${error}<//> `
        : missing ? "Dashed: links found in the exchanges that the project's metadata does not list. " : "Numbers on the arrows: exchanges. "}
        Colours: open (accent), built, outdated (red), not built (grey); a red ring: built together. Scroll to zoom, drag to move.</p>
      <${Chart} option=${option} height=${Math.max(220, levels * 110 + 60)} />
      <div><button type="button" onClick=${onClose}>Close</button></div>
    </div>`;
}
