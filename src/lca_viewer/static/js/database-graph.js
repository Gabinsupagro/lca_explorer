// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The database graph of a project (which database uses which, and its impact methods on their elementary flows).
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { serverRequest } from "./api.js";
import { cssVar } from "./colors.js";
import { Popover, Status } from "./overlays.js";
import { ListView } from "./list.js";
import { Chart } from "./controls.js";
import { count, plural, truncate } from "./format.js";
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

const LEGEND = "Diamonds: biosphere databases. Circles: technosphere databases, coloured as the project is: open (accent), "
  + "built, outdated (red) or not built (grey); a red ring: built together. Numbers on the arrows between databases: "
  + "exchanges; dashed: links found in the exchanges that the project's metadata does not list. Squares: impact methods "
  + "(click one for its impact models). Drag to move.";

const METHODS_INFO = "An impact method is connected to the biosphere databases that hold the flows its impact models have "
  + "factors for. Linked flows: flows with a factor that processes of the project (its technosphere databases) exchange; "
  + "only they change a result. Unlinked flows: flows with a factor that no process exchanges, so the factor is dropped: "
  + "either the flow is in a database of the project and nothing exchanges it, or it is not in the project at all. "
  + "Uncharacterised flows: flows of those databases that processes exchange and no impact model of the method has a "
  + "factor for; click their number in the table to list them. Found: the factors' flows that a database of the project "
  + "holds. Each flow is counted once: an impact method counts those of all its impact models, also when the filter of "
  + "the table shows only some. The graph shows the impact methods the filter keeps. Factors of 0 are not counted. "
  + "Impact methods of the methods library are not here: only the project's.";

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const numbers = (c) => `${count(c.linked)} linked · ${count(c.unlinked)} unlinked`;
const allNumbers = (c) => `${numbers(c)} · ${count(c.uncharacterised)} uncharacterised`;
const modelKey = (name) => JSON.stringify(name);
// An impact model's name under its impact method
const modelLabel = (name) => methodPath({ name }).rest.slice(1).join(" | ") || methodPath({ name }).family;

// The counts of an impact method or an impact model, for a tooltip: totals, then by database of the flows
function countsTip(c, biospheres) {
  const exchanged = Object.fromEntries(biospheres.map((b) => [b.database, b.exchanged]));
  return [`linked flows (a factor, exchanged by processes): <b>${count(c.linked)}</b>`,
    `unlinked flows (a factor, no process exchanges them): <b>${count(c.unlinked)}</b>`,
    `of those, ${count(c.unlinked - c.missing)} in the project and ${count(c.missing)} not in it`,
    `found in the project: ${plural(c.linked + c.unlinked - c.missing, "flow")}`,
    `uncharacterised flows (exchanged, no factor): <b>${count(c.uncharacterised)}</b>`,
    ...Object.entries(c.links).map(([d, n]) => `${esc(d)}: ${numbers(n)}${exchanged[d] ? ` (of the ${count(exchanged[d])} flows processes exchange)` : ""}`),
  ].join("<br>");
}

// Where the databases that hold flows of the impact methods' factors are (0 when none is in the graph)
function heldAt(found, frame) {
  const xs = Object.keys(found.all.links).filter((d) => d in frame.x).map((d) => frame.x[d]);
  return xs.length ? xs : [0];
}

// Each impact method a node of its own in a column under the biosphere databases, its impact models under it once
// unfolded (``open``: names of impact methods). ``shown``: the impact models the table's filter keeps (their keys; null:
// all), the others and the impact methods left without one are not drawn
const methodNodes = (found, open, shown) => (frame) => {
  const muted = cssVar("--muted"), text = cssVar("--text"), colour = cssVar("--kind-model");
  const column = Math.max(...heldAt(found, frame)) + 70;  // right of them all: no arrow crosses a label
  const nodes = [], links = [];
  let y = frame.bottom + 70;
  const label = (formatter) => ({ show: true, position: "right", color: text, fontSize: 12, formatter,
    rich: { m: { color: muted, fontSize: 11 } } });
  const kept = (m) => !shown || shown.has(modelKey(m.name));
  for (const method of found.methods.filter((m) => m.models.some(kept))) {
    y += 42;
    const id = `method ${method.name}`, unfolded = open.has(method.name);
    nodes.push({ name: id, method: method.name, x: column, y, symbol: "roundRect", symbolSize: 13, itemStyle: { color: colour },
      label: label(`${unfolded ? "▾" : "▸"} ${method.name}\n{m|${allNumbers(method)}}`),
      tip: `<b>${esc(method.name)}</b><br>impact method, ${plural(method.models.length, "impact model")} (click: ${unfolded ? "fold" : "unfold"})<br>${countsTip(method, found.biospheres)}` });
    for (const [database, n] of Object.entries(method.links)) {
      if (!(database in frame.x)) continue;
      // bowed to the left (the labels are on the right), by about as much however far down the method is
      const length = Math.hypot(column - frame.x[database], y - frame.bottom);
      links.push({ source: id, target: database,
        lineStyle: { color: colour, width: 1, opacity: 0.55, curveness: Math.min(0.25, 110 / length) },
        label: { show: false, formatter: numbers(n), color: text, fontSize: 11, backgroundColor: cssVar("--panel") },
        emphasis: { label: { show: true }, lineStyle: { width: 2, opacity: 1 } },
        tip: `${esc(method.name)} → ${esc(database)}<br>${numbers(n)} flows` });
    }
    if (!unfolded) continue;
    for (const model of method.models.filter(kept)) {
      y += 38;
      const child = `model ${modelKey(model.name)}`;
      nodes.push({ name: child, x: column + 34, y, symbol: "circle", symbolSize: 6, itemStyle: { color: colour },
        label: { ...label(`${truncate(modelLabel(model.name), 52)}\n{m|${model.error ? "factors not read" : allNumbers(model)}}`), fontSize: 11 },
        tip: `<b>${esc(model.name.join(" | "))}</b><br>impact model${model.unit ? ` [${esc(model.unit)}]` : ""}<br>`
          + (model.error ? esc(model.error) : countsTip(model, found.biospheres)) });
      links.push({ source: id, target: child, symbol: ["none", "none"], lineStyle: { color: colour, width: 0.8, opacity: 0.35 } });
    }
  }
  return { nodes, links, right: column + 420, bottom: y };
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
// impact methods add (``methodNodes``), given where the databases are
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

// The table under the graph: the impact methods, unfolding to their impact models, with their flows. ``onFiltered``:
// told the impact models its filter keeps; ``onFlows``: asked to list the uncharacterised flows of one
function MethodsTable({ found, onFiltered, onFlows }) {
  const items = useMemo(() => found.methods.flatMap((method) => method.models.map((model) => ({ ...model, method,
    label: modelLabel(model.name) }))), [found]);
  const several = Object.keys(found.all.links).length > 1;
  const share = (c) => {
    const total = c.linked + c.unlinked;
    return html`<span class="flow-split" title=${`${numbers(c)} flows`}><i style=${{ width: `${total ? (100 * c.linked) / total : 0}%` }}></i></span>`;
  };
  // A column of a number, or of a drawing of the counts, of a model or of its impact method (the folder's row)
  const column = (key, label, title, show, kind = "num") => ({ key, label, title, kind, width: kind === "num" ? 76 : 90,
    cell: (m) => (m.error ? html`<span class="muted" title=${m.error}>–</span>` : show(m, { model: m.name })),
    folder: (node) => show(node.items[0].method, { method: node.items[0].method.name }) });
  const listed = (c, of) => html`<button type="button" class="link" title="List these flows"
    onClick=${(e) => { e.stopPropagation(); onFlows(of); }} onDblClick=${(e) => e.stopPropagation()}>${count(c.uncharacterised)}</button>`;
  const columns = [
    column("found", "Found", "The factors' flows that a database of the project holds, exchanged or not",
      (c) => count(c.linked + c.unlinked - c.missing)),
    column("linked", "Linked", "Flows with a factor that processes of the project exchange", (c) => count(c.linked)),
    column("unlinked", "Unlinked", "Flows with a factor that no process exchanges, in the project or not", (c) => count(c.unlinked)),
    { ...column("uncharacterised", "No factor", "Uncharacterised flows: exchanged by processes, no factor. Click a number to list them", listed) },
    ...(found.all.missing ? [column("missing", "Not in project", "Of the unlinked flows, those no database of the project holds",
      (c) => count(c.missing))] : []),
    // with several databases of flows, a column each takes the place of the share: the names stay readable
    ...(several ? [] : [column("share", "Linked share", "The share of the flows with a factor that processes exchange", share, "bar")]),
    ...(several ? Object.keys(found.all.links).map((database) => ({ ...column(`db:${database}`, database,
      `Linked + unlinked flows of ${database}`, (c) => (c.links[database]
        ? `${count(c.links[database].linked)} + ${count(c.links[database].unlinked)}` : "")), width: 92 })) : []),
  ];
  return html`<${FolderTree} items=${items} pathOf=${(m) => [m.method.name, m.label]} itemKey=${(m) => modelKey(m.name)}
    openKey="databaseGraphMethods" columns=${columns} match=${(m) => `${m.method.name} ${m.name.join(" ")}`}
    tip=${(m) => m.name.join(" | ")} onFiltered=${onFiltered} empty="The project has no impact method." className="graph-methods" />`;
}

// The uncharacterised flows of an impact method or model (``of``: {method} or {model}), under the table. Those no
// process exchanges, which change no result, on demand
function UncharacterisedList({ query, of, onClose }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [all, setAll] = useState(false);
  const box = useRef(null);
  const name = of.method ?? of.model.join(" | ");
  useEffect(() => {
    setRows(null); setError(null);
    const what = of.method !== undefined ? `method=${encodeURIComponent(of.method)}` : `model=${encodeURIComponent(modelKey(of.model))}`;
    serverRequest(`/api/brightway/method-uncharacterised?${query}&${what}`).then((r) => setRows(r.flows)).catch((e) => setError(e.message));
    box.current.scrollIntoView({ block: "nearest" });
  }, [query, name]);
  const exchanged = rows?.filter((r) => r.exchanged) || [];
  return html`
    <div class="graph-flows" ref=${box}>
      <div class="graph-head"><h5>Flows with no factor in ${name}</h5>
        <button type="button" class="icon-plain" aria-label="Close this list" title="Close this list" onClick=${onClose}>×</button></div>
      ${error ? html`<${Status} kind="failed">${error}<//>` : !rows ? html`<span class="spinner" aria-hidden="true"></span>` : html`
        <label class="check small"><input type="checkbox" checked=${all} onChange=${() => setAll(!all)} />
          Also flows no process exchanges (${count(rows.length - exchanged.length)} more than the ${count(exchanged.length)} exchanged)</label>
        <${ListView} noun="flow" rows=${all ? rows : exchanged} rowKey=${(r) => `${r.database} ${r.name} ${r.compartment} ${r.unit}`}
          limit=${100} filter=${true} selectable=${false} match=${(r) => `${r.name} ${r.compartment} ${r.unit} ${r.database}`}
          empty="Every flow has a factor." columns=${[
            { key: "name", label: "Flow", value: (r) => r.name, cell: (r) => r.name },
            { key: "compartment", label: "Compartment", value: (r) => r.compartment, cell: (r) => html`<span class="muted">${r.compartment}</span>` },
            { key: "unit", label: "Unit", width: 90, value: (r) => r.unit, cell: (r) => r.unit },
            { key: "database", label: "Database", width: 150, value: (r) => r.database, cell: (r) => r.database },
            { key: "exchanged", label: "Exchanged", width: 80, value: (r) => (r.exchanged ? "yes" : "no"), cell: (r) => (r.exchanged ? "yes" : "no") },
          ]} />`}
    </div>`;
}

// The databases of a project and those each one uses (its ``depends``), opened from the project's options. The exchanges
// between them are counted on the server (seconds the first time), which also finds links ``depends`` does not list;
// then, apart, the flows of its impact methods: drawn in the graph and listed in a table under it, whose filter chooses
// the impact methods drawn.
function DatabaseGraph({ folder, project, onClose }) {
  const [links, setLinks] = useState(null);
  const [error, setError] = useState(null);
  const [found, setFound] = useState(null);
  const [methodsError, setMethodsError] = useState(null);
  const [open, setOpen] = useState(() => new Set());  // the impact methods unfolded in the graph
  const [shown, setShown] = useState(null);  // the impact models the table's filter keeps (their keys); null: all
  const [flowsOf, setFlowsOf] = useState(null);  // whose uncharacterised flows are listed: {method} or {model}
  const box = useRef(null);
  const chart = useRef(null);
  const [width, setWidth] = useState(0);  // of the chart: the form's, inside its padding
  useEffect(() => {
    const observer = new ResizeObserver(() => setWidth(box.current.clientWidth - 40));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const query = `folder=${encodeURIComponent(folder)}&project=${encodeURIComponent(project.name)}`;
  useEffect(() => {
    setLinks(null); setError(null); setFound(null); setMethodsError(null); setOpen(new Set()); setShown(null); setFlowsOf(null);
    serverRequest(`/api/brightway/links?${query}`).then((r) => setLinks(r.links)).catch((e) => setError(e.message));
    serverRequest(`/api/brightway/method-links?${query}`).then(setFound).catch((e) => setMethodsError(e.message));
  }, [folder, project.name, project.methods_stamp]);
  const any = found?.methods.length > 0;
  const option = useMemo(() => graphOption(project, links, any ? methodNodes(found, open, shown) : null),
    [project, links, found, open, shown]);
  const levels = new Set(option.series[0].data.filter((n) => !n.anchor).map((n) => n.y)).size;
  const height = any && width ? fitGraph(option.series[0], width) : Math.max(220, levels * 110 + 60);
  // A tall graph does not take the wheel: it scrolls
  option.series[0].roam = any ? "move" : true;
  const unfold = (e) => {
    const name = e.dataType === "node" && e.data.method;
    if (!name) return;
    chart.current?.dispatchAction({ type: "hideTip" });  // else ECharts shows it again in the redrawn chart, and fails
    setOpen((o) => { const next = new Set(o); if (!next.delete(name)) next.add(name); return next; });
  };
  const filtered = (items) => setShown(found && items.length < found.methods.reduce((a, m) => a + m.models.length, 0)
    ? new Set(items.map((m) => modelKey(m.name))) : null);
  const busy = (what) => html`<span class="muted small" role="status"><span class="spinner" aria-hidden="true"></span> ${what}</span>`;
  return html`
    <div class="project-form graph-form" ref=${box}>
      <div class="graph-head">
        <h4>Databases of ${project.name} <${Popover} label="About the databases graph" text=${`${GRAPH_INFO} ${LEGEND} ${METHODS_INFO}`} /></h4>
        ${!links && !error && busy("Counting exchanges…")}
        ${error && html`<${Status} kind="failed">Exchanges not counted: ${error}<//>`}
        ${!found && !methodsError && busy("Reading impact methods…")}
        ${methodsError && html`<${Status} kind="failed">Impact methods not counted: ${methodsError}<//>`}
        ${found?.unread > 0 && html`<${Status} kind="failed">${plural(found.unread, "impact model")}: factors not read<//>`}
        <button type="button" class="graph-close" onClick=${onClose}>Close</button>
      </div>
      <div class="graph-scroll"><${Chart} option=${option} height=${height} onClick=${unfold} exportRef=${chart} /></div>
      ${any && html`<${MethodsTable} found=${found} onFiltered=${filtered} onFlows=${setFlowsOf} />`}
      ${flowsOf && html`<${UncharacterisedList} query=${query} of=${flowsOf} onClose=${() => setFlowsOf(null)} />`}
    </div>`;
}
