// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The *Impacts* panel and its sub-panels: *Multi indicator*, *By process*, *By flow*, *By rule* (attribution), *Uncharacterised*; the tree's export.
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { resizable } from "./column-resize.js";
import { goTo, request, useRequest } from "./api.js";
import { count, downloadCsv, fmt, fmtAmount, pct, plural, quantityLabel, truncate, unit } from "./format.js";
import { loadPreference, savePreference } from "./prefs.js";
import { dragProcess, TabUseContext } from "./state.js";
import {
  chartItems, fitLabel, flowTitleNames, LABEL_WIDTH, legendOf, methodLabel, methodRow, methodTitle, nameItems,
  nameStamp, processCell, processLabel, richSafe, textWidth
} from "./names.js";
import { colorModeOf, colorOf, cssVar, groupColors, paletteStamp } from "./colors.js";
import { cutoffValue } from "./rows.js";
import { EmptyState, Modal, Popover } from "./overlays.js";
import { ExportMenu, MenuButton, useContextMenu } from "./menus.js";
import { baseOption, Chart, Fold, NumberInput, PANEL_TIPS, PanelBar, RenameInput, useSettled } from "./controls.js";
import { dblUse, ListView, pointOf, toggled } from "./list.js";
import { DetailRow, FlowExchange } from "./exchange-detail.js";
import { useDefault } from "./filters.js";
import { ReferenceMenu, useReferenceMethod } from "./picks.js";
import { namedGroups } from "./rules.js";

export {
  apiCut, AttributionSwitch, CutField, FlowContribution, GlobalPanel, ImpactsPanels, LIST_CUTS, MultiIndicator,
  ProcessContributions, TreeExport, UncharacterisedPanel
};

// The sub-panels of the Impacts panel of a process tab's window, in the order of its tab bar (they were the side
// panel's, before the right sidebar left View mode), *Characterisation* first (it was a panel of the window)
const IMPACTS_PANELS = [["characterisation", "Multi indicator"], ["chart", "By process"], ["flows", "By flow"], ["global", "By rule"], ["missing", "Uncharacterised"]];
const IMPACTS_ICONS = { characterisation: "multi", chart: "process", flows: "flow", missing: "uncharacterised", global: "rule" };
// The Impacts panel: its sub-panels' tab bar (← → switch them, the focus staying on the bar) and the one chosen.
// ``panel``: the node of the sub-panel shown; ``counts``: the count of a sub-panel that has one
function ImpactsPanels({ tab, setTab, panel, counts = {} }) {
  return html`
    <section class="impacts-panel">
      <${PanelBar} sub label="Sub-panels of Impacts" current=${tab} setCurrent=${setTab}
        panels=${IMPACTS_PANELS.map(([key, label]) => ({ id: key, label, icon: IMPACTS_ICONS[key], tip: PANEL_TIPS[key], count: counts[key] }))} />
      ${panel}
    </section>`;
}

// The rows of the tree as its charts and exports read them: its frontier (chartItems), named by the name display
function useTreeParts(data, view) {
  const byId = useMemo(() => new Map(data.rows.map((r) => [r.id, r])), [data]);
  const parts = useMemo(
    () => nameItems(chartItems(data.rows, byId), view.naming, view.recipe, byId, view.organize === "type"),
    [data, byId, view.naming, view.recipe, view.organize, nameStamp],
  );
  return { byId, parts };
}
// The single indicator chart of the tree's rows (the main model, a bar per row, coloured by its rule): { option, height }
function singleChartOption({ parts, byId, data, info, method, view }) {
  const unit = info.methods[method].unit;
  const total = parts.reduce((s, p) => s + p.impacts[0], 0);
  const colors = groupColors(data.rows, view);  // bars of rows in a group (or of the group) take the colour of its rule
  const o = baseOption();
  const items = [...parts].reverse();
  const shown = items.map((p) => fitLabel(p.main, p.qual, LABEL_WIDTH));
  o.grid = { ...o.grid, containLabel: false, top: 36, bottom: 28,
    left: Math.max(...shown.map(([m, q]) => textWidth(q ? `${m} ${q}` : m))) + 16 };
  o.title = { text: methodTitle(info.methods[method]), textStyle: { fontSize: 12, color: cssVar("--muted") } };
  // The legend of the colours: the rules (or the flow types) of the bars, wrapped on as many lines as it needs, in the image too
  const legendKeys = legendOf(items, colors, byId, view);
  let lines = 0;
  if (legendKeys.length) {
    lines = Math.max(1, Math.ceil(legendKeys.reduce((w, k) => w + textWidth(k.name) + 34, 0) / 460));
    o.legend = { type: "plain", bottom: 4, left: "center", width: "92%", selectedMode: false, itemWidth: 12, itemHeight: 12, itemGap: 14,
      icon: "roundRect", textStyle: { color: cssVar("--text"), fontSize: 11 }, data: legendKeys.map((k) => ({ name: k.name, itemStyle: { color: k.color } })) };
    o.grid = { ...o.grid, bottom: 28 + lines * 20 };
  }
  o.yAxis = {
    ...o.yAxis, type: "category", data: items.map((_, i) => String(i)),
    axisLabel: {
      formatter: (v) => {
        const [m, q] = shown[Number(v)];
        return `{m|${richSafe(m)}}${q ? ` {q|${richSafe(q)}}` : ""}`;
      },
      rich: { m: { color: cssVar("--text") }, q: { color: cssVar("--muted") } },
    },
  };
  o.xAxis = { ...o.xAxis, type: "value", name: unit };
  o.series = [{
    type: "bar", data: items.map((p) => ({
      value: p.impacts[0],
      itemStyle: { color: colors.get(p.rows[0].id) || (p.impacts[0] < 0 ? cssVar("--bar-negative") : cssVar("--bar")) },
    })),
    label: { show: true, position: "right", formatter: (d) => fmt(d.value), color: cssVar("--muted") },
  }, ...legendKeys.map((k) => ({ type: "scatter", name: k.name, data: [], silent: true, itemStyle: { color: k.color } }))];  // the keys of the legend, with no bar to share the width
  return { option: o, height: Math.max(260, parts.length * 26 + 60) + 24 * lines };
}
// A chart drawn off the page, for its image only (``opts``: those of getDataURL)
function offscreenImage({ option, height }, opts, width = 800) {
  const box = document.createElement("div");
  box.style.cssText = `position: fixed; left: -10000px; top: 0; width: ${width}px; height: ${height}px`;
  document.body.appendChild(box);
  const chart = echarts.init(box);
  try {
    chart.setOption({ ...option, animation: false });
    return chart.getDataURL(opts);
  } finally { chart.dispose(); box.remove(); }
}
// The PNG of a chart: the chart on the page, or, when its section is folded, the same chart drawn off the page
function chartImage(chartRef, option, height) {
  return (opts) => (chartRef.current ? chartRef.current.getDataURL(opts) : offscreenImage({ option, height }, opts));
}
// An elementary flow of an impacts list ({ name, compartment: "air, urban air…" }) named by the name display
const flowNaming = (it) => flowTitleNames({ name: it.name, place: it.compartment });
const flowText = (it) => { const n = flowNaming(it); return n.qual ? `${n.main} (${n.qual})` : n.main; };
const flowCell = (it) => { const n = flowNaming(it); return html`${n.main}${n.qual && html` <span class="muted">${n.qual}</span>`}`; };
// The export menu of the Explore panel (at the right of the tree's foot, by its total): the tree's rows as a CSV file
// (every method of the rows), and the single indicator chart of them as an image, drawn for it (the chart is not on the
// page any more: it was the right sidebar's)
function TreeExport({ data, info, method, view }) {
  const { byId, parts } = useTreeParts(data, view);
  const image = (opts) => offscreenImage(singleChartOption({ parts, byId, data, info, method, view }), opts);
  const csv = () => downloadCsv("contributions.csv", ["row", "kind", "merged rows", ...data.methods.map((m) => methodTitle(info.methods[m]))],
    parts.map((p) => [p.label, p.kind, p.rows.length, ...p.impacts]));
  return html`<${ExportMenu} chart=${image} csv=${csv} name="contributions" />`;
}
// The tree's rows in the models shown together (the Methods panel), each method as 100 %: the chart, the table of the
// same shares (the total of each method in its unit at the foot) and their export. In the Characterisation panel of a
// process tab's window. The largest 11 rows, the rest in one.
function MultiIndicator({ data, info, chartMethods, view, onPickMethods }) {
  const chartRef = useRef(null);
  const { parts } = useTreeParts(data, view);
  const positions = chartMethods.map((m) => data.methods.indexOf(m)).filter((i) => i >= 0);
  const { segments, totals } = useMemo(() => {
    const top = parts.slice(0, 11);
    const rest = parts.slice(11);
    const list = top.map((p) => ({ name: truncate(p.label, 60), label: p.label, impacts: p.impacts }));
    if (rest.length) list.push({ name: `${rest.length} more rows`, label: `${rest.length} more rows`, impacts: data.methods.map((_, k) => rest.reduce((s, p) => s + p.impacts[k], 0)) });
    return { segments: list, totals: data.methods.map((_, k) => parts.reduce((s, p) => s + p.impacts[k], 0)) };
  }, [parts, data]);
  const share = (s, k) => (totals[k] ? s.impacts[k] / totals[k] : 0);
  const option = useMemo(() => {
    const o = baseOption();
    const categories = positions.map((k) => truncate(methodRow(info.methods[data.methods[k]]), 50));
    const lines = Math.max(1, Math.ceil(segments.reduce((w, k) => w + textWidth(k.name) + 34, 0) / 460));
    o.legend = { type: "plain", bottom: 4, left: "center", width: "92%", selectedMode: false, itemWidth: 12, itemHeight: 12, itemGap: 14,
      icon: "roundRect", textStyle: { color: cssVar("--text"), fontSize: 11 } };
    o.grid.bottom = 28 + lines * 20;
    o.yAxis = { ...o.yAxis, type: "category", data: categories, inverse: true };
    o.xAxis = { ...o.xAxis, type: "value", axisLabel: { color: cssVar("--muted"), formatter: (v) => `${v}%` } };
    o.tooltip.valueFormatter = (v) => `${v.toFixed(1)}%`;
    o.series = segments.map((s) => ({ type: "bar", stack: "total", name: s.name, data: positions.map((k) => 100 * share(s, k)) }));
    return o;
  }, [segments, totals, chartMethods, data, nameStamp]);
  const title = (k) => methodTitle(info.methods[data.methods[k]]);
  const unitOf = (k) => info.methods[data.methods[k]].unit;
  function exportCsv() {
    downloadCsv("multi-indicator.csv", ["row", ...positions.flatMap((k) => [`${title(k)} [${unitOf(k)}]`, `${title(k)} share`])],
      [...segments.map((s) => [s.label, ...positions.flatMap((k) => [s.impacts[k], share(s, k)])]),
        ["total", ...positions.flatMap((k) => [totals[k], 1])]]);
  }
  const height = Math.max(300, chartMethods.length * 28 + 120) + Math.max(0, option.grid.bottom - 40);
  return html`
    <section class="multi-indicator">
      <h4>Multi indicator <span class="muted">· the tree's rows in the models shown together</span></h4>
      <div class="row">
        <button onClick=${onPickMethods} title="Tick the models in the Methods panel">${chartMethods.length} ${chartMethods.length === 1 ? "method" : "methods"} shown together</button>
        <span class="spacer" style="flex:1"></span>
        ${positions.length > 0 && segments.length > 0 && html`<${ExportMenu} chart=${chartImage(chartRef, option, height)} csv=${exportCsv} name="multi-indicator" />`}
      </div>
      ${!positions.length ? html`<${EmptyState}>Select methods to compare (tick them in the Methods panel).<//>`
        : !segments.length ? html`<${EmptyState}>The chart of the tree's rows, once a process is shown.<//>`
        : html`
          <${Fold} id="impacts.multi.table" title="Table">
            <div class="multi-table-box">
              <table class="results multi-table" ref=${resizable("multi")}>
                <thead><tr><th>Row</th>${positions.map((k) => html`<th class="num" key=${k} title=${`${methodLabel(info.methods[data.methods[k]])}: each row's share of the total`}>${truncate(title(k), 28)}</th>`)}</tr></thead>
                <tbody>${segments.map((s) => html`
                  <tr key=${s.label}><td title=${s.label}>${s.name}</td>${positions.map((k) => html`<td class="num" key=${k} title=${`${fmt(s.impacts[k])} ${unitOf(k)}`}>${pct(share(s, k))}</td>`)}</tr>`)}
                </tbody>
                <tfoot><tr><th>Total</th>${positions.map((k) => html`<th class="num" key=${k}>${fmt(totals[k])} <span class="muted">${unitOf(k)}</span></th>`)}</tr></tfoot>
              </table>
            </div>
          <//>
          <${Fold} id="impacts.multi.chart" title="Chart">
            <${Chart} exportRef=${chartRef} option=${option} height=${height} />
          <//>`}
    </section>`;
}

// The filters of a flat list of rows, the cut-offs of the view options that make sense for it (the server cuts the list as
// it cuts the tree): the largest ``value`` rows, the rows under ``value`` % of the total (to others), the largest rows until
// ``value`` % of all the rows
const LIST_CUTS = {
  top: { label: "Top", unit: "", hint: "The largest rows", default: 20, step: 5 },
  total: { label: "Cut-off", unit: "%", hint: "Rows under this share of the total go to others", default: 1, step: 0.5, max: 100 },
  cumulative: { label: "Cumulative", unit: "%", hint: "The largest rows until this share of the total", default: 90, step: 5, max: 100 },
};
// A filter as the server takes it (a share as a fraction, as the cut-off of a tree); ``ALL_ROWS``: no filter
const apiCut = ({ mode, value }) => ({ mode, value: cutoffValue(value, mode) });
const ALL_ROWS = { mode: "top", value: 0 };
// The defaults of the *By process* and *By flow* lists: their cut-off and, for flows, their grouping (what the user saves as the
// default of the list, ``DefaultsMenu``, is read back here: what does not read is the built-in one)
const PROCESSES_DEFAULT = { cut: { mode: "top", value: 20 } };
const FLOWS_DEFAULT = { cut: { mode: "top", value: 25 }, grouped: { name: true, compartment: false, subcompartment: false } };
const impactsDefault = (builtIn) => ({
  toLive: (saved) => ({
    cut: LIST_CUTS[saved?.cut?.mode] && Number.isFinite(Number(saved.cut.value))
      ? { mode: saved.cut.mode, value: Number(saved.cut.value) } : builtIn.cut,
    ...(builtIn.grouped ? { grouped: { ...builtIn.grouped, ...(saved?.grouped || {}) } } : {}),
  }),
});
// The control: the type of the filter (a click on its name) and its value, in little room
function CutField({ cut, setCut, what }) {
  const m = LIST_CUTS[cut.mode];
  return html`<span class="cut-field" title=${`${m.hint} (${what})`}>
    <${MenuButton} label=${`${m.label} ▾`} className="cut-mode" title="Type of filter"
      items=${Object.entries(LIST_CUTS).map(([k, q]) => ({ key: k, label: `${cut.mode === k ? "✓ " : "   "}${q.label}`, title: q.hint, run: () => setCut({ mode: k, value: q.default }) }))} />
    <${NumberInput} class="cutoff" value=${cut.value} min=${1} max=${m.max} step=${m.step} onValue=${(v) => setCut({ ...cut, value: v })} aria-label=${`${m.label} ${what}`} />${m.unit && html`<span class="muted">${m.unit}</span>`}
  </span>`;
}

// ---------------------------------------------------------------- group rows and merged rows
// **Group** and **Merge** of a contribution list make one row of the rows its filter takes, in that list only (the tree
// and the rules stay as they are): { id, kind: "group" (it unfolds to its rows) | "merged", name, named (the name it was
// given at first), keys (those of its rows, ``keyOf``), open }. A list's are kept with the process of its window
// (``root``), whichever sub-panel is shown, as long as its rows mean the same (``stamp``: the impact model, *Group by*);
// nothing is saved
const KEPT_COMBINED = new WeakMap();  // a window's process → { [panel]: { stamp, list } }
let combinedIds = 0;
const combinedKey = (id) => `combined:${id}`;
// The key of a row of a contribution list: a group or merged row has its own
const rowKeyOf = (keyOf) => (it) => (it.combined ? combinedKey(it.combined.id) : keyOf(it));
function useCombined(root, panel, stamp) {
  const [, redraw] = useState(0);
  let panels = KEPT_COMBINED.get(root);
  if (!panels) KEPT_COMBINED.set(root, panels = {});
  if (panels[panel]?.stamp !== stamp) panels[panel] = { stamp, list: [] };
  const kept = panels[panel];
  const setList = (change) => { kept.list = change(kept.list); redraw((n) => n + 1); };
  return [kept.list, setList];
}
// The rows of a contribution list once those of ``combined`` are one row each, largest |impact| first as the others, and
// the *others* row left: { rows, others }. ``items``, ``others``: what the server listed; ``every``: all its rows (a row
// of a group that the cut-off leaves out comes from there, and out of *others*). A row made sums the impact of its rows
// (``members``) and their amount when their unit is the same one
function combineRows(items, others, every, combined, keyOf) {
  if (!combined.length) return { rows: items, others };
  const largest = (a, b) => Math.abs(b.impact) - Math.abs(a.impact);
  const sum = (rows, field) => rows.reduce((s, r) => s + r[field], 0);
  const listed = new Set(items.map(keyOf));
  const known = new Map([...(every || []), ...items].map((it) => [keyOf(it), it]));
  const taken = new Set();
  const made = combined.flatMap((c) => {
    const members = c.keys.map((k) => known.get(k)).filter(Boolean).sort(largest);
    if (!members.length) return [];
    c.keys.forEach((k) => taken.add(k));
    const unit = members.every((m) => m.unit === members[0].unit) ? members[0].unit ?? "" : null;
    return [{
      combined: c, members, name: c.name, compartment: "", location: "", impact: sum(members, "impact"),
      unit: unit ?? "", amount: unit === null || members.some((m) => m.amount == null) ? null : sum(members, "amount"),
      flows: members.flatMap((m) => m.flows || []),
    }];
  });
  const out = [...taken].filter((k) => !listed.has(k) && known.has(k)).map((k) => known.get(k));
  const left = others.count - out.length;
  return {
    rows: [...items.filter((it) => !taken.has(keyOf(it))), ...made].sort(largest),
    others: { count: left, impact: left > 0 ? others.impact - sum(out, "impact") : 0 },
  };
}

// A list of contributions, largest first, the rest in one *others* row, as a chart and as a list of the same rows
// (``ListView``), with its filter (``cut``) and its export: a click on a bar or a row chooses it in both (the others
// fade). ``items``: the rows the server listed, ``others`` ({ count, impact }) the rest, ``total`` the score the shares
// are of, ``what`` the rows in words; a row: ``name`` its first cell, ``columns`` ({ head, cell, csv }) more before the
// impact, ``below`` the rows opened under it when chosen; ``onOpen(row, event)``: its right-click (Space); ``rowProps``:
// more attributes of a row (what it drags, its title); ``controls``: more of the panel's buttons, before the filter;
// ``detail``: what opens under the table for the row chosen (in the Table section). The table, then the chart, each in
// a section (Fold). **Group** and **Merge** (``combined``, ``setCombined``: ``useCombined``; ``every``: all the rows,
// once some are made one): the row made stands for its rows in the list, the chart and the CSV file; a group row folds
// and unfolds on a click, a merged row is chosen as any row; right-click or Space: rename it, ungroup or unmerge it
function ContributionList({ items: listed, others: unlisted, every, combined, setCombined, total, count, what, unitLabel, cut, setCut,
                            keyOf, label: ownLabel, name: ownName, chosen, onChoose, head, columns = [], rowProps, onOpen, onUse, below, csv,
                            exportName, tableClass = "", controls, detail, defaults }) {
  const chartRef = useRef(null);
  const box = useRef(null);
  const menu = useContextMenu();
  const [renaming, setRenaming] = useState(null);  // the id of the group or merged row being renamed
  useEffect(() => { box.current?.querySelector("tr.selected")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [chosen]);
  const share = (v) => pct(total ? v / total : 0);
  const { rows: items, others } = useMemo(() => combineRows(listed, unlisted, every, combined, keyOf), [listed, unlisted, every, combined]);
  const rowKey = rowKeyOf(keyOf);
  const label = (it) => (it.combined ? it.name : ownLabel(it));
  const kindOf = (it) => (it.combined.kind === "group" ? "group" : "merged");
  const undoWord = (it) => (it.combined.kind === "group" ? "Ungroup" : "Unmerge");
  // a row chosen that goes out of sight (into a row made, a group folded) is chosen no longer
  const unchoose = (rows) => { const it = rows.find((r) => rowKey(r) === chosen); if (it) onChoose(it); };
  const change = (id, patch) => setCombined((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  // *Group*, *Merge*: the rows the filter takes in one row, named after the filter
  const make = (kind, rows, words) => {
    const used = new Set(combined.map((c) => c.name));
    const base = words || (kind === "group" ? "Group" : "Merged");
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base} (${n})`;
    unchoose(rows);
    setCombined((list) => [...list, { id: ++combinedIds, kind, name, named: name, keys: rows.map(keyOf), open: false }]);
  };
  const undo = (it) => { unchoose([it]); setCombined((list) => list.filter((c) => c.id !== it.combined.id)); };
  const fold = (it, open) => { if (!open) unchoose(it.members); change(it.combined.id, { open }); };
  const rename = (it, text) => { setRenaming(null); if (text !== null) change(it.combined.id, { name: text.trim() || it.combined.named }); };
  const select = (it) => (it.combined?.kind === "group" ? fold(it, !it.combined.open) : onChoose(it));
  const madeOf = (it) => `Made of: ${it.members.slice(0, 12).map(ownLabel).join("; ")}${it.members.length > 12 ? `; and ${it.members.length - 12} more` : ""}`;
  const openRow = (it, e) => {
    if (!it.combined) { onOpen?.(it, e); return; }
    const [x, y] = pointOf(e);
    menu.open({ preventDefault() {}, clientX: x, clientY: y }, [
      { label: "Rename…", title: "Rename this row, in this list only", run: () => setRenaming(it.combined.id) },
      { label: undoWord(it), title: "Its rows on their own again", run: () => undo(it) },
    ]);
  };
  const nameCell = (it) => (!it.combined ? ownName(it)
    : renaming === it.combined.id ? html`<${RenameInput} value=${it.name} renamed=${it.name !== it.combined.named} onDone=${(text) => rename(it, text)} />`
    : it.name);
  const press = (run) => (e) => { e.stopPropagation(); run(); };
  const madeChip = (it) => it.combined && html`<span class="tag-chip">${kindOf(it)} · ${it.members.length}</span>
    <span class="combined-actions" onKeyDown=${(e) => e.stopPropagation()} onDblClick=${(e) => e.stopPropagation()}>
      <button type="button" class="link" title="Rename this row, in this list only" aria-label="Rename" onClick=${press(() => setRenaming(it.combined.id))}>✎</button>
      <button type="button" class="link" title="Its rows on their own again" onClick=${press(() => undo(it))}>${undoWord(it)}</button>
    </span>`;
  // the rows of the chart and of the CSV file, as the list shows them: those of a group unfolded under it
  const lines = items.flatMap((it) => [[it, null], ...(it.combined?.open ? it.members.map((m) => [m, it]) : [])]);
  const bars = [...lines.map(([it, group]) => [`${group ? "↳ " : ""}${label(it)}`, it.impact, it, !!group]),
    ...(others.count > 0 ? [[`others (${others.count} ${what})`, others.impact, null]] : [])];
  const option = useMemo(() => {
    const o = baseOption();
    o.yAxis = { ...o.yAxis, type: "category", data: bars.map(([n]) => n), inverse: true, triggerEvent: true,
      axisLabel: { ...o.yAxis.axisLabel, width: 240, overflow: "truncate" } };
    o.xAxis = { ...o.xAxis, type: "value", name: unitLabel };
    o.tooltip.valueFormatter = (v) => `${fmt(v)} ${unitLabel} (${share(v)})`;
    o.series = [{ type: "bar", cursor: "pointer", data: bars.map(([, v, it, inGroup]) => ({ value: v,
        itemStyle: { color: cssVar(!it ? "--muted" : v < 0 ? "--bar-negative" : "--bar"),
          opacity: chosen != null && !(it && rowKey(it) === chosen) ? 0.35 : inGroup ? 0.55 : 1 } })),
      label: { show: true, position: "right", formatter: (d) => share(d.value), color: cssVar("--muted") } }];
    return o;
  }, [items, others, total, unitLabel, chosen, nameStamp]);
  // with rows made one, two more columns say which they are and which group a row is in (those add up in their group's)
  const marks = (cells) => (combined.length ? cells : []);
  const exportCsv = () => downloadCsv(`${exportName}.csv`,
    [...csv.header, ...columns.filter((c) => c.csv).map((c) => c.head), "impact", "share", ...marks(["combined", "in group"])], [
      ...lines.map(([it, group]) => [...csv.cells(it), ...columns.filter((c) => c.csv).map((c) => c.csv(it)), it.impact, total ? it.impact / total : 0,
        ...marks([it.combined ? `${kindOf(it)} of ${it.members.length}` : "", group ? group.name : ""])]),
      ...(others.count > 0 ? [[`${others.count} more`, ...csv.header.slice(1).map(() => ""), ...columns.filter((c) => c.csv).map(() => ""),
        others.impact, total ? others.impact / total : 0, ...marks(["", ""])]] : [])], [unitLabel]);
  // the others row and the total, under the rows (they are no rows of the list: not filtered, not sorted), under the
  // columns the list shows
  const foot = (shown) => {
    const under = (cells, Cell = "td") => shown.slice(1).map((c) => html`<${Cell} key=${c.key} class=${cells[c.key] !== undefined ? "num" : undefined}>${cells[c.key] ?? ""}<//>`);
    return html`
      ${others.count > 0 && html`<tr class="muted"><td>+ ${others.count} more ${what}</td>${under({ impact: fmt(others.impact), share: share(others.impact) })}</tr>`}
      <tr><th>Total · ${count} ${what}</th>${under({ impact: fmt(total), share: "100%" }, "th")}</tr>`;
  };
  const height = Math.max(200, bars.length * 26 + 60);
  return html`
    <div class="row">${controls}<${CutField} cut=${cut} setCut=${setCut} what=${what} /><${ExportMenu} chart=${chartImage(chartRef, option, height)} csv=${exportCsv} name=${exportName} /></div>
    <${Fold} id=${`impacts.${exportName}.table`} title="Table">
      <div ref=${box}>
        <${ListView} key=${what} columnsKey=${`contributionColumns.${what}`} ownerDefaults=${defaults} className=${`contribution-list ${tableClass}`} noun=${what.replace(/s$/, "")} rows=${items} rowKey=${rowKey} foot=${foot}
          selected=${chosen ?? null} onSelect=${select} below=${(it, on) => on && below?.(it)}
          rowProps=${(it) => (it.combined ? { title: madeOf(it) } : rowProps?.(it))} onOpen=${openRow}
          onUse=${onUse && ((it, inTab) => !it.combined && onUse(it, inTab))}
          hint=${(it) => (!it.combined ? `Click: what it is made of · Right-click or Space: its window${onUse ? " · Double-click or Enter: use it in this tab (Ctrl/⌘: a new tab)" : ""}`
            : `${it.combined.kind === "group" ? "Click: unfold or fold" : "Click: what it is made of"} · Right-click or Space: rename, ${undoWord(it).toLowerCase()}`)}
          filterLabel=${`Filter the ${what}`} filter=${listed.length > 1 || combined.length > 0 || undefined}
          nameWidth=${combined.length ? 260 : undefined}
          combine=${{ actions: [{ id: "group", label: "Group", result: "one row that unfolds to them" },
              { id: "merged", label: "Merge", result: "one row that does not unfold" }], takes: (it) => !it.combined, run: make,
            note: "Only listed rows are taken, not those in others (raise the cut-off to list more). This list only: the tree and the rules stay as they are" }}
          nested=${{ rows: (it) => (it.combined?.kind === "group" ? it.members : null), open: (it) => it.combined.open, toggle: fold }}
          columns=${[
            { key: "name", label: head, value: label, cell: nameCell, chip: madeChip, tip: (it) => (it.combined ? `${it.name}\n${madeOf(it)}` : undefined) },
            ...columns.map((c) => ({ key: c.head, label: c.head, kind: "num", value: (it) => (c.csv ? c.csv(it) : null), cell: c.cell })),
            { key: "impact", label: unitLabel, kind: "num", title: "Its impact", value: (it) => it.impact },
            { key: "share", label: "Share", kind: "share", title: "Of the score", value: (it) => (total ? it.impact / total : 0) },
          ]} />
      </div>
      ${detail}
    <//>
    <${Fold} id=${`impacts.${exportName}.chart`} title="Chart">
      <${Chart} exportRef=${chartRef} option=${option} height=${height}
        onClick=${(e) => { const i = e.componentType === "yAxis" ? bars.findIndex(([n]) => n === e.value) : e.dataIndex; const it = bars[i]?.[2]; if (it) select(it); }} />
    <//>
    ${menu.element}`;
}

// What each process of the product system contributes by its own emissions (the direct contributions, wherever it is in the
// tree): /api/global/contributors with no group (everything is "other"). A click on a process opens the elementary flows
// its contribution is made of.
function ProcessContributions({ info, root, amount, method, onInfo }) {
  const use = useContext(TabUseContext);  // a double-click (Enter) on a process
  const defaults = useDefault("impacts.processes", PROCESSES_DEFAULT, impactsDefault(PROCESSES_DEFAULT));
  const { cut } = defaults.value;
  const setCut = (next) => defaults.setValue((v) => ({ ...v, cut: next }));
  const [chosen, setChosen] = useState(null);  // the activity chosen, or the key of the merged row chosen
  useEffect(() => setChosen(null), [root.index, method]);
  const [combined, setCombined] = useCombined(root, "processes", String(method));  // the group rows and merged rows
  const asked = { root: root.index, amount, groups: {}, flow_groups: {}, order: [], rule: "direct", group: "other", method };
  const { data: found, error } = useRequest("/api/global/contributors", { ...asked, cut: apiCut(cut) });
  // every process, for those of a group or merged row that the cut-off leaves out
  const every = useRequest("/api/global/contributors", combined.length ? { ...asked, cut: ALL_ROWS } : null);
  const keyOf = rowKeyOf((c) => c.index);
  // the flows of the process chosen, or of the processes of the merged row chosen: its contribution, reversed
  const merged = combined.find((c) => combinedKey(c.id) === chosen);
  const of = merged ? { activities: merged.keys } : typeof chosen === "number" ? { activity: chosen } : null;
  const inner = useRequest("/api/flows/of-process", of && { root: root.index, amount, method, ...of, cut: { mode: "top", value: 12 } });
  if (error || every.error) return html`<div class="error">${error || every.error}</div>`;
  if (!found) return html`<${EmptyState} busy>Computing…<//>`;
  const flowsOf = (c) => (inner.error ? html`<tr class="sub"><td colspan="3" class="error">${inner.error}</td></tr>`
    : !inner.data ? html`<tr class="sub"><td colspan="3"><${EmptyState} busy>Computing…<//></td></tr>`
    : html`${inner.data.flows.map((f) => html`
        <tr class="sub" key=${f.flow}><td>${flowCell(f)}</td>
          <td class="num">${fmt(f.impact)}</td><td class="num muted" title=${c.combined ? "Of the contribution of its processes" : "Of this process's contribution"}>${pct(inner.data.total ? f.impact / inner.data.total : 0)}</td></tr>`)}
        ${inner.data.others.count > 0 && html`<tr class="sub muted"><td>+ ${inner.data.others.count} more flows</td><td class="num">${fmt(inner.data.others.impact)}</td><td></td></tr>`}`);
  return html`
    <div class="panel">
      <${ContributionList} items=${found.contributors} others=${found.others} total=${found.total} count=${found.count} what="processes"
        unitLabel=${info.methods[method].unit} cut=${cut} setCut=${setCut} defaults=${defaults} exportName="process-contributions" tableClass="direct-contributions"
        combined=${combined} setCombined=${setCombined} every=${every.data?.total === found.total ? every.data.contributors : null}
        keyOf=${(c) => c.index} label=${processLabel} chosen=${chosen}
        onChoose=${(c) => setChosen(chosen === keyOf(c) ? null : keyOf(c))}
        head=${html`Process <span class="muted">· direct contributions</span>`}
        name=${(c) => processCell(c, "loc-chip")}
        rowProps=${(c) => ({ ...dragProcess(c.index), title: `${c.reference_product ?? ""} | ${c.name} | ${c.location}` })}
        onOpen=${onInfo && ((c, e) => { const [x, y] = pointOf(e); onInfo(c.index, x, y); })}
        onUse=${use && ((c, inTab) => use.process(c.index, inTab))}
        below=${flowsOf} csv=${{ header: ["process", "location"], cells: (c) => [c.name, c.location] }} />
    </div>`;
}

// ---------------------------------------------------------------- global grouping panel
// A process of the contributors of a group (By rule) or of a flow (By flow), with the gestures of a row of a list
// (docs/glossary.md, *Row*): a click selects it, a right-click (``onInfo``) opens its window, a double-click uses it in the
// tab (``use``; Ctrl/⌘: a new tab). Its tools, at the end of its name: ⌖ shows it in the tree (``goTo``), (i) its
// exchange of the flow, under it (``exchange``: whether it has one; ``opened``: the one open)
function useContributorRows({ onInfo, goTo, exchange, reset }) {
  const use = useContext(TabUseContext);
  const [chosen, setChosen] = useState(null);
  const [opened, setOpened] = useState(null);
  useEffect(() => { setChosen(null); setOpened(null); }, [reset]);
  const stop = (e) => e.stopPropagation();
  const props = (c) => ({
    class: `${chosen === c.index ? "selected" : ""} ${opened === c.index ? "unfolded" : ""}`,
    onClick: () => setChosen(c.index),
    onContextMenu: (e) => { e.preventDefault(); onInfo(c.index, e.clientX, e.clientY); },
    ...dblUse(use && ((inTab) => use.process(c.index, inTab))),
  });
  const tools = (c) => html`<span class="contributor-tools" onDblClick=${stop}>
    <button type="button" class="link" title="Show it in the tree (Explore)" aria-label="Show it in the tree" onClick=${(e) => { stop(e); goTo(c); }}>⌖</button>
    ${exchange && html`<button type="button" class="info-btn" aria-expanded=${opened === c.index} title="Its exchange of this flow: amount, comment, uncertainty" aria-label="The exchange"
      onClick=${(e) => { stop(e); setOpened((o) => (o === c.index ? null : c.index)); }}>i</button>`}</span>`;
  return { props, tools, opened, close: () => setOpened(null) };
}
// A small product system, attributed to the rules both ways, side by side: direct (each process's own emissions go to its own
// rule) and first match (the first process of a rule on a path takes its whole product system)
function AttributionPicture() {
  const colors = { other: "#8a8a82", fert: "hsl(270 45% 58%)", elec: "hsl(178 50% 38%)", mach: "hsl(32 85% 50%)" };
  const labels = { other: "other", fert: "fertilisers", elec: "electricity", mach: "machinery" };
  const nodes = [
    { id: "wheat", name: "Wheat", own: 4, rule: "other", x: 170, y: 0 },
    { id: "fert", name: "Fertiliser", own: 2, rule: "fert", x: 50, y: 110, parent: "wheat" },
    { id: "tractor", name: "Tractor", own: 2, rule: "mach", x: 290, y: 110, parent: "wheat" },
    { id: "elec", name: "Electricity", own: 3, rule: "elec", x: 0, y: 220, parent: "fert" },
    { id: "gas", name: "Natural gas", own: 1, rule: "other", x: 130, y: 220, parent: "fert" },
  ];
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const chain = (n) => (n.parent ? [...chain(byId[n.parent]), n] : [n]);
  const first = (n) => chain(n).find((m) => m.rule !== "other")?.rule || "other";
  const W = 120, H = 46;
  const panel = (x0, title, hint, owner) => {
    const totals = {};
    nodes.forEach((n) => { totals[owner(n)] = (totals[owner(n)] || 0) + n.own; });
    const order = ["other", "fert", "elec", "mach"].filter((k) => totals[k]);
    const sum = nodes.reduce((t, n) => t + n.own, 0);
    let at = 0;
    return html`
      <g transform=${`translate(${x0} 0)`}>
        <text x="0" y="22" font-size="19" font-weight="700" style=${{ fill: "var(--text)" }}>${title}</text>
        <text x="0" y="44" font-size="13" style=${{ fill: "var(--muted)" }}>${hint}</text>
        <g transform="translate(10 66)">
          ${nodes.filter((n) => n.parent).map((n) => html`<line key=${`e${n.id}`} x1=${byId[n.parent].x + W / 2} y1=${byId[n.parent].y + H} x2=${n.x + W / 2} y2=${n.y}
            style=${{ stroke: "var(--guide, #bbb)", strokeWidth: 2 }} />`)}
          ${nodes.map((n) => {
            const rule = owner(n), inherited = rule !== n.rule;
            return html`<g key=${n.id}>
              <rect x=${n.x} y=${n.y} width=${W} height=${H} rx="7" fill=${colors[rule]} fill-opacity=${inherited ? 0.55 : 1}
                stroke=${colors[rule]} stroke-width="2" stroke-dasharray=${inherited ? "5 3" : undefined} />
              <text x=${n.x + W / 2} y=${n.y + 19} text-anchor="middle" font-size="14" font-weight="700" fill="#fff">${n.name}</text>
              <text x=${n.x + W / 2} y=${n.y + 37} text-anchor="middle" font-size="12" fill="#fff">own ${n.own}</text>
            </g>`;
          })}
        </g>
        <g transform="translate(10 380)">
          <text x="0" y="0" font-size="13" font-weight="600" style=${{ fill: "var(--text)" }}>Score ${sum}, by rule</text>
          ${order.map((k) => { const w = (400 * totals[k]) / sum, x = at; at += w; return html`<g key=${k}>
            <rect x=${x} y="12" width=${w} height="26" fill=${colors[k]} />
            <text x=${x + w / 2} y="30" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${totals[k]}</text>
          </g>`; })}
          ${(() => { let lx = 0; return order.map((k) => { const x = lx; lx += 110; return html`<g key=${`l${k}`}>
            <rect x=${x} y="48" width="11" height="11" fill=${colors[k]} /><text x=${x + 16} y="58" font-size="12" style=${{ fill: "var(--text)" }}>${labels[k]}</text></g>`; }); })()}
        </g>
      </g>`;
  };
  return html`
    <svg viewBox="0 0 960 480" role="img" aria-label="Direct and first match attribution on a small product system" class="attribution-picture">
      ${panel(0, "Direct", "Each process's own emissions go to its own rule.", (n) => n.rule)}
      <line x1="480" y1="10" x2="480" y2="470" style=${{ stroke: "var(--border)", strokeWidth: 2 }} />
      ${panel(500, "First match", "The first process of a rule on a path takes its whole product system.", first)}
    </svg>`;
}

// The (i) that opens the picture, big, in a dialog
function AttributionHelp() {
  const [open, setOpen] = useState(false);
  return html`
    <button class="help-btn action" aria-label="How attribution works" title="Click for a picture" onClick=${() => setOpen(true)}>?</button>
    ${open && html`<${Modal} title="Attribution" className="attribution-dialog" onClose=${() => setOpen(false)}><${AttributionPicture} /><//>`}`;
}

// How the impacts go to the rules, one choice for the Rules contribution (a tab's Impacts panel) and for Compare (``rule``: "first_match" or "direct")
function AttributionSwitch({ rule, setRule }) {
  return html`
    <div class="view-group" role="group" aria-label="Attribution">
      <span class="view-group-label">Attribution rule</span>
      <span class="segmented">
        <button class=${rule === "first_match" ? "primary" : ""} onClick=${() => setRule("first_match")}
          title="The first process of a rule takes its product system">First match</button>
        <button class=${rule === "direct" ? "primary" : ""} onClick=${() => setRule("direct")}
          title="Own emissions only">Direct</button>
      </span>
      <${AttributionHelp} />
    </div>`;
}

// ``ruleSetSelect``: the choice of the rule set applied (``RuleSetSelect``); ``rules``: its rules
function GlobalPanel({ info, root, amount, method, rules, ruleSetSelect, view, rule, setRule, onLocate, onInfo }) {
  // Named rules on activities are activity groups, named rules on elementary flows flow groups; they go by the order of the rules
  const { groups, flowGroups, flowOwners, order, ruleOf } = useMemo(() => namedGroups(rules), [rules]);
  const k = method;
  const [group, setGroup] = useState(null);
  const [exportError, setError] = useState(null);
  const contributorsBox = useRef(null);
  const chartRef = useRef(null);
  const asked = root && { root: root.index, amount, groups, flow_groups: flowGroups, flow_owners: flowOwners, order, rule, method: k };
  const { data: result, error: resultError } = useRequest("/api/global", asked);
  useEffect(() => { if (group && result && !(group in result)) setGroup(null); }, [result]);
  // Processes making up the chosen group
  const { data: contributors, error: contributorsError } = useRequest("/api/global/contributors", asked && group && { ...asked, group, cut: { mode: "top", value: 50 } });
  const error = resultError || contributorsError || exportError;
  useEffect(() => { contributorsBox.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [group, !!contributors]);

  const unit = info.methods[k].unit;
  // The current method only; largest |impact| first, "other" last
  const entries = result ? Object.entries(result).map(([n, v]) => [n, v[0]])
    .sort(([a, x], [b, y]) => (a === "other") - (b === "other") || Math.abs(y) - Math.abs(x)) : [];
  const total = entries.reduce((s, [, v]) => s + v, 0);
  const choose = (name) => setGroup(name === group ? null : name);
  const goTo = (c) => onLocate(c.index, { groups, rule });
  const contributorRows = useContributorRows({ onInfo, goTo, reset: group });
  const ofTotal = (v) => pct(total ? v / total : 0);
  const ofGroup = (v) => pct(contributors?.total ? v / contributors.total : 0);
  const methodName = methodTitle(info.methods[k]);
  const fileName = (what) => `group-contributions-${what}-${(root?.name || "").replace(/[^A-Za-z0-9]+/g, "-").slice(0, 40)}.csv`;
  function exportGroups() {
    downloadCsv(fileName("groups"), ["group", "kind", methodName, "share of total"],
      entries.map(([n, v]) => [n, n in flowGroups ? "flow group" : n === "other" ? "other" : "process group", v, total ? v / total : 0]),
      [`${rule === "first_match" ? "First match" : "Direct"} attribution`]);
  }
  function exportContributors() {
    // Every process of the group, not only those listed
    request("/api/global/contributors", { ...asked, group, cut: ALL_ROWS })
      .then((d) => downloadCsv(fileName(`group-${group.replace(/[^A-Za-z0-9]+/g, "-")}`),
        ["process", "reference product", "location", "database", methodName, "share of group", "share of total"],
        d.contributors.map((c) => [c.name, c.reference_product, c.location, c.database, c.impact, d.total ? c.impact / d.total : 0,
          total ? c.impact / total : 0])))
      .catch((e) => setError(e.message));
  }
  // A group has the colour of its rule in the Rules panel (and of its rows in the tree)
  const colorOfGroup = (n) => n === "other" ? cssVar("--muted") : colorModeOf(view) === "group" ? colorOf(ruleOf[n] ?? n) : undefined;
  const option = useMemo(() => {
    const o = baseOption();
    o.yAxis = { ...o.yAxis, type: "category", data: entries.map(([n]) => n), inverse: true, triggerEvent: true };
    o.xAxis = { ...o.xAxis, type: "value", name: unit };
    o.tooltip.valueFormatter = (v) => `${fmt(v)} ${unit} (${pct(v / total)})`;
    o.series = [{ type: "bar", colorBy: "data", cursor: "pointer",
      data: entries.map(([n, v]) => ({
        value: v,
        itemStyle: { color: colorOfGroup(n), opacity: group && n !== group ? 0.35 : 1 },
      })),
      label: { show: true, position: "right", formatter: (d) => pct(d.value / total), color: cssVar("--muted") } }];
    return o;
  }, [result, k, group, view.groupColors, view.colorBy, paletteStamp]);

  const height = Math.max(200, entries.length * 34 + 60);
  // The processes of the chosen group: under the table, in its section
  const contributorsBlock = group && html`
        <div class="contributors" ref=${contributorsBox}>
          <div class="details-head">
            <span class="details-title"><b>${group}</b>${contributors
              ? `: ${contributors.count} ${contributors.count === 1 ? "process" : "processes"} · ${fmt(contributors.total)} ${unit} (${ofTotal(contributors.total)})`
              : " …"}</span>
            ${contributors && html`<${ExportMenu} csv=${exportContributors} />`}
            <button onClick=${() => setGroup(null)} aria-label="Close">×</button>
          </div>
          ${contributors && html`
            <${Popover} label="About the contributors" text=${`${contributors.flow_group
              ? `Processes emitting these flows outside the process groups${rule === "first_match" ? " and their product systems" : ""} (their own emissions).`
              : contributors.cumulative
              ? "Each process with its product system (the first process of the group on each path)."
              : `Each process's own emissions${group === "other" && Object.keys(flowGroups).length ? ", without the flows of the flow groups" : ""}.`} Right-click one for its window, double-click to use it in this tab (Ctrl/⌘: a new tab), ⌖ to show it in the tree.`} />
            <div class="contributors-list">
              <table ref=${resizable("groupContributors")}>
                <thead><tr><th>Process</th><th class="num">${unit}</th><th class="pct">of group</th><th class="pct">of total</th></tr></thead>
                <tbody>
                  ${contributors.contributors.map((c) => html`
                    <tr key=${c.index} ...${dragProcess(c.index)} title=${`${c.reference_product} | ${c.name} | ${c.location}`}
                        ...${contributorRows.props(c)}>
                      <td>${processCell(c)}${contributorRows.tools(c)}</td>
                      <td class="num">${fmt(c.impact)}</td><td class="pct">${ofGroup(c.impact)}</td><td class="pct">${ofTotal(c.impact)}</td>
                    </tr>`)}
                  ${contributors.others.count > 0 && html`
                    <tr class="more">
                      <td>+ ${contributors.others.count} more ${contributors.others.count === 1 ? "process" : "processes"}</td>
                      <td class="num">${fmt(contributors.others.impact)}</td>
                      <td class="pct">${ofGroup(contributors.others.impact)}</td><td class="pct">${ofTotal(contributors.others.impact)}</td>
                    </tr>`}
                </tbody>
              </table>
            </div>`}
        </div>`;
  return html`
    <div class="panel">
      <div class="view-group" role="group" aria-label="Rule set">
        <span class="view-group-label">Rule set</span>${ruleSetSelect}
      </div>
      <${AttributionSwitch} rule=${rule} setRule=${setRule} />
      ${error && html`<div class="error">${error}</div>`}
      ${result && html`
        <${Fold} id="impacts.global.table" title="Table">
          <table class="results" ref=${resizable("rules")}>
            <thead><tr><th>Group <span class="muted">· click to see its processes</span>
              <${ExportMenu} chart=${chartImage(chartRef, option, height)} csv=${exportGroups} name="rules-contributions" /></th>
              <th class="num">${unit}</th><th class="num">Share</th></tr></thead>
            <tbody>${entries.map(([n, v]) => html`
              <tr class="clickable ${n === group ? "selected" : ""}" onClick=${() => choose(n)}>
                <td>${n === group ? "▾" : "▸"} ${colorModeOf(view) === "group" && html`<span class="swatch" style=${{ background: colorOfGroup(n) }}></span>`}${n}${n in flowGroups && html` <span class="tag-chip">flows</span>`}</td>
                <td class="num">${fmt(v)}</td><td class="num">${pct(v / total)}</td>
              </tr>`)}
            </tbody>
          </table>
          ${contributorsBlock}
        <//>
        <${Fold} id="impacts.global.chart" title="Chart">
          <${Chart} exportRef=${chartRef} option=${option} height=${height}
            onClick=${(e) => choose(e.componentType === "yAxis" ? e.value : e.name)} />
        <//>`}
    </div>`;
}

// The units of a coverage list that are folded (sections of the list), kept between processes in ``foldedUnits``
function useFoldedUnits() {
  const [folded, setFolded] = useState(() => { try { return new Set(JSON.parse(loadPreference("foldedUnits", "[]"))); } catch { return new Set(); } });
  const toggle = (u) => {
    const next = toggled(folded, u);
    setFolded(next);
    savePreference("foldedUnits", JSON.stringify([...next]));
  };
  return [(u) => folded.has(u), toggle];
}

// The flows of a coverage list as a list: one section per unit (amounts in different units do not add up), the flows
// under it, with the factor of the reference model. The filter box is the search of the server (``query``): the
// server sends the largest flows of each unit, and finds the others by name and compartment.
function CoverageList({ groups, reference, info, query, setQuery, tools, onFlowInfo, emittersHead }) {
  const use = useContext(TabUseContext);  // a double-click (Enter) on a flow
  const [isFolded, fold] = useFoldedUnits();
  const refUnit = reference != null ? info.methods[reference].unit : "";
  const rows = groups.flatMap((g) => g.items.map((it) => ({ ...it, group: g.unit })));
  const sections = (shown) => groups.map((g) => ({
    key: g.unit, label: quantityLabel(g.unit), items: shown.filter((it) => it.group === g.unit), count: plural(g.count, "flow"),
    more: g.count > g.items.length && `+ ${count(g.count - g.items.length)} more: filter to find them`,
    cells: { amount: html`<td class="num" title="Their total in the inventory">${g.total != null ? fmtAmount(g.total) : ""}</td>`, unit: html`<td class="unit">${unit(g.unit)}</td>`,
      reference: html`<td class=${`num ${g.gaps ? "gap-count" : "muted"}`} title="Flows of this unit with a factor in the reference: likely gaps of the main model">${g.gaps ? plural(g.gaps, "gap") : "–"}</td>` },
  })).filter((section) => section.items.length || !query);
  const target = (it) => ({ flow: it.flow, flows: [it.flow], labels: [it.compartment] });
  return html`<${ListView} columnsKey="coverageColumns" className="coverage-list" noun="flow" rows=${rows} rowKey=${(it) => it.flow} sections=${sections} filter
    query=${query} setQuery=${setQuery} filterLabel="Filter the flows" tools=${tools} isFolded=${isFolded} onFold=${fold}
    match=${(it) => `${it.name} ${it.compartment} ${flowText(it)}`} rowClass=${(it) => (reference != null && it.reference_cf ? "gap" : "")}
    empty=${query ? "No uncharacterised flow matches the filter." : "No flow."}
    onOpen=${onFlowInfo && ((it, e) => { const [x, y] = pointOf(e); onFlowInfo(target(it), { preventDefault() {}, clientX: x, clientY: y }); })}
    onUse=${use && ((it, inTab) => use.flow({ flow: it.flow }, inTab))}
    columns=${[
      { key: "name", label: "Flow", value: flowText, cell: flowCell,
        tip: (it) => `${it.name} · ${it.compartment}` },
      { key: "amount", label: "Amount", kind: "num", format: fmtAmount, title: "Amount in the inventory of the process, its product system included", value: (it) => it.amount },
      { key: "unit", label: "Unit", kind: "unit", width: 60, value: (it) => unit(it.unit) },
      { key: "emitters", label: "Processes", kind: "num", format: String, width: 76, title: emittersHead, value: (it) => it.emitters },
      { key: "methods", label: "Models", kind: "num", format: String, width: 66, title: "Impact models of the project with a factor on it", value: (it) => it.methods },
      ...(reference != null ? [{ key: "reference", label: "Reference", kind: "num", title: `Factor in ${methodLabel(info.methods[reference])}, ${refUnit} per unit of the flow`,
        value: (it) => it.reference_cf || null, tip: (it) => (it.reference_cf ? `${it.reference_cf} ${refUnit}/${unit(it.unit)}` : "No factor in the reference") }] : []),
    ]} />`;
}

// The *Uncharacterised* sub-panel: the flows of the inventory that the main model has no factor for
function UncharacterisedPanel({ info, root, amount, method, chartMethods, onFlowInfo }) {
  const [reference, setReference] = useReferenceMethod(info, chartMethods);
  const ref = reference === method ? null : reference;
  const [text, setText] = useState("");
  const query = useSettled(text.trim());
  const { data: answer, error } = useRequest("/api/flows/uncharacterised",
    { root: root.index, amount, method, ...(ref != null ? { reference: ref } : {}), ...(query ? { query } : {}) });
  // The last answer stays while the next one comes: not one for another method or reference, read as this one's
  const data = answer && answer.method === method && answer.reference === ref ? answer : null;
  const gaps = data?.gaps || 0;
  const exportCsv = () => downloadCsv("uncharacterised-flows.csv",
    ["name", "compartment", "unit", "amount", "processes", "methods", ...(ref != null ? [`factor in ${methodLabel(info.methods[ref])}`] : [])],
    data.units.flatMap((g) => g.items.map((it) => [it.name, it.compartment, it.unit, it.amount, it.emitters, it.methods,
      ...(ref != null ? [it.reference_cf] : [])])),
    [`Flows of the inventory of ${root.name ?? `process ${root.index}`} with no factor in ${methodLabel(info.methods[method])}${data.query ? `, matching "${data.query}"` : ""}`]);
  const tools = html`
    <${ReferenceMenu} info=${info} value=${ref} exclude=${method} choices=${chartMethods} onChange=${setReference} />
    <span style="flex:1"></span>
    ${data?.matched > 0 && html`<button onClick=${exportCsv} title="The flows listed as a CSV file">CSV</button>`}`;
  return html`
    <div class="panel coverage">
      ${error && html`<div class="error">${error}</div>`}
      ${!data && !error && html`<${EmptyState} busy>Reading the inventory…<//>`}
      ${data && html`
        <p class="coverage-summary">
          <b>${data.count}</b> of the ${data.inventory} flows of the inventory have no factor in <i>${methodLabel(info.methods[method])}</i>
          ${ref != null && data.count > 0 && html`; <b class=${gaps ? "gap-count" : ""}>${gaps}</b> of them have one in the reference`}
          ${data.query && html`; <b>${data.matched}</b> match the filter`}
          <${Popover} label="About the uncharacterised flows" text="The elementary flows of this process's whole inventory (its product system included) that the main model gives no factor to: the score leaves them out. Amounts in different units do not add up, so there is one section per unit, the largest amount first. Processes: how many processes of the product system emit it; models: how many impact models of the database characterise it. Compare with: one of the models ticked in the Methods panel; a flow it characterises (highlighted) is likely a gap of the main model. Right-click a flow (or Space) for its window." />
        </p>
        ${data.count === 0 ? html`<${EmptyState}>Every flow of the inventory has a factor in this impact model.<//>`
          : html`<${Fold} id="impacts.missing.table" title="Table">
              <${CoverageList} groups=${data.units} reference=${ref} info=${info} onFlowInfo=${onFlowInfo} query=${text} setQuery=${setText} tools=${tools}
                emittersHead="Processes of the product system emitting it" />
            <//>`}`}
    </div>`;
}

// ---------------------------------------------------------------- elementary flow contribution
// The whole inventory of the process, characterised: which substances make the
// score. Clicking a flow lists the processes emitting it.
function FlowContribution({ info, root, amount, method, onLocate, onInfo, onFlowInfo, rules, setRules }) {
  const use = useContext(TabUseContext);  // a double-click (Enter) on a flow
  // The rows: by substance, by compartment, by subcompartment, alone or together; none: one row per flow
  const defaults = useDefault("impacts.flows", FLOWS_DEFAULT, impactsDefault(FLOWS_DEFAULT));
  const { grouped, cut } = defaults.value;
  const setGrouped = (next) => defaults.setValue((v) => ({ ...v, grouped: next }));
  const setCut = (next) => defaults.setValue((v) => ({ ...v, cut: next }));
  const keys = ["name", "compartment", "subcompartment"].filter((k) => grouped[k]);
  const by = keys.join("+") || "flow";
  const withName = keys.length === 0 || keys.includes("name");
  const things = !keys.length ? "flows" : withName ? "substances" : "groups";
  const [flow, setFlow] = useState(null);
  const contributorsBox = useRef(null);
  const [combined, setCombined] = useCombined(root, "flows", `${method}:${by}`);  // the group rows and merged rows
  const asked = { root: root.index, amount, method, by: "flow", ...(keys.length ? { keys } : {}) };
  const { data: result, error } = useRequest("/api/flows", { ...asked, cut: apiCut(cut) });
  // every row, for those of a group or merged row that the cut-off leaves out
  const every = useRequest("/api/flows", combined.length ? { ...asked, cut: ALL_ROWS } : null);
  useEffect(() => setFlow(null), [root, by]);
  // a merged row chosen that is no longer there (another impact model)
  const made = flow?.combined ? combined.find((c) => c.id === flow.combined.id) : null;
  useEffect(() => { if (flow?.combined && !made) setFlow(null); }, [combined]);
  // A row named by the name display when the grouping has a name (its compartment in grey, in brackets when the rows are
  // grouped by compartment too); without a name in the grouping, ``name`` is a compartment: raw
  const withPlace = withName && (!keys.length || keys.some((k) => k !== "name"));
  const label = (it) => {
    if (!withName) return it.name;
    const n = flowNaming(it);
    return withPlace && it.compartment && n.qual ? `${n.main} (${n.qual})` : n.main;
  };
  const nameCell = (it) => (withName ? flowCell(it) : html`${it.name} <span class="muted">${it.compartment}</span>`);
  // Processes emitting the chosen flow (all its compartments, by substance)
  const { data: contributors, error: contributorsError } = useRequest("/api/flows/contributors",
    flow && { root: root.index, amount, method, flows: flow.flows, cut: { mode: "top", value: 50 } });
  useEffect(() => { contributorsBox.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [flow, !!contributors]);

  const goTo = (c) => onLocate(c.index);
  // Right-click a substance or flow: its window (factors, metadata); a process emitting
  // it: also its exchange of that flow (comment, uncertainty)
  const flowTarget = (it) => ({ flow: it.flows[0], flows: it.flows, labels: it.compartments || [it.compartment] });
  const contributorRows = useContributorRows({ onInfo, goTo, reset: flow, exchange: true });
  const methodUnit = info.methods[method].unit;
  const total = result?.total || 0;
  const ofTotal = (v) => pct(total ? v / total : 0);
  const ofFlow = (v) => pct(contributors?.total ? v / contributors.total : 0);
  const keyOf = (it) => it.flows.join(",");
  const rowKey = rowKeyOf(keyOf);
  const choose = (it) => setFlow(flow && rowKey(flow) === rowKey(it) ? null : it);
  // The processes emitting the chosen flow (or the flows of the merged row chosen): under the table, in its section
  // (``detail`` of ContributionList)
  const flowNamed = flow && (flow.combined ? { main: made?.name ?? flow.name, qual: `merged · ${flow.members.length} rows` }
    : withName ? flowNaming(flow) : { main: flow.name, qual: flow.compartment });
  const amounts = !flow?.combined || !!flow.unit;  // a merged row of several units: their amounts do not add up
  const details = flow && html`
    <div class="contributors" ref=${contributorsBox}>
      <div class="details-head">
        <span class="details-title"><b>${flowNamed.main}</b> <span class="muted">${flowNamed.qual}</span>${contributors
          ? `: ${contributors.count} ${contributors.count === 1 ? "process" : "processes"} · ${fmt(contributors.total)} ${methodUnit} (${ofTotal(contributors.total)})`
          : " …"}</span>
        ${(() => {
          // A substance: all its compartments, by name; a flow: that flow only
          const rule = by === "name" && !flow.combined
            ? { name: flow.name, predicate: { field: "name", op: "eq", value: flow.name }, target: "flows", scope: "*" }
            : { name: flow.combined ? flowNamed.main : `${flow.name} (${flow.compartment})`, predicate: { flows: flow.flows }, target: "flows", scope: "*" };
          const exists = rules.some((r) => r.name === rule.name && r.target === "flows");
          return html`<button disabled=${exists} onClick=${() => setRules([...rules, rule])}
            title="A flow group: in the rule contribution (By rule, in a tab's Impacts panel) it takes these flows from what the process groups leave; in the tree it bundles them under direct emissions">
            ${exists ? "In groups" : "Add as a group"}</button>`;
        })()}
        <button onClick=${() => setFlow(null)} aria-label="Close">×</button>
      </div>
      ${contributorsError && html`<div class="error">${contributorsError}</div>`}
      ${contributors && html`
        <${Popover} text="Processes of the product system emitting it, by their own emissions. Right-click one for its window, double-click to use it in this tab (Ctrl/⌘: a new tab); ⌖ shows it in the tree, (i) its exchange of this flow." label="About the emitters" />
        <div class="contributors-list">
          <table ref=${resizable("flowContributors")}>
            <thead><tr><th>Process</th>${amounts && html`<th class="num">${unit(flow.unit)}</th>`}<th class="num">${methodUnit}</th><th class="pct">of ${flow.combined ? "row" : "flow"}</th><th class="pct">of total</th></tr></thead>
            <tbody>
              ${contributors.contributors.map((c) => html`
                <tr key=${c.index} ...${dragProcess(c.index)} title=${`${c.reference_product} | ${c.name} | ${c.location}`}
                    ...${contributorRows.props(c)}>
                  <td>${processCell(c)}${contributorRows.tools(c)}</td>
                  ${amounts && html`<td class="num">${fmtAmount(c.amount)}</td>`}<td class="num">${fmt(c.impact)}</td>
                  <td class="pct">${ofFlow(c.impact)}</td><td class="pct">${ofTotal(c.impact)}</td>
                </tr>
                ${contributorRows.opened === c.index && html`<${DetailRow} key=${`d:${c.index}`} span=${amounts ? 5 : 4} onClose=${contributorRows.close}>
                  <${FlowExchange} flows=${[c.flow]} activities=${[c.index]} method=${method} /><//>`}`)}
              ${contributors.others.count > 0 && html`
                <tr class="more">
                  <td>+ ${contributors.others.count} more ${contributors.others.count === 1 ? "process" : "processes"}</td>${amounts && html`<td></td>`}
                  <td class="num">${fmt(contributors.others.impact)}</td>
                  <td class="pct">${ofFlow(contributors.others.impact)}</td><td class="pct">${ofTotal(contributors.others.impact)}</td>
                </tr>`}
            </tbody>
          </table>
        </div>`}
    </div>`;

  return html`
    <div class="panel">
      ${(error || every.error) && html`<div class="error">${error || every.error}</div>`}
      ${result && html`
        <${ContributionList} items=${result.items} others=${result.others} total=${total} count=${result.count} what=${things}
          unitLabel=${methodUnit} cut=${cut} setCut=${setCut} defaults=${defaults} exportName="flow-contributions" tableClass="flow-results"
          controls=${html`<div class="view-group" role="group" aria-label="Group by">
            <span class="view-group-label">Group by</span>
            ${[["name", "Substance", "Flows of a substance together"], ["compartment", "Compartment", "By compartment"], ["subcompartment", "Subcompartment", "By subcompartment"]].map(([k, label, hint]) => html`
              <button class=${grouped[k] ? "primary" : ""} aria-pressed=${grouped[k]} title=${hint} onClick=${() => setGrouped({ ...grouped, [k]: !grouped[k] })}>${label}</button>`)}
          </div>`}
          combined=${combined} setCombined=${setCombined} every=${every.data?.total === result.total ? every.data.items : null}
          keyOf=${keyOf} label=${label} chosen=${flow && rowKey(flow)} onChoose=${choose}
          head=${html`${!keys.length ? "Flow" : withName ? "Substance" : keys.join(", ")} <span class="muted">· click for the processes emitting it</span>`}
          name=${nameCell}
          columns=${[{ head: "amount", cell: (it) => (it.unit ? `${fmtAmount(it.amount)} ${unit(it.unit)}` : ""), csv: (it) => it.amount }]}
          onOpen=${(it, e) => { const [x, y] = pointOf(e); onFlowInfo(flowTarget(it), { preventDefault() {}, clientX: x, clientY: y }); }}
          onUse=${use && ((it, inTab) => use.flow(flowTarget(it), inTab))}
          csv=${{ header: ["name", "compartment", "unit"], cells: (it) => [it.name, it.compartment, it.unit] }}
          detail=${details} />`}
    </div>`;
}
