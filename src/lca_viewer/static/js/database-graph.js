// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The database graph of a project (which database uses which, and its impact methods on their elementary flows).
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { serverRequest } from "./api.js";
import { cssVar } from "./colors.js";
import { Popover, Status } from "./overlays.js";
import { Chart } from "./controls.js";
import { count, plural, truncate } from "./format.js";
import { loadPreference, savePreference } from "./prefs.js";
import { methodPath } from "./names.js";
import { FolderTree } from "./folder-tree.js";

export {
  DatabaseGraph, isBiosphere
};

// ---------------------------------------------------------------- database graph
const GRAPH_INFO = "An arrow goes from a database to one it uses. Biosphere databases (diamonds: elementary flows, no "
  + "process) are at the bottom, the others (circles) above them. Changing a database rebuilds it and every database that uses it, "
  + "directly or not: editing ecoinvent rebuilds all the databases built on it. Databases that use each other are built "
  + "together. Lock the background databases you do not mean to change.";

const METHODS_INFO = "An impact method is connected to the biosphere databases that hold the flows its impact models have "
  + "factors for. Linked flows: flows with a factor that processes of the project (its technosphere databases) exchange; "
  + "only they change a result. Unlinked flows: flows with a factor that no process exchanges, so the factor is dropped: "
  + "either the flow is in a database of the project and nothing exchanges it, or it is not in the project at all. Found "
  + "in the project: the factors' flows that a database of the project holds, exchanged or not. Each flow is counted "
  + "once: an impact method counts those of all its impact models. Factors of 0 are not counted. Impact methods of the "
  + "methods library are not here: only the project's.";

// The two layouts of the impact methods, to try both
const LAYOUTS = [["A", "Proposal A: in the graph", "Each impact method is a node under the biosphere databases; click one for its impact models"],
  ["B", "Proposal B: graph and table", "One node for the impact methods in the graph, and under it a table of their linked and unlinked flows"]];

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const numbers = (c) => `${count(c.linked)} linked · ${count(c.unlinked)} unlinked`;
// An impact model's name under its impact method
const modelLabel = (name) => methodPath({ name }).rest.slice(1).join(" | ") || methodPath({ name }).family;

// The counts of an impact method or an impact model, for a tooltip: totals, then by database of the flows
function countsTip(c, biospheres) {
  const exchanged = Object.fromEntries(biospheres.map((b) => [b.database, b.exchanged]));
  return [`linked flows (a factor, exchanged by processes): <b>${count(c.linked)}</b>`,
    `unlinked flows (a factor, no process exchanges them): <b>${count(c.unlinked)}</b>`,
    `of those, ${count(c.unlinked - c.missing)} in the project and ${count(c.missing)} not in it`,
    `found in the project: ${plural(c.linked + c.unlinked - c.missing, "flow")}`,
    ...Object.entries(c.links).map(([d, n]) => `${esc(d)}: ${numbers(n)}${exchanged[d] ? ` (of the ${count(exchanged[d])} flows processes exchange)` : ""}`),
  ].join("<br>");
}

// Where the databases that hold flows of the impact methods' factors are (0 when none is in the graph)
function heldAt(found, frame) {
  const xs = Object.keys(found.all.links).filter((d) => d in frame.x).map((d) => frame.x[d]);
  return xs.length ? xs : [0];
}

// An arrow from the impact methods' node ``from`` to a database that holds flows of its factors
const methodLink = (from, database, extra) => ({ source: from, target: database,
  lineStyle: { color: cssVar("--kind-model"), width: 1, opacity: 0.55, ...extra.lineStyle },
  label: extra.label, emphasis: { label: { show: true }, lineStyle: { width: 2, opacity: 1 } }, tip: extra.tip });

// Proposal A: each impact method a node of its own in a column under the biosphere databases, its impact models under it
// once unfolded (``open``: names of impact methods)
const methodsInGraph = (found, open) => (frame) => {
  const muted = cssVar("--muted"), text = cssVar("--text"), colour = cssVar("--kind-model");
  const column = Math.max(...heldAt(found, frame)) + 70;  // right of them all: no arrow crosses a label
  const nodes = [], links = [];
  let y = frame.bottom + 70;
  const label = (formatter) => ({ show: true, position: "right", color: text, fontSize: 12, formatter,
    rich: { m: { color: muted, fontSize: 11 } } });
  for (const method of found.methods) {
    y += 42;
    const id = `method ${method.name}`, unfolded = open.has(method.name);
    nodes.push({ name: id, method: method.name, x: column, y, symbol: "roundRect", symbolSize: 13, itemStyle: { color: colour },
      label: label(`${unfolded ? "▾" : "▸"} ${method.name}
{m|${numbers(method)}}`),
      tip: `<b>${esc(method.name)}</b><br>impact method, ${plural(method.models.length, "impact model")} (click: ${unfolded ? "fold" : "unfold"})<br>${countsTip(method, found.biospheres)}` });
    for (const [database, n] of Object.entries(method.links)) {
      if (!(database in frame.x)) continue;
      // bowed to the left (the labels are on the right), by about as much however far down the method is
      const length = Math.hypot(column - frame.x[database], y - frame.bottom);
      links.push(methodLink(id, database, { lineStyle: { curveness: Math.min(0.25, 110 / length) },
        label: { show: false, formatter: numbers(n), color: text, fontSize: 11, backgroundColor: cssVar("--panel") },
        tip: `${esc(method.name)} → ${esc(database)}<br>${numbers(n)} flows` }));
    }
    if (!unfolded) continue;
    for (const model of method.models) {
      y += 38;
      const child = `model ${JSON.stringify(model.name)}`;
      nodes.push({ name: child, x: column + 34, y, symbol: "circle", symbolSize: 6, itemStyle: { color: colour },
        label: { ...label(`${truncate(modelLabel(model.name), 52)}
{m|${model.error ? "factors not read" : numbers(model)}}`), fontSize: 11 },
        tip: `<b>${esc(model.name.join(" | "))}</b><br>impact model${model.unit ? ` [${esc(model.unit)}]` : ""}<br>`
          + (model.error ? esc(model.error) : countsTip(model, found.biospheres)) });
      links.push({ source: id, target: child, symbol: ["none", "none"], lineStyle: { color: colour, width: 0.8, opacity: 0.35 } });
    }
  }
  return { nodes, links, right: column + 420, bottom: y };
};

// Proposal B: the impact methods all together as one node under the biosphere databases, the numbers on its arrows
const methodsAsOne = (found) => (frame) => {
  const muted = cssVar("--muted"), text = cssVar("--text");
  const at = heldAt(found, frame);
  const id = "impact methods", y = frame.bottom + 130, x = at.reduce((a, b) => a + b, 0) / at.length;
  const models = found.methods.reduce((a, m) => a + m.models.length, 0);
  const what = `${plural(found.methods.length, "impact method")} · ${plural(models, "impact model")}`;
  const nodes = [{ name: id, x, y, symbol: "roundRect", symbolSize: 26, itemStyle: { color: cssVar("--kind-model") },
    label: { show: true, position: "right", color: text, fontSize: 12, formatter: `Impact methods
{m|${what}}`, rich: { m: { color: muted, fontSize: 11 } } },
    tip: `<b>Impact methods</b><br>${what}, each flow counted once<br>${countsTip(found.all, found.biospheres)}` }];
  const links = Object.entries(found.all.links).filter(([d]) => d in frame.x).map(([database, n]) => methodLink(id, database, {
    lineStyle: { curveness: 0.08, width: 1.6 }, label: { show: true, formatter: numbers(n), color: text, fontSize: 11 },
    tip: `Impact methods → ${esc(database)}<br>${numbers(n)} flows` }));
  return { nodes, links, right: x + 260, bottom: y };
};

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
// [[database, database it uses, exchanges]] counted on the server, or null while they are counted. ``methods``: what the
// impact methods add (``methodsInGraph``, ``methodsAsOne``), given where the databases are
function graphOption(project, links, methods) {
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
  const extra = methods?.({ x, bottom: top * 110 }) || { nodes: [], links: [], right: 0, bottom: null };
  nodes.push(...extra.nodes);
  const anchors = [[-half, top || extra.nodes.length ? 0 : -55],
    [Math.max(half + 220, extra.right), extra.bottom ?? (top ? top * 110 : 55)]].map(([x, y], i) => ({
    name: `unseen ${i}`, anchor: true, x, y, symbolSize: 0, label: { show: false }, tooltip: { show: false } }));
  return {
    textStyle: { color: text, fontFamily: cssVar("--font") },
    tooltip: { trigger: "item", confine: true, formatter: (p) => p.dataType === "edge"
      ? p.data.tip ?? (p.data.listed === undefined ? "" : `${esc(p.data.source)} uses ${esc(p.data.target)}${p.data.n != null ? `: ${p.data.n.toLocaleString()} exchanges` : ""}`
        + (p.data.listed ? "" : "<br>found in the exchanges, not listed in the project's metadata (depends)"))
      : p.data.tip },
    series: [{
      type: "graph", layout: "none", roam: true, data: [...nodes, ...anchors],
      edgeSymbol: ["none", "arrow"], edgeSymbolSize: 8,
      emphasis: { focus: "adjacency" },
      links: [...extra.links, ...edges.map((e) => {
        const n = counts.get(`${e.from}\n${e.to}`);
        return { source: e.from, target: e.to, listed: e.listed, n,
          lineStyle: { color: muted, width: 1.2, type: e.listed ? "solid" : "dashed", curveness: curve(e) },
          label: { show: n != null, formatter: n != null ? n.toLocaleString() : "", color: muted, fontSize: 10 } };
      })],
    }],
  };
}

// With impact methods the graph can be much taller than wide: it is given its box in pixels (one unit a pixel, less if
// the dialog is narrower than the graph), else ECharts shrinks it into the chart's height and leaves the rest blank.
// ``width``: of the chart. Returns the chart's height
function fitGraph(series, width) {
  const anchors = series.data.filter((n) => n.anchor);
  const across = anchors[1].x - anchors[0].x, down = anchors[1].y - anchors[0].y;
  const k = Math.min(1, (width - 40) / across);
  Object.assign(series, { left: Math.max(20, (width - k * across) / 2), top: 40, width: k * across, height: k * down });
  return Math.round(k * down) + 80;
}

// Proposal B's table: the impact methods, unfolding to their impact models, with their linked and unlinked flows
function MethodsTable({ found }) {
  const items = useMemo(() => found.methods.flatMap((method) => method.models.map((model) => ({ ...model, method,
    label: modelLabel(model.name) }))), [found]);
  const several = Object.keys(found.all.links).length > 1;
  const share = (c) => {
    const total = c.linked + c.unlinked;
    return html`<span class="flow-split" title=${`${numbers(c)} flows`}><i style=${{ width: `${total ? (100 * c.linked) / total : 0}%` }}></i></span>`;
  };
  // A column of a number, or of a drawing of the counts, of a model or of its impact method (the folder's row)
  const column = (key, label, title, show, kind = "num") => ({ key, label, title, kind, width: kind === "num" ? 76 : 90,
    cell: (m) => (m.error ? html`<span class="muted" title=${m.error}>–</span>` : show(m)),
    folder: (node) => show(node.items[0].method) });
  const columns = [
    column("found", "Found", "The factors' flows that a database of the project holds, exchanged or not",
      (c) => count(c.linked + c.unlinked - c.missing)),
    column("linked", "Linked", "Flows with a factor that processes of the project exchange", (c) => count(c.linked)),
    column("unlinked", "Unlinked", "Flows with a factor that no process exchanges, in the project or not", (c) => count(c.unlinked)),
    ...(found.all.missing ? [column("missing", "Not in project", "Of the unlinked flows, those no database of the project holds",
      (c) => count(c.missing))] : []),
    // with several databases of flows, a column each takes the place of the share: the names stay readable
    ...(several ? [] : [column("share", "Linked share", "The share of the flows with a factor that processes exchange", share, "bar")]),
    ...(several ? Object.keys(found.all.links).map((database) => ({ ...column(`db:${database}`, database,
      `Linked + unlinked flows of ${database}`, (c) => (c.links[database]
        ? `${count(c.links[database].linked)} + ${count(c.links[database].unlinked)}` : "")), width: 92 })) : []),
  ];
  return html`<${FolderTree} items=${items} pathOf=${(m) => [m.method.name, m.label]} itemKey=${(m) => JSON.stringify(m.name)}
    openKey="databaseGraphMethods" columns=${columns} match=${(m) => m.name.join(" ")} tip=${(m) => m.name.join(" | ")}
    empty="The project has no impact method." className="graph-methods" />`;
}

// The databases of a project and those each one uses (its ``depends``), opened from the project's options. The exchanges
// between them are counted on the server (seconds the first time), which also finds links ``depends`` does not list;
// then, apart, the flows of its impact methods, shown in one of two layouts (``LAYOUTS``).
function DatabaseGraph({ folder, project, onClose }) {
  const [links, setLinks] = useState(null);
  const [error, setError] = useState(null);
  const [found, setFound] = useState(null);
  const [methodsError, setMethodsError] = useState(null);
  const [layout, setLayoutState] = useState(() => (loadPreference("databaseGraphLayout", "A") === "B" ? "B" : "A"));
  const setLayout = (v) => { setLayoutState(v); savePreference("databaseGraphLayout", v); };
  const [open, setOpen] = useState(() => new Set());  // proposal A: the impact methods unfolded
  const box = useRef(null);
  const chart = useRef(null);
  const [width, setWidth] = useState(0);  // of the chart: the form's, inside its padding
  useEffect(() => {
    const observer = new ResizeObserver(() => setWidth(box.current.clientWidth - 26));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const query = `folder=${encodeURIComponent(folder)}&project=${encodeURIComponent(project.name)}`;
  useEffect(() => {
    setLinks(null); setError(null); setFound(null); setMethodsError(null); setOpen(new Set());
    serverRequest(`/api/brightway/links?${query}`).then((r) => setLinks(r.links)).catch((e) => setError(e.message));
    serverRequest(`/api/brightway/method-links?${query}`).then(setFound).catch((e) => setMethodsError(e.message));
  }, [folder, project.name]);
  const any = found?.methods.length > 0;
  const option = useMemo(() => graphOption(project, links,
    any ? (layout === "A" ? methodsInGraph(found, open) : methodsAsOne(found)) : null), [project, links, found, layout, open]);
  const levels = new Set(option.series[0].data.filter((n) => !n.anchor).map((n) => n.y)).size;
  const height = any && width ? fitGraph(option.series[0], width) : Math.max(220, levels * 110 + 60);
  // A tall graph does not take the wheel: it scrolls the dialog
  option.series[0].roam = layout === "A" && any ? "move" : true;
  const missing = links && option.series[0].links.some((l) => l.listed === false);
  const unfold = (e) => {
    const name = e.dataType === "node" && e.data.method;
    if (!name) return;
    chart.current?.dispatchAction({ type: "hideTip" });  // else ECharts shows it again in the redrawn chart, and fails
    setOpen((o) => { const next = new Set(o); if (!next.delete(name)) next.add(name); return next; });
  };
  return html`
    <div class="project-form graph-form" ref=${box}>
      <h4>Databases of ${project.name} <${Popover} label="About the databases graph" text=${GRAPH_INFO} />
        <${Popover} label="About the impact methods in the graph" text=${METHODS_INFO} /></h4>
      <div class="graph-layouts"><span class="segmented" role="group" aria-label="Layout of the impact methods">
        ${LAYOUTS.map(([k, text, title]) => html`<button type="button" key=${k} class=${layout === k ? "primary" : ""}
          aria-pressed=${layout === k} title=${title} onClick=${() => setLayout(k)}>${text}</button>`)}</span></div>
      <p class="muted small">${!links && !error ? html`<span class="spinner" aria-hidden="true"></span> Counting the exchanges between databases (once; seconds for ecoinvent)… `
        : error ? html`<${Status} kind="failed">Exchanges not counted: ${error}<//> `
        : missing ? "Dashed: links found in the exchanges that the project's metadata does not list. " : "Numbers on the arrows between databases: exchanges. "}
        Diamonds: biosphere databases. Circles: technosphere databases, coloured as the project is: open (accent), built,
        outdated (red) or not built (grey); a red ring: built together. ${layout === "A" && any ? "Drag to move." : "Scroll to zoom, drag to move."}</p>
      <p class="muted small">${methodsError ? html`<${Status} kind="failed">Impact methods not counted: ${methodsError}<//>`
        : !found ? html`<span class="spinner" aria-hidden="true"></span> Reading the factors of the impact methods…`
        : !any ? "The project has no impact method."
        : html`Squares: ${layout === "A" ? "impact methods (click one for its impact models; hover for the counts)" : "the impact methods, all together (the table below has each)"}.${" "}
          <b>Linked</b> flows: a factor, and processes of the project exchange them. <b>Unlinked</b> flows: a factor, but no
          process exchanges them.${found.unread ? ` ${plural(found.unread, "impact model")}: factors not read.` : ""}`}</p>
      <${Chart} option=${option} height=${height} onClick=${unfold} exportRef=${chart} />
      ${layout === "B" && any && html`<${MethodsTable} found=${found} />`}
      <div><button type="button" onClick=${onClose}>Close</button></div>
    </div>`;
}
