// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The compare window and compare tab (`CompareTab`): its comparison list (the entries: from the open process windows, a search, alternatives; the compared ones and the baseline, `compareStep`), `ComparisonView` and its charts.
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { resizable } from "./column-resize.js";
import { activityOf, request, useGet } from "./api.js";
import { downloadCsv, fmt, fmtAmount, fmtAxis, pct, truncate, unit } from "./format.js";
import { PicksContext, TabUseContext, WindowsContext } from "./state.js";
import { methodLabel, methodRow, nameStamp, processCell, processLabel, processNames } from "./names.js";
import { colorOf, cssVar, PALETTE, paletteStamp } from "./colors.js";
import { cutoffValue, flowRulesOf, frontier, pick, TREE_OPTIONS, withLabels } from "./rows.js";
import { EmptyState, Notice, Popover } from "./overlays.js";
import { ExportMenu, MenuButton } from "./menus.js";
import { baseOption, Chart, Fold, PanelBar, useKeptScroll } from "./controls.js";
import { CompareIcon, PanelIcon } from "./icons.js";
import { ListView, pointOf } from "./list.js";
import { Window, windowKeys } from "./windows.js";
import { ProcessSearch } from "./search.js";
import { preferredStart, preferredView, sameJson } from "./picks.js";
import { compareTitle, newId, processTitleOf } from "./workspace.js";
import { namedGroups, RuleSetSelect } from "./rules.js";
import { AttributionSwitch, apiCut, CutField, LIST_CUTS } from "./impacts.js";

export {
  addEntries, chosenOf, compareAll, compareLabels, compareStep, CompareTab, removeEntries, useTabOpening
};

// ---------------------------------------------------------------- the compare window
// The processes of a **comparison list** side by side: their contribution by group (bars), what makes the difference
// between two of them (waterfall) and every impact model at once (heat map). All three come from /api/compare, computed
// on the matrices: the cut-off, expansion, merges and substitutions of a tree do not enter into it, only the process
// and amount (the *Explore* breakdown is that of the trees).
const COMPARE_PANELS = [["groups", "Compare contributions", "process"], ["difference", "Cascade", "cascade"], ["methods", "Multi indicator matrix", "matrix"]];
// What the bars of the first two panels are split into: the groups (rules and quick rules), the rows of each
// entry's tree (*Explore*), or the elementary flows
const compareColor = (i) => PALETTE[i % PALETTE.length];
const OTHER_GROUP = "other";
const TOTAL_BAR = "Total";  // the one bar of a process with no breakdown
const relative = (value, base) => (base ? (value - base) / Math.abs(base) : value ? null : 0);
const signed = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${fmt(Math.abs(x))}`;
const signedPct = (r) => (r == null ? "n/a" : `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r * 100).toFixed(Math.abs(r) < 0.1 ? 1 : 0)} %`);

// Names of processes side by side (the entries of a comparison list, the process windows: { id, state: { root, amount } }):
// what tells them apart (the place when they share the process, the process when they share the place), with the amount
// when it is not 1; two that would still read the same by their process names, else their databases, else a number.
// ``full`` always has the process and the place; ``common`` is the name they all share, if there is one.
// Each tab named by the process format of the Name display (``processNames``): the main part, the qualifier in brackets
function compareLabels(tabs) {
  const names = tabs.map((t) => processNames(t.state.root));
  const both = (n) => (n.qual ? `${n.main} (${n.qual})` : n.main);
  const sameName = names.length > 1 && names.every((n) => n.main === names[0].main);
  const sameLocation = names.length > 1 && names.every((n) => n.qual === names[0].qual);
  const amountOf = (t) => (t.state.amount !== 1 ? ` × ${fmtAmount(t.state.amount)}` : "");
  const roots = tabs.map((t) => t.state.root);
  // (two processes of the same product and place: a market and a producer, two releases of a database)
  const base = ["name", "database"].reduce((list, field) => list.map((label, i) => {
    const apart = list.some((other, j) => other === label && roots[j][field] !== roots[i][field]);
    return apart && roots[i][field] && !label.includes(roots[i][field]) ? `${label} · ${roots[i][field]}` : label;
  }), tabs.map((t, i) => (sameName && names[i].qual ? names[i].qual : sameLocation && !sameName ? names[i].main : both(names[i])) + amountOf(t)));
  const seen = new Map();
  const numbered = (list, i) => {
    const n = (seen.get(list[i]) || 0) + 1;
    seen.set(list[i], n);
    return list.filter((b) => b === list[i]).length > 1 ? `${list[i]} #${n}` : list[i];
  };
  const short = Object.fromEntries(tabs.map((t, i) => [t.id, numbered(base, i)]));
  const full = Object.fromEntries(tabs.map((t, i) => [t.id, `${both(names[i])}${amountOf(t)}${names[i].main !== roots[i].name ? ` · ${roots[i].name}` : ""}`]));
  return { short, full, common: sameName ? names[0].main : null };
}

// ---------------------------------------------------------------- the comparison list
// The entries of a compare window: { id, win, state }. ``state``: what the entry keeps of a process and its tree, enough
// to compare it by itself: { root (its names and its key), amount, the tree's options, cut-off, expanded rows, own rules
// (those of its tree), the order of its steps, its rule set, pins, moved rows, merges, substitutions, names,
// layout (the build its positions are of) }. ``win``: the process window it came from (its id; null: added by a search
// or from alternatives): while that window is open the entry follows it, and once closed keeps its last state.
function entryState(s) {
  return {
    root: { ...processTitleOf(s.root), code: s.root.code }, amount: s.amount ?? 1, ...pick(s, TREE_OPTIONS),
    cutoff: s.cutoff, cutoffBasis: s.cutoffBasis, expanded: s.expanded || [],
    rules: (s.rules || []).filter((r) => r.scope !== "*"), pinned: s.pinned || [], others: s.others || [],
    merges: s.merges || [], ungrouped: s.ungrouped || [], substitutions: s.substitutions || {}, labels: s.labels || {},
    stepOrder: s.stepOrder || [], ruleSet: s.ruleSet || null,
    layout: s.layout,
  };
}
// The entry of an open process window ``w`` ({ id, state })
const windowEntry = (w) => ({ id: newId("e"), win: w.id, state: entryState(w.state) });
// The entry of a process added by a search or from alternatives: with the view a new process tab starts with
const processEntry = (process, amount, layout) => ({ id: newId("e"), win: null,
  state: entryState({ ...preferredView(false), ...preferredStart(false), root: process, amount, expanded: [String(process.index)], layout }) });
// The state of a compare window as saved (``saved``). One with no list yet (opened by the compare icon of a process
// window, or saved when a compare window compared the open windows: { from, chosen, baseline }, windows by their ids)
// gets the entries of the process windows open now, the compared ones and the baseline kept.
function comparisonOf(saved, windows) {
  if (saved.entries) return saved;
  const { chosen, baseline, ...rest } = saved;
  const entries = windows.map(windowEntry);
  const entryOf = (win) => entries.find((e) => e.win === win)?.id;
  return { ...rest, entries, ...(chosen && { chosen: chosen.map(entryOf).filter(Boolean) }), baseline: entryOf(baseline) };
}
// The entries as the open windows have them now (the same list when nothing changed). A window not yet restored after a
// build (its positions of another ``layout``) says nothing.
function followWindows(entries, windows, layout) {
  let changed = false;
  const next = entries.map((e) => {
    const w = windows.find((x) => x.id === e.win);
    if (!w || w.state.layout !== layout) return e;
    const state = entryState(w.state);
    if (sameJson(state, e.state)) return e;
    changed = true;
    return { ...e, state };
  });
  return changed ? next : entries;
}
// The comparison with the entries ``list`` added (compared), or those of ``ids`` taken out (the baseline taken out:
// the first compared entry is read against)
const addEntries = (compare, list) => ({ ...compare, entries: [...compare.entries, ...list],
  ...(compare.chosen && { chosen: [...compare.chosen, ...list.map((e) => e.id)] }) });
const removeEntries = (compare, ids) => ({ ...compare, entries: compare.entries.filter((e) => !ids.includes(e.id)),
  ...(compare.chosen && { chosen: compare.chosen.filter((id) => !ids.includes(id)) }),
  baseline: ids.includes(compare.baseline) ? undefined : compare.baseline });
// Where the process of an entry (``root``) is in the database built again: by its key among those of its name and
// location, else the same product there; null: it is not in it any more
async function locateEntry(root, info) {
  const same = (p) => p.name === root.name && p.location === root.location
    && (!root.reference_product || p.reference_product === root.reference_product);
  const exact = (p) => !!root.code && p.database === root.database && p.code === root.code;
  if (root.index < info.activities) {
    const there = await request(`/api/activity/${root.index}`);
    if (exact(there) || (!root.code && same(there))) return there;
  }
  const { results } = await request("/api/search", { text: "", predicate: { all: [
    { field: "name", op: "eq", value: root.name }, { field: "location", op: "eq", value: root.location }] }, limit: 100 });
  return results.find(exact) || results.find((p) => same(p) && p.database === root.database) || results.find(same) || null;
}
// The state of an entry saved with another build of the database, found again in this one (null: not found). Its tree's
// rows are positions: expansions, pins, moved rows, merges, names and rules of the tree are dropped, as a tab drops them.
async function relocate(state, info) {
  const found = await locateEntry(state.root, info);
  if (!found) return null;
  const root = { ...processTitleOf(found), code: found.code };
  if (!state.layout && found.index === state.root.index) return { ...state, root, layout: info.layout };
  return { ...state, root, expanded: [String(found.index)], rules: [], pinned: [], others: [], merges: [], ungrouped: [],
    substitutions: {}, labels: {}, layout: info.layout };
}

// The tree of an entry, as /api/rows is asked for it, as Explore shows it (the method is the comparison's; the rule set
// is the entry's own)
const treeBody = (s, picks, method) => {
  const shared = picks.rulesOf(s.ruleSet), own = s.rules || [];
  return {
    root: [s.root.index], amount: s.amount, expanded: s.expanded || [], rules: [...(s.groupByRules === false ? [] : shared), ...own, ...flowRulesOf(s)],
    steps: s.stepOrder || [], group_flows: s.groupFlows !== false, cutoff: cutoffValue(s.cutoff, s.cutoffBasis),
    cutoff_basis: s.cutoffBasis || "parent", method, methods: [], pinned: s.pinned || [], others: s.others || [], merges: s.merges || [],
    ungrouped: s.ungrouped || [], substitutions: s.substitutions || {}, group_products: !!s.groupProducts, collapse_singletons: !!s.collapseSingletons,
    colour_rules: [...shared, ...own],
    attribution: "first_match",
  };
};

// A bar of an entry's tree: what it stands for (the same in every entry, so that bars line up) and its name. A process
// counts wherever it is in the tree; its direct emissions, flows and others row go with it. The process of each entry is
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

// The bars (frontier) of each entry's tree, aligned by what they stand for: the entries of /api/compare with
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

// The breakdown of the bars: by rules, by flows, or by processes (the rows of each entry's tree, or what each process
// contributes by its own emissions). One at a time.
function CompareBasis({ basis, setBasis, cut, setCut, none }) {
  return html`
    <div class="view-group" role="group" aria-label="Breakdown">
      <span class="view-group-label">Breakdown</span>
      <span class="segmented">
        ${[...(none ? [["none", "None", "Total only"]] : []), ["groups", "By rule", "By rule"], ["flows", "By flow", "By elementary flow"],
          ["tree", "Explore", "Rows of each process's tree: as its open window shows it, else as the list keeps it"], ["activities", "Each content", "Own emissions and each input, first tier only"]].map(([k, label, hint]) => html`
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
      <select value=${target} onChange=${(e) => setTarget(Number(e.target.value))} aria-label="Compared with the baseline" title="The process read against the baseline">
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
    <table class="results compare-table" ref=${resizable("compare.cascade")}>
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

// The entries compared (``compare.chosen``, all by default) and the baseline (``compare.baseline``, the first by
// default): of any comparison list (processes, flows, impact models)
function chosenOf(tabs, compare) {
  const chosen = (compare.chosen || tabs.map((t) => t.id)).map((id) => tabs.find((t) => t.id === id)).filter(Boolean);
  return { chosen, baseline: chosen.find((t) => t.id === compare.baseline) || chosen[0] };
}
// …with the names of its processes
function compareSelection(tabs, compare) {
  const { short: labels, full: fullLabels, common } = compareLabels(tabs);
  return { labels, fullLabels, common, ...chosenOf(tabs, compare) };
}

// The compare selection's next step for process window ``id``, as the method boxes of the Methods panel: not compared
// → ✓ compared → ★ the baseline (the one before stays compared) → not compared, the first other compared one becoming
// the baseline. The baseline alone cannot be unticked. Returns the patch of ``compare`` ({ chosen, baseline }).
function compareStep(tabs, compare, id) {
  const { chosen, baseline } = chosenOf(tabs, compare);
  const ids = chosen.map((t) => t.id);
  if (!ids.includes(id)) return { chosen: [...ids, id], baseline: baseline?.id ?? id };
  if (baseline?.id !== id) return { chosen: ids, baseline: id };
  const others = tabs.filter((t) => t.id !== id && ids.includes(t.id));
  return others.length ? { chosen: others.map((t) => t.id), baseline: others[0].id } : {};
}
// The compare selection with all the process windows ``ids`` compared (``on``) or none of them; the baseline stays compared when
// it is the last one (the selection is never empty)
function compareAll(tabs, compare, ids, on) {
  const { chosen, baseline } = chosenOf(tabs, compare);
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

// The **comparison list**, above the panels: the entries, each with its mark; the box of the column's header ticks them
// all. A right-click opens the process's window; its buttons list its alternatives (``altOf``) and take it out.
// ``missing``: the ids of the entries whose process is not in the database any more; ``windows``: the process windows open
function ComparisonList({ entries, missing, windows, compare, setCompare, altOf, setAltOf, openProcess }) {
  const use = useContext(TabUseContext);  // a double-click (Enter): the process in a new tab
  const usable = entries.filter((e) => !missing.has(e.id));
  const { chosen, baseline } = compareSelection(usable, compare);
  const { short: labels, full: fullLabels, common } = compareLabels(entries);
  const set = (patch) => setCompare((c) => ({ ...c, ...patch }));
  const mark = {
    kind: "cycle",
    state: (e) => (missing.has(e.id) ? null : e === baseline ? "main" : chosen.includes(e) ? "ticked" : "off"),
    step: (e) => set(compareStep(usable, compare, e.id)),
    setAll: (list, on) => set(compareAll(usable, compare, list.map((e) => e.id), on)),
    title: (e) => (e === baseline && chosen.length < 2 ? COMPARE_TITLES.alone : COMPARE_TITLES[mark.state(e)]),
    label: (e) => `${labels[e.id]}: ${{ off: "not compared", ticked: "compared", main: "the baseline" }[mark.state(e)]}`,
  };
  const followed = (e) => windows.some((w) => w.id === e.win);
  const press = (run) => ({ onClick: (event) => { event.stopPropagation(); run(); }, onDblClick: (event) => event.stopPropagation() });
  const remove = (e) => { if (altOf === e.id) setAltOf(null); setCompare((c) => removeEntries(c, [e.id])); };
  return html`
    <${Fold} id="compare.list" title="Comparison list" count=${`${chosen.length} of ${entries.length} compared`}>
      <${ListView} className="compare-list" noun="process" rows=${entries} rowKey=${(e) => e.id} mark=${mark} selectable=${false}
        empty="The comparison list is empty." filterLabel="Filter the processes" match=${(e) => fullLabels[e.id]}
        onOpen=${(e, event) => !missing.has(e.id) && openProcess(e.state.root.index, event)}
        onUse=${use && ((e) => !missing.has(e.id) && use.process(e.state.root.index, true))}
        hint="The mark: compared (✓), the baseline (★) or not compared (x steps it) · Right-click or Space: the process's window · Double-click or Enter: in a new tab"
        rowClass=${(e) => `compare-row ${chosen.includes(e) ? "" : "off"}`}
        columns=${[
          { key: "name", label: common ? `Process · ${common}` : "Process", sort: false, value: (e) => labels[e.id], tip: (e) => fullLabels[e.id],
            cell: (e) => html`<span class="dot" style=${{ background: compareColor(entries.indexOf(e)) }}></span>${labels[e.id]}${missing.has(e.id)
              ? html` <span class="tag-chip no-match" title="Not found since the database was built again: it is not compared">not in this database</span>`
              : followed(e) && html` <span class="tag-chip" title="It follows its window while that is open (process, amount, tree); closing the window keeps it as it was last">open window</span>`}` },
          { key: "actions", label: "", kind: "actions", sort: false, width: 62, value: () => "", cell: (e) => html`
            ${!missing.has(e.id) && html`<button class=${`row-alternatives ${altOf === e.id ? "active" : ""}`} aria-pressed=${altOf === e.id}
              ...${press(() => setAltOf(altOf === e.id ? null : e.id))} aria-label=${`Alternatives of ${labels[e.id]}`}
              title="Alternatives: other processes of its product, to add to the list"><${PanelIcon} name="alternatives" /></button>`}
            <button class="remove-entry" ...${press(() => remove(e))} aria-label=${`Remove ${labels[e.id]}`}
              title="Remove it from the comparison list">×</button>` },
        ]} />
    <//>`;
}

// What adds processes to the comparison list: the open process windows not in it (a menu) and a search of all processes
// (``add(entries)``, ``addProcess(search result)``)
function ComparisonAdd({ info, entries, windows, add, addProcess }) {
  const listed = new Set(entries.map((e) => e.win));
  const others = windows.filter((w) => !listed.has(w.id));
  const { full } = compareLabels(windows);
  const items = others.length ? [
    ...others.map((w) => ({ key: w.id, label: full[w.id], title: full[w.id], hint: w.floating ? "floating" : "tab", run: () => add([windowEntry(w)]) })),
    ...(others.length > 1 ? [{ separator: true }, { key: "all", label: `All ${others.length}`, run: () => add(others.map(windowEntry)) }] : []),
  ] : [{ label: windows.length ? "Every open process window is in the list" : "No process window open", disabled: true, run: () => {} }];
  // Enter, and Esc while the results show, are the search's own, not the window's (which would dock or close). Whether
  // they show is read on the way down: the search has closed them by the time the key comes back up.
  const showing = useRef(false);
  const keys = (e) => { if (e.key === "Enter" || (e.key === "Escape" && showing.current)) e.stopPropagation(); };
  return html`
    <div class="compare-add" onKeyDownCapture=${(e) => { showing.current = !!e.currentTarget.querySelector(".search-panel"); }} onKeyDown=${keys}>
      <${MenuButton} label="Open windows ▾" title="Add the processes of open process windows to the comparison list" className="" items=${items} />
      <${ProcessSearch} root=${null} fields=${info.query_fields} onSelect=${addProcess} prompt="Add a process: search by name, product, location…"
        hint="Search all processes; Enter adds the one chosen to the comparison list" />
    </div>`;
}

// The alternatives of an entry (as the *Alternatives* panel of its process: the other processes of its product, in its
// unit, lowest impact first), each with a tick: in the comparison list or not. One added takes the entry's amount.
function ComparisonAlternatives({ info, entry, entries, add, remove, openProcess, onClose }) {
  const use = useContext(TabUseContext);  // a double-click (Enter): the process in a new tab
  const method = useContext(PicksContext).method;
  const [all, setAll] = useState(false);
  const { root, amount } = entry.state;
  const { data, error } = useGet(`/api/activity/${root.index}/alternatives?method=${method}&limit=${all ? 1000 : 50}`);
  const listed = (a) => entries.filter((e) => e.state.layout === info.layout && e.state.root.index === a.index && e.state.amount === amount);
  const mark = {
    kind: "tick",
    state: (a) => (listed(a).length ? "on" : "off"),
    step: (a) => (listed(a).length ? remove(listed(a).map((e) => e.id)) : add([processEntry(a, amount, info.layout)])),
    title: (a) => (listed(a).length ? "In the comparison list: click to remove it" : "Add it to the comparison list"),
    label: (a) => `${processLabel(a)}: ${listed(a).length ? "in the comparison list" : "not in the list"}`,
  };
  const hidden = data ? data.count - data.alternatives.length : 0;
  return html`
    <div class="info-body compare-alternatives">
      <div class="row">
        <span class="compare-alternatives-title" title=${`${root.name} (${root.location})`}>Alternatives of <b>${processLabel(root)}</b></span>
        <span style="flex:1"></span>
        <button class="remove-entry" onClick=${onClose} aria-label="Close the alternatives" title="Close the alternatives">×</button>
      </div>
      ${error ? html`<div class="error">${error}</div>` : !data ? html`<${EmptyState} busy>Reading the alternatives…<//>` : html`
        <${ListView} key=${`${entry.id}-${root.index}`} className="compare-alternative-list" noun="process" rows=${data.alternatives} rowKey=${(a) => a.index}
          mark=${mark} selectable=${false} empty="No other process makes this product in this unit." filterLabel="Filter the alternatives"
          onOpen=${(a, event) => openProcess(a.index, event)} onUse=${use && ((a) => use.process(a.index, true))}
          hint="The tick: in the comparison list · Right-click or Space: the process's window · Double-click or Enter: in a new tab"
          columns=${[
            { key: "name", label: `Processing ${data.product}`, value: processLabel, cell: (a) => processCell(a, "loc-chip"),
              tip: (a) => `${a.name} (${a.location}) · ${a.database}` },
            { key: "per_unit", label: "Impact", kind: "num", title: `${info.methods[method].unit} per ${unit(data.unit)}, the whole product system included`, value: (a) => a.per_unit },
            { key: "relative", label: "Difference", kind: "num", title: "Its impact against that of the process these are the alternatives of",
              value: (a) => a.relative, cell: (a) => (a.relative == null ? html`<span class="muted">–</span>` : signedPct(a.relative)) },
          ]}
          more=${hidden > 0 && html`+ ${hidden} more${all ? ", not listed" : html` <button class="link" onClick=${() => setAll(true)}>Show all ${data.count}</button>`}`} />`}
    </div>`;
}

// The panels of a compare window: the panel bar, then the panel chosen. ``entries``: the comparison list, ``missing``:
// the ids of those not in the database any more; ``active``: the window is shown (a hidden tab computes and draws
// nothing); ``body``: the ref of the panel, for the keys of the window
function ComparisonView({ info, entries, missing, compare, setCompare, active, body: bodyRef }) {
  const set = (patch) => setCompare((c) => ({ ...c, ...patch }));
  const usable = entries.filter((e) => !missing.has(e.id));
  const { labels, chosen, baseline } = compareSelection(usable, compare);
  const base = Math.max(0, chosen.indexOf(baseline));
  // The method(s) are those of the workspace (the Methods panel); the rule set of By rule is chosen here
  const picks = useContext(PicksContext);
  const method = picks.method;
  const rule = picks.attribution;
  const panel = compare.panel || "groups";

  // The groups of the comparison: those of its rule set (named rules on processes, and on elementary flows as flow
  // groups, as in the Rules contribution); they are changed in the Rules panel
  const rules = picks.rulesOf(compare.ruleSet);
  const { groups, flowGroups, flowOwners, order, ruleOf } = useMemo(() => namedGroups(rules), [rules]);
  // The methods of the heat map: those shown together
  const heatMethods = picks.chartMethods;
  // What the bars are split into: groups, the entries' trees (asked of /api/rows one by one; /api/compare then only gives
  // the totals) or elementary flows
  const basis = panel !== "groups" && compare.basis === "none" ? "groups" : compare.basis || "groups";
  const cut = compare.cut?.mode in LIST_CUTS ? compare.cut : { mode: "top", value: compare.limit || 15 };
  const noBreakdown = basis === "none";
  const body = { entries: chosen.map((t) => ({ root: t.state.root.index, amount: t.state.amount })), method, methods: heatMethods, rule,
    basis: basis === "flows" ? "flows" : basis === "activities" ? "activities" : "groups", cut: apiCut(cut), groups: basis === "groups" ? groups : {}, flow_groups: basis === "groups" ? flowGroups : {}, flow_owners: basis === "groups" ? flowOwners : {},
    order: basis === "groups" ? order : [] };
  const trees = basis === "tree" ? chosen.map((t) => treeBody(t.state, picks, method)) : null;
  // (the names given to the rows of a tree are no part of what is asked, but of what is shown)
  const key = JSON.stringify([body, trees, trees && chosen.map((t) => t.state.labels || {})]);
  // An entry saved with another layout of the database (it was built again) has its positions to be found again
  // (``CompareTab``): nothing is asked until then
  const pending = chosen.some((t) => t.state.layout !== info.layout);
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
  // The same results while nothing they show changed: the page is drawn again at each change of a window
  const drawnAs = JSON.stringify(chosen.map((t) => [t.id, labels[t.id], entries.indexOf(t)]));
  const results = useMemo(() => (ready ? chosen.map((t, i) => ({ id: t.id, label: labels[t.id], color: compareColor(entries.indexOf(t)), ...ready[i] })) : null),
    [data, key, noBreakdown, drawnAs, paletteStamp, cssVar("--text")]);  // (its charts take the colours of the theme)
  const names = useMemo(() => {
    if (!results) return [];
    const all = [...new Set(results.flatMap((r) => Object.keys(r.groups)))].filter((g) => g !== OTHER_GROUP);
    const size = (g) => results.reduce((s, r) => s + Math.abs(r.groups[g] || 0), 0);
    const present = results.some((r) => OTHER_GROUP in r.groups);
    return [...all.sort((a, b) => size(b) - size(a)), ...(present ? [OTHER_GROUP] : [])];
  }, [results]);

  // A bar has the colour of its rule: a group of the rules, a row of an entry's tree (or of the row above it) that a rule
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
      ${!active ? null : usable.length < 2 ? html`<${EmptyState}>
          ${usable.length ? "Add a second process to compare" : "Add at least two processes to compare"}: from the open process
          windows or the search above${usable.length ? html`, or from the alternatives (<${PanelIcon} name="alternatives" />) of the process in the list` : ""}.
        <//>` : html`
        ${(units.length > 1 || (substituted.length > 0 && basis !== "tree")) && html`<div class="compare-info">
          ${units.length > 1 && html`<p class="warning">The processes are in ${units.join(", ")}: compare them only if they deliver an equivalent function.</p>`}
          ${substituted.length > 0 && basis !== "tree" && html`<p class="warning">Substitutions made in ${substituted.map((t) => labels[t.id]).join(", ")} are not applied here, only in the Explore view.</p>`}
        </div>`}
        ${basis === "groups" && panel !== "methods" && html`<div class="view-group" role="group" aria-label="Rules of the comparison">
          <span class="view-group-label">Rule set</span><${RuleSetSelect} picks=${picks} value=${compare.ruleSet} onChange=${(ruleSet) => set({ ruleSet })} />
          <${AttributionSwitch} rule=${rule} setRule=${picks.setAttribution} />
        </div>`}
        ${chosen.length < 2 ? html`<${EmptyState}>Tick at least two processes to compare.<//>`
          : error ? html`<div class="error">${error}</div>`
          : !results ? html`<${EmptyState} busy>${pending ? "Finding the processes again…" : "Computing…"}<//>`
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
// what adds processes, the comparison list, then its panels. It has no tree and is not compared itself. Floating, it
// docks (the icon of its header, Ctrl/⌘+Enter, or dragged by its header to a tab bar or the edge of a pane:
// ``onDock``). ``id``: its tab's; ``windows``: the process windows open; ``of``: the process it is named after
function CompareWindow({ id, target, win, docked, info, entries, missing, windows, compare, setCompare, active, of, onClose, onBack, onDock }) {
  const picks = useContext(PicksContext);
  const workspace = useContext(WindowsContext);
  const body = useRef(null);
  const usable = entries.filter((e) => !missing.has(e.id));
  const { chosen } = compareSelection(usable, compare);
  const [altOf, setAltOf] = useState(null);  // the entry whose alternatives are listed
  const source = usable.find((e) => e.id === altOf && e.state.layout === info.layout) || null;
  const [notice, setNotice] = useState(null);
  const add = (list) => { setNotice(null); setCompare((c) => addEntries(c, list)); };
  const remove = (ids) => setCompare((c) => removeEntries(c, ids));
  // A process found by the search: added, with the default view; one the list has already (that amount) is compared
  const addProcess = (found) => {
    const there = usable.find((e) => e.state.root.index === found.index && e.state.amount === 1);
    if (!there) { add([processEntry(found, 1, info.layout)]); return; }
    if (!chosen.includes(there)) setCompare((c) => ({ ...c, ...compareStep(usable, c, there.id) }));
    setNotice(`${processLabel(found)} is in the comparison list already.`);
  };
  const openProcess = (index, event) => { const [x, y] = pointOf(event); workspace.open({ index, row: null, x, y }, id); };
  const keys = windowKeys({ tabs: COMPARE_PANELS.map(([panel]) => ({ id: panel })), shown: compare.panel || "groups",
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
        subtitle: `${chosen.length} of ${entries.length} ${entries.length === 1 ? "process" : "processes"} compared${method ? ` · ${methodLabel(method)}` : ""}` }}>
      ${active && html`<${ComparisonAdd} info=${info} entries=${entries} windows=${windows} add=${add} addProcess=${addProcess} />`}
      ${notice && html`<${Notice} place="tree" message=${notice} onDismiss=${() => setNotice(null)} />`}
      ${active && source && html`<${ComparisonAlternatives} info=${info} entry=${source} entries=${usable}
        add=${add} remove=${remove} openProcess=${openProcess} onClose=${() => setAltOf(null)} />`}
      <div class="info-body compare-with">${active && html`<${ComparisonList} entries=${entries} missing=${missing} windows=${windows} compare=${compare}
        setCompare=${setCompare} altOf=${altOf} setAltOf=${setAltOf} openProcess=${openProcess} />`}</div>
      <${ComparisonView} info=${info} entries=${entries} missing=${missing} compare=${compare} setCompare=${setCompare} active=${active} body=${body} />
    <//>`;
}

// What a double-click (Enter) on a row does in a window that shows no tree (a compare window): a process, a flow or an
// impact model in a new tab, from ``id``'s pane (``onOpenTab(from, root)``); null without a way to open tabs
function useTabOpening(id, onOpenTab) {
  const method = useContext(PicksContext).method;
  if (!onOpenTab) return null;
  return {
    process: (index) => activityOf(index, method).then((found) => onOpenTab(id, found)).catch(() => {}),
    flow: (target) => onOpenTab(id, target),
    model: (m) => onOpenTab(id, { model: { method: m } }),
  };
}
// A compare window with its state, as a tab or floating. Its state: { compare: { from, entries, chosen, baseline, panel,
// basis, cut, mode, target, sorted } }: ``entries`` the comparison list (its own: opening or closing a process window
// changes none), ``chosen`` the compared entries (their ids; none: all) and ``baseline``; ``from``: the process window
// whose compare icon opened it. ``tabs``: the process windows open ({ id, state, floating }). Its title: { compare:
// true, name, process: the baseline's } (the status bar shows "Compare · ‹process›"). The *Methods* panel opens the
// impact model window of the window in focus: a compare window answers too.
function CompareTab({ id, info, initial, visible, onSave, onTitle, onOpenTab, tabs, float }) {
  const windows = useContext(WindowsContext);
  const [compare, setCompare] = useState(() => comparisonOf(initial?.state?.compare || initial?.compare || {}, tabs));
  // The entries of an open window follow it, and keep what it showed last once it is closed
  const entries = followWindows(compare.entries, tabs, info.layout);
  useEffect(() => {
    if (entries !== compare.entries) setCompare((c) => ({ ...c, entries: followWindows(c.entries, tabs, info.layout) }));
  });
  useEffect(() => onSave(id, { compare }), [compare]);
  // Entries saved with another build of the database are found in this one again
  const stale = entries.filter((e) => e.state.layout !== info.layout);
  const [lost, setLost] = useState(() => new Set());  // the ids of those not found
  useEffect(() => {
    for (const { id: entry, state } of stale) {
      relocate(state, info).then((found) => {
        if (!found) { setLost((s) => new Set([...s, entry])); return; }
        setCompare((c) => ({ ...c, entries: c.entries.map((e) => (e.id === entry && e.state.layout !== info.layout ? { ...e, state: found } : e)) }));
      }).catch(() => { /* asked again at the next change */ });
    }
  }, [info.layout, stale.map((e) => e.id).join()]);
  const missing = new Set(stale.filter((e) => lost.has(e.id)).map((e) => e.id));
  const of = compareSelection(entries.filter((e) => !missing.has(e.id)), compare).baseline?.state.root || null;
  const title = compareTitle(of);
  useEffect(() => onTitle(id, title), [JSON.stringify(title)]);
  const view = useRef(null);
  useKeptScroll(view, visible);  // behind another tab, it keeps where its parts were scrolled
  // A double-click (Enter) on a row of its lists: the process, flow or impact model in a new tab (a compare window shows
  // none of them itself)
  const use = useTabOpening(id, onOpenTab);
  return html`
    <${TabUseContext.Provider} value=${use}>
    <div class="tab-view" ref=${view} style=${{ display: visible ? "" : "none" }}>
      <${CompareWindow} id=${id} docked=${!float} target=${float ? float.target : {}} win=${float?.win} onClose=${float?.onClose} onBack=${float?.onBack}
        onDock=${float?.onDock} info=${info} entries=${entries} missing=${missing} windows=${tabs} compare=${compare} setCompare=${setCompare}
        active=${visible} of=${of} />
    </div>
    <//>`;
}
