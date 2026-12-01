// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The compare window and compare tab (`CompareTab`): *Compare with* (the compared processes and the baseline, `compareStep`), `ComparisonView` and its charts.
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { request } from "./api.js";
import { downloadCsv, fmt, fmtAmount, fmtAxis, pct, truncate, unit } from "./format.js";
import { MODEL_WINDOW_OPENERS, PicksContext, WindowsContext } from "./state.js";
import { methodLabel, methodRow, nameStamp, processLabel, processNames } from "./names.js";
import { colorOf, cssVar, PALETTE, paletteStamp } from "./colors.js";
import { cutoffValue, flowRulesOf, frontier, withLabels } from "./rows.js";
import { EmptyState, Popover } from "./overlays.js";
import { ExportMenu } from "./menus.js";
import { baseOption, Chart, Fold, PanelBar } from "./controls.js";
import { CompareIcon } from "./icons.js";
import { ListView } from "./list.js";
import { Window, windowKeys } from "./windows.js";
import { compareTitle } from "./workspace.js";
import { namedGroups } from "./rules.js";
import { apiCut, CutField, LIST_CUTS } from "./impacts.js";

export {
  compareLabels, CompareTab
};

// ---------------------------------------------------------------- the compare window
// The processes of several process windows (tabs and floating) side by side: their contribution by group (bars), what
// makes the difference between two of them (waterfall) and every impact category at once (heat
// map). All three come from /api/compare, computed on the matrices: the cut-off, expansion,
// merges and substitutions of a tab do not enter into it, only its process and amount.
const COMPARE_PANELS = [["groups", "Compare contributions", "process"], ["difference", "Cascade", "cascade"], ["methods", "Multi indicator matrix", "matrix"]];
// What the bars of the first two panels are split into: the groups (rules and quick rules), the rows of each
// tab's displayed tree (*Explore*), or the elementary flows
const compareColor = (i) => PALETTE[i % PALETTE.length];
const OTHER_GROUP = "other";
const TOTAL_BAR = "Total";  // the one bar of a tab with no breakdown
const relative = (value, base) => (base ? (value - base) / Math.abs(base) : value ? null : 0);
const signed = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${fmt(Math.abs(x))}`;
const signedPct = (r) => (r == null ? "n/a" : `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r * 100).toFixed(Math.abs(r) < 0.1 ? 1 : 0)} %`);

// Names of the compared tabs: what tells them apart (the place when they share the process, the
// process when they share the place), with the amount when it is not 1, and a number when two tabs
// would still read the same. ``full`` always has the process and the place; ``common`` is the name
// every tab shares, if there is one.
// Each tab named by the process format of the Name display (``processNames``): the main part, the qualifier in brackets
function compareLabels(tabs) {
  const names = tabs.map((t) => processNames(t.state.root));
  const both = (n) => (n.qual ? `${n.main} (${n.qual})` : n.main);
  const sameName = names.length > 1 && names.every((n) => n.main === names[0].main);
  const sameLocation = names.length > 1 && names.every((n) => n.qual === names[0].qual);
  const amountOf = (t) => (t.state.amount !== 1 ? ` × ${fmtAmount(t.state.amount)}` : "");
  const base = tabs.map((t, i) => (sameName && names[i].qual ? names[i].qual : sameLocation && !sameName ? names[i].main : both(names[i])) + amountOf(t));
  const seen = new Map();
  const numbered = (list, i) => {
    const n = (seen.get(list[i]) || 0) + 1;
    seen.set(list[i], n);
    return list.filter((b) => b === list[i]).length > 1 ? `${list[i]} #${n}` : list[i];
  };
  const short = Object.fromEntries(tabs.map((t, i) => [t.id, numbered(base, i)]));
  const roots = tabs.map((t) => t.state.root);
  const full = Object.fromEntries(tabs.map((t, i) => [t.id, `${both(names[i])}${amountOf(t)}${names[i].main !== roots[i].name ? ` · ${roots[i].name}` : ""}`]));
  return { short, full, common: sameName ? names[0].main : null };
}

// The tree a tab displays, as /api/rows is asked for it (the method is the comparison's)
const treeBody = (s, method, attribution) => ({
  root: [s.root.index], amount: s.amount, expanded: s.expanded || [], rules: [...(s.groupByRules === false ? [] : s.rules || []), ...flowRulesOf(s)], cutoff: cutoffValue(s.cutoff, s.cutoffBasis),
  cutoff_basis: s.cutoffBasis || "parent", method, methods: s.chartMethods || [], pinned: s.pinned || [], others: s.others || [], merges: s.merges || [],
  ungrouped: s.ungrouped || [], substitutions: s.substitutions || {}, group_products: !!s.groupProducts, collapse_singletons: !!s.collapseSingletons,
  colour_rules: s.rules || [],
  attribution,
});

// A bar of a tab's tree: what it stands for (the same in every tab, so that bars line up) and its name. A process counts
// wherever it is in the tree; its direct emissions, flows and others row go with it. The process of each tab is
// one and the same thing, whatever process it is: that is what is compared.
function segmentOf(r, byId, rootIndex) {
  const parent = byId.get(r.parent);
  const ref = (meta) => (meta?.index === rootIndex ? "root" : `p${meta?.index}`);
  const named = (meta) => (meta ? (meta.index === rootIndex ? "the process" : `${meta.name} (${meta.location})`) : "?");
  const [parentKey, parentName] = parent ? segmentOf(parent, byId, rootIndex) : ["", ""];
  switch (r.kind) {
    case "process": return [ref(r.meta), r.custom || named(r.meta)];
    case "direct": return [r.meta ? `d${ref(r.meta)}` : `d@${parentKey}`, `direct: ${r.meta ? named(r.meta) : parentName}`];
    case "flow": return [`f${r.flow.index}@${parentKey}`, `${r.custom || r.label} · ${parentName}`];
    case "others": return [`r@${parentKey}`, `others under ${parentName}`];
    default: return [`${r.kind}:${r.label}`, r.custom || r.label];  // group, merged
  }
}

// The bars (frontier) of each tab's displayed tree, aligned by what they stand for: the entries of /api/compare with
// ``groups`` and ``total`` replaced
function treeEntries(entries, rowsOf, roots) {
  const perTab = rowsOf.map((rows, i) => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const parts = new Map();
    for (const r of frontier(rows)) {
      const [key, label] = segmentOf(r, byId, roots[i]);
      let ruled = r;
      while (ruled && !ruled.rule) ruled = byId.get(ruled.parent);
      parts.set(key, { label, impact: (parts.get(key)?.impact || 0) + r.impacts[0], rule: parts.get(key)?.rule ?? ruled?.rule });
    }
    return parts;
  });
  const names = new Map(), taken = new Set();
  for (const parts of perTab) {
    for (const [key, { label }] of parts) {
      if (names.has(key)) continue;
      let name = label, n = 2;
      while (taken.has(name)) name = `${label} #${n++}`;
      names.set(key, name);
      taken.add(name);
    }
  }
  return entries.map((e, i) => {
    const groups = {}, rules = {};
    for (const [key, { impact, rule }] of perTab[i]) {
      groups[names.get(key)] = impact;
      if (rule) rules[names.get(key)] = rule;
    }
    return { ...e, groups, rules, total: Object.values(groups).reduce((s, v) => s + v, 0) };
  });
}

// The breakdown of the bars: by rules, by flows, or by processes (the rows of each tab's view, or what each process
// contributes by its own emissions). One at a time.
function CompareBasis({ basis, setBasis, cut, setCut, none }) {
  return html`
    <div class="view-group" role="group" aria-label="Breakdown">
      <span class="view-group-label">Breakdown</span>
      <span class="segmented">
        ${[...(none ? [["none", "None", "Total only"]] : []), ["groups", "By rule", "By rule"], ["flows", "By flow", "By elementary flow"],
          ["tree", "Explore", "Rows of each tab's view"], ["activities", "Each content", "Own emissions and each input, first tier only"]].map(([k, label, hint]) => html`
          <button class=${basis === k ? "primary" : ""} onClick=${() => setBasis(k)} title=${hint}>${label}</button>`)}
      </span>
      ${(basis === "flows" || basis === "activities") && html`<${CutField} cut=${cut} setCut=${setCut} what="bars" />`}
    </div>`;
}

// The steps from one total to another: the first total, what each group adds or removes (largest
// first), the second total. A step floats between the running total before and after it.
function waterfallRows(from, to, names) {
  const scale = Math.max(Math.abs(from.total), Math.abs(to.total));
  const steps = names.map((name) => ({ name, delta: (to.groups[name] || 0) - (from.groups[name] || 0) }))
    .filter((s) => Math.abs(s.delta) > scale * 1e-9)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const total = (r) => ({ name: r.label, lo: Math.min(0, r.total), hi: Math.max(0, r.total), total: r.total, color: r.color });
  const rows = [total(from)];
  let running = from.total;
  for (const s of steps) {
    rows.push({ name: s.name, lo: Math.min(running, running + s.delta), hi: Math.max(running, running + s.delta), delta: s.delta });
    running += s.delta;
  }
  rows.push(total(to));
  return rows;
}

function CompareBars({ results, base, unitLabel, names, groupColor, mode, setMode, basis, setBasis, cut, setCut }) {
  const noun = { none: "Total", groups: "Group", tree: "Row", flows: "Flow", activities: "Content" }[basis];
  const baseTotal = Math.abs(results[base].total);
  const chartRef = useRef(null);
  const value = (r, g) => {
    const v = r.groups[g] || 0;
    if (mode === "baseline") return baseTotal ? (100 * v) / baseTotal : 0;
    if (mode === "own") return r.total ? (100 * v) / Math.abs(r.total) : 0;
    return v;
  };
  const option = useMemo(() => {
    const o = baseOption();
    o.grid = { ...o.grid, top: 12, bottom: 56, right: 64 };
    o.legend = { type: "scroll", bottom: 0, textStyle: { color: cssVar("--text") } };
    o.yAxis = { ...o.yAxis, type: "category", inverse: true, data: results.map((r) => r.label),
      axisLabel: { color: cssVar("--text"), width: 240, overflow: "truncate" } };
    o.xAxis = { ...o.xAxis, type: "value", name: mode === "absolute" ? unitLabel : "%",
      axisLabel: { color: cssVar("--muted"), formatter: mode === "absolute" ? fmtAxis : (v) => `${v}%` } };
    o.tooltip.formatter = (d) => {
      const r = results[d.dataIndex], v = r.groups[d.seriesName] || 0;
      return `${r.label}<br/>${d.marker}${d.seriesName}: <b>${fmt(v)} ${unitLabel}</b> (${pct(r.total ? v / r.total : 0)} of ${fmt(r.total)})`;
    };
    o.series = names.map((g) => ({ type: "bar", stack: "total", name: g, itemStyle: { color: groupColor(g) }, data: results.map((r) => value(r, g)) }));
    return o;
  }, [results, names, mode, unitLabel]);
  const exportCsv = () => downloadCsv(`comparison-${basis}.csv`, [noun.toLowerCase(), ...results.flatMap((r) => [r.label, `${r.label}: share`])],
    [...names, "total"].map((g) => [g, ...results.flatMap((r) => {
      const v = g === "total" ? r.total : r.groups[g] || 0;
      return [v, r.total ? v / r.total : 0];
    })]), [unitLabel]);
  return html`
    <div class="row">
      <${CompareBasis} none basis=${basis} setBasis=${setBasis} cut=${cut} setCut=${setCut} />
      <span style="flex:1"></span>
      <${ExportMenu} chart=${chartRef} csv=${exportCsv} name="compare-contributions" />
    </div>
    <div class="view-group" role="group" aria-label="Scale">
      <span class="view-group-label">Scale</span>
      <span class="segmented">
        ${[["absolute", unitLabel, "Impact"], ["baseline", "% of baseline", "Share of the baseline"], ["own", "Each 100 %", "Own composition"]].map(([key, label, hint]) => html`
          <button class=${mode === key ? "primary" : ""} title=${hint} onClick=${() => setMode(key)}>${label}</button>`)}
      </span>
    </div>
    <${Chart} exportRef=${chartRef} option=${option} height=${Math.max(200, results.length * 54 + 90)} />
    <table class="results compare-table">
      <thead>
        <tr><th rowspan="2">${noun} <span class="muted">· ${unitLabel}</span></th>
          ${results.map((r) => html`<th class="tab-head" colspan="2" title=${r.label}><span class="dot" style=${{ background: r.color }}></span>${truncate(r.label, 28)}</th>`)}</tr>
        <tr>${results.map(() => html`<th class="num">${unitLabel}</th><th class="num">share</th>`)}</tr>
      </thead>
      <tbody>${names.map((g) => html`
        <tr key=${g}><td><span class="dot" style=${{ background: groupColor(g) }}></span>${g}</td>
          ${results.map((r) => g in r.groups
            ? html`<td class="num">${fmt(r.groups[g])}</td><td class="num muted">${pct(r.total ? r.groups[g] / r.total : 0)}</td>`
            : html`<td class="num muted">–</td><td></td>`)}</tr>`)}
      </tbody>
      <tfoot>
        <tr class="total"><th>Total</th>${results.map((r) => html`<td class="num">${fmt(r.total)}</td><td class="num muted">${r.total ? "100.0%" : ""}</td>`)}</tr>
        <tr><td class="muted">vs baseline</td>${results.map((r, i) => html`<td class="num muted" colspan="2">${i === base ? "baseline" : signedPct(relative(r.total, results[base].total))}</td>`)}</tr>
      </tfoot>
    </table>`;
}

function CompareDifference({ results, base, target, setTarget, unitLabel, names, basis, setBasis, cut, setCut }) {
  const noun = { groups: "Group", tree: "Row", flows: "Flow", activities: "Content" }[basis];
  const from = results[base], to = results[target];
  const chartRef = useRef(null);
  const rows = useMemo(() => waterfallRows(from, to, names), [from, to, names]);
  // A small difference is invisible against two totals drawn from zero: the axis zooms on the steps (the totals are cut)
  const steps = rows.slice(1, -1);
  const zoomed = steps.length > 0 && Math.abs(to.total - from.total) < 0.25 * Math.max(Math.abs(from.total), Math.abs(to.total));
  const option = useMemo(() => {
    const o = baseOption();
    const muted = cssVar("--muted"), up = cssVar("--bar-negative"), down = cssVar("--bar");
    o.grid = { ...o.grid, top: 12, bottom: 28, right: 90 };
    o.yAxis = { ...o.yAxis, type: "category", inverse: true, data: rows.map((r) => r.name),
      axisLabel: { color: cssVar("--text"), width: 240, overflow: "truncate" } };
    o.xAxis = { ...o.xAxis, type: "value", name: unitLabel };
    if (zoomed) {
      const lo = Math.min(...steps.map((s) => s.lo)), hi = Math.max(...steps.map((s) => s.hi)), pad = (hi - lo) * 0.3 || Math.abs(hi) * 0.1;
      o.xAxis = { ...o.xAxis, min: lo - pad, max: hi + pad,
        axisLabel: { color: muted, formatter: fmtAxis } };
    }
    o.tooltip.formatter = (d) => {
      const r = rows[d.dataIndex];
      if (r.total !== undefined) return `${r.name}<br/><b>${fmt(r.total)} ${unitLabel}</b>`;
      const change = to.total - from.total;
      return `${r.name}<br/><b>${signed(r.delta)} ${unitLabel}</b>${change ? ` (${pct(r.delta / change)} of the difference)` : ""}`;
    };
    o.series = [{
      type: "custom", encode: { x: [1, 2], y: 0 },
      data: rows.map((r, i) => ({ value: [i, r.lo, r.hi], itemStyle: { color: r.total !== undefined ? muted : r.delta > 0 ? up : down } })),
      renderItem: (params, api) => {
        const r = rows[api.value(0)], area = params.coordSys;
        const a = api.coord([api.value(1), api.value(0)]), b = api.coord([api.value(2), api.value(0)]);
        const height = api.size([0, 1])[1] * 0.6;
        const x = Math.max(Math.min(a[0], b[0]), area.x), end = Math.min(Math.max(a[0], b[0]), area.x + area.width);
        return { type: "group", children: [
          { type: "rect", shape: { x, y: a[1] - height / 2, width: Math.max(end - x, 1), height }, style: api.style() },
          { type: "text", style: { text: r.total !== undefined ? fmt(r.total) : signed(r.delta), x: end + 6, y: a[1], textVerticalAlign: "middle", fill: muted, fontSize: 12 } },
        ] };
      },
    }];
    return o;
  }, [rows, unitLabel, zoomed]);
  const change = to.total - from.total;
  const lead = steps[0];
  const exportCsv = () => downloadCsv("comparison-difference.csv", [noun.toLowerCase(), from.label, to.label, "difference"],
    [...steps.map((s) => [s.name, from.groups[s.name] || 0, to.groups[s.name] || 0, s.delta]), ["total", from.total, to.total, change]], [unitLabel]);
  return html`
    <div class="row">
      <${CompareBasis} basis=${basis} setBasis=${setBasis} cut=${cut} setCut=${setCut} />
      <span style="flex:1"></span>
      <${ExportMenu} chart=${chartRef} csv=${exportCsv} name="cascade" />
    </div>
    ${results.length > 2 && html`<div class="row">
      <select value=${target} onChange=${(e) => setTarget(Number(e.target.value))} aria-label="Compared with the baseline" title="The tab read against the baseline">
        ${results.map((r, i) => i !== base && html`<option value=${i}>${r.label}</option>`)}
      </select>
    </div>`}
    <p class="note">
      <b>${truncate(to.label, 50)}</b> is <b>${signedPct(relative(to.total, from.total))}</b> (${signed(change)} ${unitLabel}) against the baseline${lead
        ? html`; the largest step is <b>${lead.name}</b> (${signed(lead.delta)} ${unitLabel})` : ""}.
      Orange steps add to the score, green ones take away from it.
      ${basis === "groups" && names.length < 2 && " Add groups (left) to see which parts of the product system make the difference."}
    </p>
    <${Chart} exportRef=${chartRef} option=${option} height=${Math.max(200, rows.length * 34 + 60)} />
    <table class="results compare-table">
      <thead><tr><th>${noun}</th><th class="num" title=${from.label}>${truncate(from.label, 24)}</th><th class="num" title=${to.label}>${truncate(to.label, 24)}</th>
        <th class="num">Difference</th><th class="num">Of the total difference</th></tr></thead>
      <tbody>${steps.map((s) => html`
        <tr key=${s.name}><td>${s.name}</td><td class="num">${fmt(from.groups[s.name] || 0)}</td><td class="num">${fmt(to.groups[s.name] || 0)}</td>
          <td class="num">${signed(s.delta)}</td><td class="num muted">${change ? pct(s.delta / change) : ""}</td></tr>`)}
      </tbody>
      <tfoot><tr class="total"><th>Total</th><td class="num">${fmt(from.total)}</td><td class="num">${fmt(to.total)}</td><td class="num">${signed(change)}</td>
        <td class="num muted">${change ? "100.0%" : ""}</td></tr></tfoot>
    </table>`;
}

function CompareMethods({ results, base, info, methods, sorted, setSorted }) {
  const chartRef = useRef(null);
  const rows = useMemo(() => {
    const list = methods.map((k, j) => {
      const changes = results.map((r) => relative(r.totals[j], results[base].totals[j]));
      return { k, j, changes, spread: Math.max(0, ...changes.map((c, i) => (i === base || c == null ? 0 : Math.abs(c)))) };
    });
    return sorted ? [...list].sort((a, b) => b.spread - a.spread) : list;
  }, [results, base, methods, sorted]);
  const option = useMemo(() => {
    const o = baseOption();
    const clip = (c) => (c == null ? 0 : Math.max(-1, Math.min(1, c)));
    o.grid = { left: 8, right: 16, top: 70, bottom: 44, containLabel: true };
    o.xAxis = { type: "category", position: "top", data: results.map((r) => r.label), splitArea: { show: false },
      axisLabel: { color: cssVar("--text"), interval: 0, width: 150, overflow: "truncate" } };
    o.yAxis = { type: "category", inverse: true, data: rows.map((r) => methodRow(info.methods[r.k])),
      axisLabel: { color: cssVar("--text"), width: 320, overflow: "truncate" } };
    o.visualMap = { min: -1, max: 1, calculable: false, orient: "horizontal", left: "center", bottom: 0, itemWidth: 12, itemHeight: 160,
      textStyle: { color: cssVar("--muted") }, formatter: (v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)} %`,
      inRange: { color: [cssVar("--bar"), cssVar("--panel"), cssVar("--bar-negative")] } };
    o.tooltip.formatter = (d) => {
      const [c, y] = d.value, row = rows[y], m = info.methods[row.k];
      const cell = (r, i) => `${i === c ? "<b>" : ""}${truncate(r.label, 40)}: ${fmt(r.totals[row.j])} ${m.unit}${i === base ? " (baseline)" : ` (${signedPct(row.changes[i])})`}${i === c ? "</b>" : ""}`;
      return `${methodLabel(m)}<br/>${results.map(cell).join("<br/>")}`;
    };
    o.series = [{
      type: "heatmap", itemStyle: { borderColor: cssVar("--panel"), borderWidth: 2 },
      data: rows.flatMap((row, y) => results.map((_, c) => [c, y, clip(row.changes[c])])),
      label: { show: true, color: cssVar("--text"), formatter: (d) => (d.value[0] === base ? "baseline" : signedPct(rows[d.value[1]].changes[d.value[0]])) },
    }];
    return o;
  }, [rows, results, base, info, nameStamp]);
  const exportCsv = () => downloadCsv("comparison-methods.csv", ["method", "unit", ...results.flatMap((r) => [r.label, `${r.label}: vs baseline`])],
    rows.map((row) => [methodLabel(info.methods[row.k]), info.methods[row.k].unit,
      ...results.flatMap((r, i) => [r.totals[row.j], i === base ? "" : row.changes[i] ?? ""])]));
  return html`
    <div class="row">
      <label><input type="checkbox" checked=${sorted} onChange=${(e) => setSorted(e.target.checked)} /> Largest difference first</label>
      <span style="flex:1"></span>
      <${ExportMenu} chart=${chartRef} csv=${exportCsv} name="multi-indicator-matrix" />
    </div>
    ${methods.length === 0
      ? html`<${EmptyState}>Tick the methods to show in the <i>Methods</i> panel, by family or one by one.<//>`
      : html`
        <${Popover} text="Each process's score in the chosen impact categories, as a change against the baseline: orange higher, green lower, to ±100 %. Values in the tooltip and the CSV." label="About the heat map" />
        <${Chart} exportRef=${chartRef} option=${option} height=${Math.max(240, rows.length * 28 + 130)} />`}`;
}

// The processes compared (``compare.chosen``, all by default) and the baseline (``compare.baseline``, the first by default)
function compareSelection(tabs, compare) {
  const { short: labels, full: fullLabels, common } = compareLabels(tabs);
  const chosen = (compare.chosen || tabs.map((t) => t.id)).map((id) => tabs.find((t) => t.id === id)).filter(Boolean);
  return { labels, fullLabels, common, chosen, baseline: chosen.find((t) => t.id === compare.baseline) || chosen[0] };
}

// The compare selection's next step for process window ``id``, as the method boxes of the Methods panel: not compared
// → ✓ compared → ★ the baseline (the one before stays compared) → not compared, the first other compared one becoming
// the baseline. The baseline alone cannot be unticked. Returns the patch of ``compare`` ({ chosen, baseline }).
function compareStep(tabs, compare, id) {
  const { chosen, baseline } = compareSelection(tabs, compare);
  const ids = chosen.map((t) => t.id);
  if (!ids.includes(id)) return { chosen: [...ids, id], baseline: baseline?.id ?? id };
  if (baseline?.id !== id) return { chosen: ids, baseline: id };
  const others = tabs.filter((t) => t.id !== id && ids.includes(t.id));
  return others.length ? { chosen: others.map((t) => t.id), baseline: others[0].id } : {};
}
// The compare selection with all the process windows ``ids`` compared (``on``) or none of them; the baseline stays compared when
// it is the last one (the selection is never empty)
function compareAll(tabs, compare, ids, on) {
  const { chosen, baseline } = compareSelection(tabs, compare);
  const now = chosen.map((t) => t.id);
  const next = on ? [...now, ...ids.filter((id) => !now.includes(id))] : now.filter((id) => !ids.includes(id));
  if (!next.length) return baseline ? { chosen: [baseline.id], baseline: baseline.id } : {};
  const order = tabs.map((t) => t.id).filter((id) => next.includes(id));
  return { chosen: order, baseline: next.includes(baseline?.id) ? baseline.id : order[0] };
}
// The cycle mark of a process in *Compare with* (docs/glossary.md, *Mark*): "off", "ticked" (✓ compared) or "main"
// (★ the baseline); the baseline alone cannot be unticked
const COMPARE_TITLES = {
  off: "Not compared: click to compare it",
  ticked: "Compared: click to make it the baseline",
  main: "The baseline, the others are read against it: click to untick it (the first other compared process becomes the baseline)",
  alone: "The baseline, the others are read against it: tick another process to untick this one",
};

// *Compare with*, above the panels: the process windows open (tabs, then floating), each with its mark; the box of the
// column's header ticks them all
function CompareWith({ tabs, compare, setCompare }) {
  const { labels, fullLabels, common, chosen, baseline } = compareSelection(tabs, compare);
  const set = (patch) => setCompare((c) => ({ ...c, ...patch }));
  const mark = {
    kind: "cycle",
    state: (t) => (t === baseline ? "main" : chosen.includes(t) ? "ticked" : "off"),
    step: (t) => set(compareStep(tabs, compare, t.id)),
    setAll: (list, on) => set(compareAll(tabs, compare, list.map((t) => t.id), on)),
    title: (t) => (t === baseline && chosen.length < 2 ? COMPARE_TITLES.alone : COMPARE_TITLES[mark.state(t)]),
    label: (t) => `${labels[t.id]}: ${{ off: "not compared", ticked: "compared", main: "the baseline" }[mark.state(t)]}`,
  };
  return html`
    <${Fold} id="compare.with" title="Compare with" count=${`${chosen.length} of ${tabs.length}`}>
      <${ListView} className="compare-list" noun="process" rows=${tabs} rowKey=${(t) => t.id} mark=${mark} selectable=${false}
        empty="No process window open." filterLabel="Filter the processes" match=${(t) => fullLabels[t.id]}
        hint="The mark: compared (✓), the baseline (★) or not compared (x steps it)" rowClass=${(t) => `compare-row ${chosen.includes(t) ? "" : "off"}`}
        columns=${[{ key: "name", label: common ? `Process · ${common}` : "Process", sort: false, value: (t) => labels[t.id], tip: (t) => fullLabels[t.id],
          cell: (t) => html`<span class="dot" style=${{ background: compareColor(tabs.indexOf(t)) }}></span>${labels[t.id]}${t.floating && html` <span class="muted">floating</span>`}` }]} />
    <//>`;
}

// The panels of a compare window: the panel bar, then the panel chosen. ``active``: the window is shown (a hidden tab
// computes and draws nothing); ``body``: the ref of the panel, for the keys of the window
function ComparisonView({ info, tabs, compare, setCompare, active, body: bodyRef }) {
  const set = (patch) => setCompare((c) => ({ ...c, ...patch }));
  const { labels, chosen, baseline } = compareSelection(tabs, compare);
  const base = Math.max(0, chosen.indexOf(baseline));
  // The method(s) and the group rules are those of the workspace (the Methods and Rules panel)
  const picks = useContext(PicksContext);
  const method = picks.method;
  const rule = picks.attribution;
  const panel = compare.panel || "groups";

  // The groups of the comparison: the rule set of the workspace (named rules on processes, and on elementary flows
  // as flow groups, as in the Rules contribution); they are changed in the Rules panel
  const rules = picks.rules;
  const { groups, flowGroups, flowOwners, order, ruleOf } = useMemo(() => namedGroups(rules), [rules]);
  // The methods of the heat map: those shown together
  const heatMethods = picks.chartMethods;
  // What the bars are split into: groups, the tabs' displayed trees (asked of /api/rows tab by tab; /api/compare then
  // only gives the totals) or elementary flows
  const basis = panel !== "groups" && compare.basis === "none" ? "groups" : compare.basis || "groups";
  const cut = compare.cut?.mode in LIST_CUTS ? compare.cut : { mode: "top", value: compare.limit || 15 };
  const noBreakdown = basis === "none";
  const body = { entries: chosen.map((t) => ({ root: t.state.root.index, amount: t.state.amount })), method, methods: heatMethods, rule,
    basis: basis === "flows" ? "flows" : basis === "activities" ? "activities" : "groups", cut: apiCut(cut), groups: basis === "groups" ? groups : {}, flow_groups: basis === "groups" ? flowGroups : {}, flow_owners: basis === "groups" ? flowOwners : {},
    order: basis === "groups" ? order : [] };
  const trees = basis === "tree" ? chosen.map((t) => treeBody(t.state, method, rule)) : null;
  // (the names given to the rows of a tree are no part of what is asked, but of what is shown)
  const key = JSON.stringify([body, trees, trees && chosen.map((t) => t.state.labels || {})]);
  // A tab saved with another layout of the database (it was built again) has its positions to be found again, which the
  // tab does once it is drawn: nothing is asked until then
  const pending = chosen.some((t) => t.state.layout && t.state.layout !== info.layout);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!active || pending || body.entries.length < 2 || data?.key === key) return;
    let cancelled = false;
    setError(null);
    Promise.all([request("/api/compare", body), trees && Promise.all(trees.map((b, i) => request("/api/rows", b).then((d) => withLabels(d.rows, chosen[i].state.labels || {}))))])
      .then(([d, rows]) => !cancelled && setData({ key, entries: rows ? treeEntries(d.entries, rows, chosen.map((t) => t.state.root.index)) : d.entries }))
      .catch((e) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [key, active, pending]);
  const ready = data?.key === key ? (noBreakdown ? data.entries.map((e) => ({ ...e, groups: { [TOTAL_BAR]: e.total } })) : data.entries) : null;
  // The same results while nothing they show changed: the page is drawn again at each change of a tab
  const drawnAs = JSON.stringify(chosen.map((t) => [t.id, labels[t.id], tabs.indexOf(t)]));
  const results = useMemo(() => (ready ? chosen.map((t, i) => ({ id: t.id, label: labels[t.id], color: compareColor(tabs.indexOf(t)), ...ready[i] })) : null),
    [data, key, noBreakdown, drawnAs, paletteStamp, cssVar("--text")]);  // (its charts take the colours of the theme)
  const names = useMemo(() => {
    if (!results) return [];
    const all = [...new Set(results.flatMap((r) => Object.keys(r.groups)))].filter((g) => g !== OTHER_GROUP);
    const size = (g) => results.reduce((s, r) => s + Math.abs(r.groups[g] || 0), 0);
    const present = results.some((r) => OTHER_GROUP in r.groups);
    return [...all.sort((a, b) => size(b) - size(a)), ...(present ? [OTHER_GROUP] : [])];
  }, [results]);

  // A bar has the colour of its rule: a group of the rules, a row of a tab's tree (or of the row above it) that a rule
  // matches; else one of its own
  const barRules = basis === "groups" ? ruleOf : basis === "tree" ? Object.assign({}, ...(ready || []).map((e) => e.rules || {})) : {};
  const groupColor = (g) => (g === OTHER_GROUP ? cssVar("--muted") : g === TOTAL_BAR && noBreakdown ? cssVar("--bar") : colorOf(barRules[g] ?? g));
  const target = chosen.length > 1 && compare.target !== base && compare.target < chosen.length ? compare.target : base === 0 ? 1 : 0;
  const unitLabel = info.methods[method].unit;
  const units = [...new Set(chosen.map((t) => unit(t.state.root.unit)).filter(Boolean))];
  const substituted = chosen.filter((t) => Object.keys(t.state.substitutions || {}).length);

  return html`
    <${PanelBar} className="compare-bar" label="Panels of the compare window" current=${panel} setCurrent=${(k) => set({ panel: k })}
      panels=${COMPARE_PANELS.map(([id, label, icon]) => ({ id, label, icon }))} />
    <div class="info-body" ref=${bodyRef}>
      ${!active ? null : tabs.length < 2 ? html`<${EmptyState}>
          Comparison needs two process windows. Open another process in a new tab (Ctrl/⌘ + Enter in the search) or in a
          floating window (right-click a process).
        <//>` : html`
        ${(units.length > 1 || (substituted.length > 0 && basis !== "tree")) && html`<div class="compare-info">
          ${units.length > 1 && html`<p class="warning">The processes are in ${units.join(", ")}: compare them only if they deliver an equivalent function.</p>`}
          ${substituted.length > 0 && basis !== "tree" && html`<p class="warning">Substitutions made in ${substituted.map((t) => labels[t.id]).join(", ")} are not applied here, only in the Explore view.</p>`}
        </div>`}
        ${chosen.length < 2 ? html`<${EmptyState}>Tick at least two processes to compare.<//>`
          : error ? html`<div class="error">${error}</div>`
          : !results ? html`<${EmptyState} busy>${pending ? "Finding the processes again (untick one that is no longer in the database)…" : "Computing…"}<//>`
          : panel === "groups" ? html`<${CompareBars} results=${results} base=${base} unitLabel=${unitLabel} names=${names} groupColor=${groupColor}
              mode=${compare.mode || "absolute"} setMode=${(mode) => set({ mode })} basis=${basis} setBasis=${(b) => set({ basis: b })}
              cut=${cut} setCut=${(c) => set({ cut: c })} />`
          : panel === "difference" ? html`<${CompareDifference} results=${results} base=${base} target=${target} setTarget=${(t) => set({ target: t })}
              unitLabel=${unitLabel} names=${names}
              basis=${basis} setBasis=${(b) => set({ basis: b })} cut=${cut} setCut=${(c) => set({ cut: c })} />`
          : html`<${CompareMethods} results=${results} base=${base} info=${info} methods=${heatMethods}
              sorted=${!!compare.sorted} setSorted=${(sorted) => set({ sorted })} />`}`}
    </div>`;
}

// The **compare window**, floating or ``docked`` (a compare tab, ``CompareTab``, which keeps its state, ``compare``):
// *Compare with* above its panels. It has no tree and is not compared itself. Floating, it docks (the icon of its
// header, Ctrl/⌘+Enter, or dragged by its header to a tab bar or the edge of a pane: ``onDock``). ``of``: the process it
// is named after
function CompareWindow({ target, win, docked, info, tabs, compare, setCompare, active, of, onClose, onBack, onDock }) {
  const picks = useContext(PicksContext);
  const body = useRef(null);
  const { chosen } = compareSelection(tabs, compare);
  const keys = windowKeys({ tabs: COMPARE_PANELS.map(([id]) => ({ id })), shown: compare.panel || "groups",
    setTab: (panel) => setCompare((c) => ({ ...c, panel })), body, onClose: docked ? () => {} : onClose,
    toTabs: docked ? () => body.current?.closest(".window")?.querySelector(".panel-bar button.active")?.focus() : undefined });
  const method = info.methods[picks.method];
  return html`
    <${Window} docked=${docked} target=${target} win=${win} label="Compare" className="compare-window" width=${860} onClose=${onClose} onBack=${onBack}
      onDock=${onDock}
      onKeyDown=${(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !docked && onDock) { e.preventDefault(); e.stopPropagation(); onDock(null); return; }
        keys(e);
      }}
      head=${{
        mark: html`<span class="kind-mark compare" title="Compare window: processes side by side"><${CompareIcon} /></span>`,
        name: of ? `Compare · ${processLabel(of)}` : "Compare",
        subtitle: `${chosen.length} of ${tabs.length} ${tabs.length === 1 ? "process" : "processes"} compared${method ? ` · ${methodLabel(method)}` : ""}` }}>
      <div class="info-body compare-with">${active && html`<${CompareWith} tabs=${tabs} compare=${compare} setCompare=${setCompare} />`}</div>
      <${ComparisonView} info=${info} tabs=${tabs} compare=${compare} setCompare=${setCompare} active=${active} body=${body} />
    <//>`;
}

// A compare window with its state, as a tab or floating. Its state: { compare: { from, chosen, baseline, panel, basis,
// cut, mode, target, sorted } }, ``from``: the process window it was opened from (its id), the baseline at first, all
// being compared. ``tabs``: the process windows open ({ id, state, floating }). Its title: { compare: true, name,
// process: that of ``from``, else of the baseline } (the status bar shows "Compare · ‹process›"). The *Methods* panel
// opens the impact model window of the window in focus: a compare window answers too.
function CompareTab({ id, info, initial, visible, onSave, onTitle, tabs, float }) {
  const windows = useContext(WindowsContext);
  const [compare, setCompare] = useState(() => initial?.state?.compare || initial?.compare || {});
  useEffect(() => onSave(id, { compare }), [compare]);
  const of = (tabs.find((t) => t.id === compare.from) || compareSelection(tabs, compare).baseline)?.state.root || null;
  const title = compareTitle(of);
  useEffect(() => onTitle(id, title), [JSON.stringify(title)]);
  MODEL_WINDOW_OPENERS[id] = (category, x, y) => windows.open({ category, x, y }, id);
  return html`
    <div class="tab-view" style=${{ display: visible ? "" : "none" }}>
      <${CompareWindow} docked=${!float} target=${float ? float.target : {}} win=${float?.win} onClose=${float?.onClose} onBack=${float?.onBack}
        onDock=${float?.onDock} info=${info} tabs=${tabs} compare=${compare} setCompare=${setCompare} active=${visible} of=${of} />
    </div>`;
}
