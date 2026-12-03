// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The compare window of elementary flows and of impact models (`ObjectCompareTab`): its comparison list (the compared ones and the baseline, as a compare window of processes), the factors of the models side by side, the information and factors of the flows.
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { request } from "./api.js";
import { downloadCsv, fmt, truncate, unit } from "./format.js";
import { PicksContext, TabUseContext, WindowsContext } from "./state.js";
import { familyKey, flowTitleNames, methodLabel, methodPath, methodTitle } from "./names.js";
import { PALETTE } from "./colors.js";
import { CompareIcon } from "./icons.js";
import { EmptyState, Notice, Popover } from "./overlays.js";
import { MenuButton } from "./menus.js";
import { Fold, PanelBar, useKeptScroll } from "./controls.js";
import { ListView, pointOf } from "./list.js";
import { Window, windowKeys } from "./windows.js";
import { findModels, useFound } from "./search.js";
import { newId } from "./workspace.js";
import { addEntries, chosenOf, compareAll, compareStep, removeEntries, useTabOpening } from "./compare.js";
import { CATEGORY_LIMIT, CATEGORY_ORGANIZE, organizeFlows, UnlinkedFlows } from "./model-window.js";

export {
  ObjectCompareTab, objectCompareTitle
};

// ---------------------------------------------------------------- what is compared
// The two kinds, apart from processes (js/compare.js): the words of the window, what an entry keeps of its flow or
// impact model, its name
const KINDS = {
  flow: { noun: "flow", plural: "flows", title: "Compare window: elementary flows side by side",
    panels: [["factors", "Factors", "factors"], ["information", "Information", "information"]] },
  model: { noun: "model", plural: "impact models", title: "Compare window: impact models side by side",
    panels: [["factors", "Factors", "factors"]] },
};
const colorFor = (i) => PALETTE[i % PALETTE.length];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// What an entry keeps (``state``) of the window it follows: a flow window's state is its flow, an impact model
// window's the index of its method, kept here by its name (a build may change the indices)
function entryState(kind, s, info) {
  if (kind === "model") return { name: info.methods[s.method]?.name || null };
  return { flow: s.flow, name: s.name, place: s.place, unit: s.unit, resource: s.resource, layout: info.layout };
}
const indexOfModel = (info, name) => info.methods.findIndex((m) => same(m.name, name));
// The name of an entry; two that would read the same get a number
function entryLabels(kind, entries, info) {
  const names = entries.map((e) => {
    if (kind === "model") {
      const k = indexOfModel(info, e.state.name);
      return k < 0 ? (e.state.name || []).join(" | ") : methodLabel(info.methods[k]);
    }
    const { main, qual } = flowTitleNames({ name: e.state.name, place: e.state.place });
    return qual ? `${main}, ${qual}` : main;
  });
  const seen = new Map();
  return Object.fromEntries(entries.map((e, i) => {
    const n = (seen.get(names[i]) || 0) + 1;
    seen.set(names[i], n);
    return [e.id, names.filter((x) => x === names[i]).length > 1 ? `${names[i]} #${n}` : names[i]];
  }));
}
const windowEntry = (kind, w, info) => ({ id: newId("e"), win: w.id, state: entryState(kind, w.state, info) });
// A compare window with no list yet starts with the open windows of its kind, the one it was opened from the baseline
function seeded(saved, windows, info) {
  if (saved.entries) return saved;
  const { baseline, ...rest } = saved;
  const entries = windows.map((w) => windowEntry(saved.kind, w, info));
  return { ...rest, entries, baseline: entries.find((e) => e.win === baseline)?.id };
}
// The entries as the open windows have them now (the same list when nothing changed)
function followWindows(kind, entries, windows, info) {
  let changed = false;
  const next = entries.map((e) => {
    const w = windows.find((x) => x.id === e.win);
    if (!w) return e;
    const state = entryState(kind, w.state, info);
    if (kind === "model" && !state.name) return e;
    const held = ({ layout, ...s }) => s;
    if (same(held(state), held(e.state))) return e;
    changed = true;
    return { ...e, state };
  });
  return changed ? next : entries;
}
// The title of a compare window, named after its baseline
const objectCompareTitle = (what, of) => ({ compare: true, name: "Compare", process: null, what, of: of || "" });

// A flow of the list saved with another build of the database, found in this one again (null: it is not in it)
async function relocate(state, info) {
  const there = await request(`/api/flow/${state.flow}`).catch(() => null);
  if (there && there.name === state.name && there.place === state.place && there.unit === state.unit) return { ...state, layout: info.layout };
  const { results } = await request("/api/search", { target: "flows", text: state.name, predicate: null, limit: 100 });
  const found = results.find((f) => f.name === state.name && f.location === state.place && f.unit === state.unit);
  return found ? { ...state, flow: found.index, layout: info.layout } : null;
}

// ---------------------------------------------------------------- what adds to the list
// A search box of flows (the server's) or of impact models (all in ``info``): Enter or a click adds one. Empty, the
// models offered are those of the baseline's impact category (the same impact in another method or version), then all
function FindBox({ kind, info, like, onPick }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const { found } = useFound(kind === "flow" && open ? { target: "flows", text: text.trim(), predicate: null, limit: 60 } : null);
  const category = like == null ? "" : methodPath(info.methods[like]).category.toLowerCase();
  const rows = useMemo(() => {
    if (kind === "flow") {
      return (found?.results || []).map((f) => ({ key: f.index, main: f.name, qual: f.location, value: f }));
    }
    const list = findModels(info.methods, text, null);
    const near = category ? list.filter((i) => methodPath(info.methods[i]).category.toLowerCase() === category) : [];
    return [...near, ...list.filter((i) => !near.includes(i))].filter((i) => i !== like).slice(0, 60)
      .map((i) => ({ key: i, main: methodLabel(info.methods[i]), qual: `${familyKey(info.methods[i])} · ${info.methods[i].unit}`
        + (near.includes(i) ? " · same category" : ""), value: i }));
  }, [kind, found, text, category, like]);
  useEffect(() => setActive(0), [text]);
  useEffect(() => {
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);
  useEffect(() => { box.current?.querySelector(".search-results .active")?.scrollIntoView({ block: "nearest" }); }, [active]);
  const choose = (r) => { setText(""); setOpen(false); box.current?.querySelector("input")?.blur(); onPick(r.value); };
  const keys = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && rows[active]) choose(rows[active]);
    else if (e.key === "Escape") setOpen(false);
  };
  const noun = KINDS[kind].noun;
  return html`
    <div class="fu process-search" ref=${box}>
      <input class="process-search-input" type="search" value=${text} aria-label=${`Add a ${noun}`}
        placeholder=${kind === "flow" ? "Add a flow: search by name, compartment, CAS…" : "Add an impact model: search by method, category, unit…"}
        title=${`Enter adds the ${noun} chosen to the comparison list`}
        onInput=${(e) => { setText(e.target.value); setOpen(true); }} onFocus=${() => setOpen(true)} onClick=${() => setOpen(true)} onKeyDown=${keys} />
      ${open && html`
        <div class="search-panel">
          <div class="search-results" role="listbox">
            ${rows.map((r, i) => html`
              <div key=${r.key} role="option" aria-selected=${i === active} class=${i === active ? "active" : ""}
                onMouseEnter=${() => setActive(i)} onMouseDown=${(e) => e.preventDefault()} onClick=${() => choose(r)}>
                <div><b>${r.main}</b></div><small>${r.qual}</small>
              </div>`)}
            ${!rows.length && html`<div class="search-meta">No ${noun} found.</div>`}
          </div>
        </div>`}
    </div>`;
}

function ObjectAdd({ kind, info, entries, windows, like, add, addFound }) {
  const listed = new Set(entries.map((e) => e.win));
  const others = windows.filter((w) => !listed.has(w.id));
  const names = entryLabels(kind, windows.map((w) => ({ id: w.id, state: entryState(kind, w.state, info) })), info);
  const { noun } = KINDS[kind];
  const items = others.length ? [
    ...others.map((w) => ({ key: w.id, label: truncate(names[w.id], 60), title: names[w.id], hint: w.floating ? "floating" : "tab",
      run: () => add([windowEntry(kind, w, info)]) })),
    ...(others.length > 1 ? [{ separator: true }, { key: "all", label: `All ${others.length}`, run: () => add(others.map((w) => windowEntry(kind, w, info))) }] : []),
  ] : [{ label: windows.length ? `Every open ${noun} window is in the list` : `No ${noun} window open`, disabled: true, run: () => {} }];
  // Enter, and Esc while the results show, are the search's own, not the window's
  const showing = useRef(false);
  const keys = (e) => { if (e.key === "Enter" || (e.key === "Escape" && showing.current)) e.stopPropagation(); };
  return html`
    <div class="compare-add" onKeyDownCapture=${(e) => { showing.current = !!e.currentTarget.querySelector(".search-panel"); }} onKeyDown=${keys}>
      <${MenuButton} label="Open windows ▾" title=${`Add the ${noun}s of open ${noun} windows to the comparison list`} className="" items=${items} />
      <${FindBox} kind=${kind} info=${info} like=${like} onPick=${addFound} />
    </div>`;
}

// ---------------------------------------------------------------- the comparison list
const MARK_TITLES = {
  off: "Not compared: click to compare it",
  ticked: "Compared: click to make it the baseline",
  main: "The baseline, the others are read against it: click to untick it (the first other compared one becomes the baseline)",
  alone: "The baseline, the others are read against it: tick another to untick this one",
};

function ObjectList({ kind, info, entries, missing, windows, compare, setCompare, onWindow }) {
  const use = useContext(TabUseContext);  // a double-click (Enter): the flow or impact model in a new tab
  const usable = entries.filter((e) => !missing.has(e.id));
  const { chosen, baseline } = chosenOf(usable, compare);
  const labels = entryLabels(kind, entries, info);
  const set = (patch) => setCompare((c) => ({ ...c, ...patch }));
  const mark = {
    kind: "cycle",
    state: (e) => (missing.has(e.id) ? null : e === baseline ? "main" : chosen.includes(e) ? "ticked" : "off"),
    step: (e) => set(compareStep(usable, compare, e.id)),
    setAll: (list, on) => set(compareAll(usable, compare, list.map((e) => e.id), on)),
    title: (e) => (e === baseline && chosen.length < 2 ? MARK_TITLES.alone : MARK_TITLES[mark.state(e)]),
    label: (e) => `${labels[e.id]}: ${{ off: "not compared", ticked: "compared", main: "the baseline" }[mark.state(e)]}`,
  };
  const { noun } = KINDS[kind];
  const followed = (e) => windows.some((w) => w.id === e.win);
  const unitOf = (e) => (kind === "flow" ? unit(e.state.unit) : info.methods[indexOfModel(info, e.state.name)]?.unit || "");
  return html`
    <${Fold} id=${`compare.list.${kind}`} title="Comparison list" count=${`${chosen.length} of ${entries.length} compared`}>
      <${ListView} className="compare-list" noun=${noun} rows=${entries} rowKey=${(e) => e.id} mark=${mark} selectable=${false}
        empty="The comparison list is empty." filterLabel=${`Filter the ${noun}s`} match=${(e) => labels[e.id]}
        onOpen=${(e, event) => !missing.has(e.id) && onWindow(e, event)}
        onUse=${use && ((e) => !missing.has(e.id) && (kind === "model" ? use.model(indexOfModel(info, e.state.name)) : use.flow({ flow: e.state.flow })))}
        hint=${`The mark: compared (✓), the baseline (★) or not compared (x steps it) · Right-click or Space: the ${noun}'s window · Double-click or Enter: in a new tab`}
        rowClass=${(e) => `compare-row ${chosen.includes(e) ? "" : "off"}`}
        columns=${[
          { key: "name", label: kind === "flow" ? "Flow" : "Impact model", sort: false, value: (e) => labels[e.id],
            cell: (e) => html`<span class="dot" style=${{ background: colorFor(entries.indexOf(e)) }}></span>${labels[e.id]}${missing.has(e.id)
              ? html` <span class="tag-chip no-match" title="Not found since the database was built again: it is not compared">not in this database</span>`
              : followed(e) && html` <span class="tag-chip" title="It follows its window while that is open; closing the window keeps it as it was last">open window</span>`}` },
          { key: "unit", label: "Unit", kind: "unit", width: 90, sort: false, value: unitOf },
          { key: "actions", label: "", kind: "actions", sort: false, width: 34, value: () => "", cell: (e) => html`
            <button class="remove-entry" onClick=${(event) => { event.stopPropagation(); setCompare((c) => removeEntries(c, [e.id])); }}
              onDblClick=${(event) => event.stopPropagation()} aria-label=${`Remove ${labels[e.id]}`} title="Remove it from the comparison list">×</button>` },
        ]} />
    <//>`;
}

// ---------------------------------------------------------------- impact models side by side
// The flows the baseline or any compared model characterises, from the comparisons two by two (/api/category: the
// baseline against each of the others)
function mergeModels(answers, base, others) {
  const rows = new Map();
  answers.forEach((data, n) => {
    const other = others[n];
    for (const it of data.items) {
      const flow = it.flows[0];
      if (!rows.has(flow)) {
        rows.set(flow, { flow, name: it.name, compartment: it.compartment, top: it.top, sub: it.sub, unit: it.unit,
          location: it.location, emitters: it.emitters, values: {}, ratios: {} });
      }
      const row = rows.get(flow);
      if (it.only !== "b") row.values[base] = it.a.max;
      if (other !== undefined && it.only !== "a") row.values[other] = it.b.max;
      if (other !== undefined && !it.only && it.ratio !== null) row.ratios[other] = it.ratio;
    }
  });
  return [...rows.values()];
}

function useModelFactors(base, others, active) {
  const key = JSON.stringify([base, others]);
  const [state, setState] = useState({});
  useEffect(() => {
    if (!active || base === undefined || !others.length || state.key === key) return;
    let live = true;
    Promise.all(others.map((compare) => request("/api/category", { method: base, compare })))
      .then((answers) => live && setState({ key, answers, rows: mergeModels(answers, base, others) }))
      .catch((e) => live && setState({ key, error: e.message }));
    return () => { live = false; };
  }, [key, active]);
  return state.key === key ? state : {};
}

// ``models``: the compared impact models (indices of ``info.methods``), the baseline first
function ModelFactors({ info, models, colors, compare, setCompare, active, menuRef, onFlow }) {
  const use = useContext(TabUseContext);
  const [base, ...others] = models;
  const { rows, answers, error } = useModelFactors(base, others, active);
  const organize = compare.organize || "";
  const located = !!answers?.[0]?.locations;
  const by = organize === "location" && !located ? "" : organize;
  const [filter, setFilter] = useState("");
  const [outside, setOutside] = useState(false);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const methods = info.methods;
  const two = others.length === 1;
  const a = methods[base];
  const tag = (k) => (k === base ? "ref." : two ? "comp." : `comp. ${others.indexOf(k) + 1}`);
  const shownRows = (rows || []).filter((r) => words.every((w) => `${r.name} ${r.compartment} ${r.location || ""}`.toLowerCase().includes(w)));
  if (menuRef) {
    menuRef.current = !rows ? null : () => downloadCsv(`models-${methodLabel(a).replace(/[^\w-]+/g, "_")}.csv`,
      ["name", "compartment", ...(located ? ["location"] : []), "unit", ...models.map((k) => `factor_${tag(k)}`),
        ...others.map((k) => `ratio_${tag(k)}_ref`), "emitters"],
      shownRows.map((r) => [r.name, r.compartment, ...(located ? [r.location ?? ""] : []), r.unit, ...models.map((k) => r.values[k] ?? ""),
        ...others.map((k) => r.ratios[k] ?? ""), r.emitters]),
      [`# ${models.map((k) => `${tag(k)}: ${methodTitle(methods[k])} (${methods[k].unit})`).join("; ")}`, "# whole database"]);
  }
  const head = (k) => html`<span class="dot" style=${{ background: colors[k] }}></span>${tag(k)}<span class=${`col-unit ${methods[k].unit !== a.unit ? "differs" : ""}`}>${methods[k].unit}</span>`;
  const columns = [
    { key: "flow", label: by === "name" ? "Substance / compartment" : by ? "Section / flow" : "Flow", value: (r) => `${r.name} ${r.compartment}`,
      cell: (r) => (by === "name" ? html`${r.compartment}` : by === "top" ? html`${r.name} <span class="muted">${r.sub || ""}</span>`
        : by === "sub" ? html`${r.name}` : html`${r.name} <span class="muted">${r.compartment}</span>`),
      chip: (r) => (r.location && by !== "location" ? html`<span class="loc-chip" title="Location of the flow">${r.location}</span>` : "") },
    ...models.map((k) => ({ key: `m${k}`, label: head(k), kind: "num", title: `${methodTitle(methods[k])} (${methods[k].unit})`, value: (r) => r.values[k] ?? null })),
    ...others.map((k) => ({ key: `r${k}`, kind: "num", value: (r) => r.ratios[k] ?? null,
      label: html`${tag(k)} / ref.${methods[k].unit !== a.unit && html`<span class="col-unit differs">${methods[k].unit} / ${a.unit}</span>`}`,
      title: `The factor of ${methodTitle(methods[k])} over that of the baseline`,
      cell: (r) => (r.ratios[k] !== undefined ? fmt(r.ratios[k])
        : r.values[base] !== undefined && r.values[k] === undefined ? html`<span class="chip only only-a">only ref.</span>`
        : r.values[base] === undefined && r.values[k] !== undefined ? html`<span class="chip only only-b">only ${tag(k)}</span>` : "") })),
    { key: "unit", label: "Per", kind: "unit", width: 80, title: "The factors are per unit of the flow", value: (r) => `/ ${unit(r.unit)}` },
    { key: "emitters", label: "Emitters", kind: "num", format: String, width: 76, title: "Processes emitting it directly, in the whole database", value: (r) => r.emitters },
  ];
  const range = (list, k) => {
    const v = list.map((r) => r.values[k]).filter((x) => x);
    if (!v.length) return "–";
    const lo = Math.min(...v), hi = Math.max(...v);
    return lo === hi ? fmt(hi) : `${fmt(lo)} … ${fmt(hi)}`;
  };
  const sectionCells = (s) => (by !== "name" ? null : {
    ...Object.fromEntries(models.map((k) => [`m${k}`, html`<td class="num">${range(s.items, k)}</td>`])),
    unit: html`<td class="unit">/ ${unit(s.unit)}</td>` });
  const sides = !answers || !answers[0].unlinked ? [] : [
    { key: "a", tag: "ref.", m: a, data: answers[0].unlinked.a },
    ...others.map((k, n) => ({ key: `b${k}`, tag: tag(k), m: methods[k], data: answers[n].unlinked?.b })),
  ].filter((s) => s.data);
  const units = [...new Set(models.map((k) => methods[k].unit))];
  return html`
    <div class="model-controls">
      <div class="view-group" role="group" aria-label="Organize by">
        <span class="view-group-label">Organize by</span>
        <span class="segmented">
          ${CATEGORY_ORGANIZE.filter(([k]) => k !== "location" || located).map(([k, label, hint]) => html`
            <button class=${by === k ? "primary" : ""} aria-pressed=${by === k} title=${hint} onClick=${() => setCompare((c) => ({ ...c, organize: k }))}>${label}</button>`)}
        </span>
      </div>
      <${Popover} label="About this table" text=${"The flows the compared impact models characterise, in the whole database. ref.: the baseline; comp.: the others; comp. / ref.: the ratio of their factors (in their units). Emitters: the processes emitting (or taking) the flow directly. Factors of the models on flows that are not in the project are under the table. A right-click on a flow (or Space) opens its window, a double-click (or Enter) its flow tab."} />
    </div>
    ${units.length > 1 && html`<div class="compare-info"><p class="warning">The models are in ${units.join(", ")}: their factors are not in the same unit.</p></div>`}
    ${error && html`<div class="error">${error}</div>`}
    ${!rows && !error && html`<${EmptyState} busy>Reading the factors…<//>`}
    ${rows && html`
      <${ListView} key=${`${models.join()}-${by}`} columnsKey="compareModelColumns" noun="flow" filter rows=${rows} columns=${columns} limit=${CATEGORY_LIMIT}
        rowKey=${(r) => r.flow} rowClass=${() => (by ? "in-section" : "")}
        match=${(r) => `${r.name} ${r.compartment} ${r.location || ""}`} query=${filter} setQuery=${setFilter}
        sections=${by ? (list) => organizeFlows(list, by).map((s) => ({ ...s, cells: sectionCells(s) })) : null}
        empty="No flow of the project has a factor in these models."
        onOpen=${(r, e) => onFlow({ flow: r.flow, method: base }, e)} onUse=${use && ((r, inTab) => use.flow({ flow: r.flow }, inTab))} />
      ${sides.length > 0 && html`<${UnlinkedFlows} sides=${sides} open=${outside} setOpen=${setOutside} words=${words} />`}`}`;
}

// ---------------------------------------------------------------- flows side by side
function useFlows(indices, method, active) {
  const key = JSON.stringify([indices, method]);
  const [state, setState] = useState({});
  useEffect(() => {
    if (!active || state.key === key) return;
    let live = true;
    Promise.all(indices.map((i) => request(`/api/flow/${i}?method=${method}`)))
      .then((flows) => live && setState({ key, flows }))
      .catch((e) => live && setState({ key, error: e.message }));
    return () => { live = false; };
  }, [key, active]);
  return state.key === key ? state : {};
}

const flowRows = (flows) => {
  const d = (f) => f.description || {};
  const fields = [...new Set(flows.flatMap((f) => Object.keys(f.fields || {})))];
  const value = (v) => (v === null || v === undefined || v === "" ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
  return [
    ["Name", (f) => f.name], ["CAS number", (f) => d(f).cas], ["Formula", (f) => d(f).formula],
    ["Synonyms", (f) => d(f).synonyms?.join("; ")], ["Compartment", (f) => f.compartment], ["Subcompartment", (f) => f.subcompartment],
    ["Location", (f) => f.location], ["Unit", (f) => f.unit], ["Type", (f) => (f.resource ? "Resource (from nature)" : "Emission (to nature)")],
    ["Comment", (f) => d(f).comment], ...fields.map((name) => [name.replace(/_/g, " "), (f) => f.fields?.[name]]),
    ["Processes", (f) => f.emitters], ["Database id", (f) => f.id],
  ].map(([label, get]) => ({ label, values: flows.map((f) => value(get(f))) })).filter((r) => r.values.some((v) => v !== ""));
};

// ``items``: the compared flows ({ entry, index, label, color }), the baseline first
function FlowCompare({ info, items, panel, active, onFlow, onModel }) {
  const use = useContext(TabUseContext);
  const method = useContext(PicksContext).method;
  const { flows, error } = useFlows(items.map((i) => i.index), method, active);
  if (error) return html`<div class="error">${error}</div>`;
  if (!flows) return html`<${EmptyState} busy>Reading the flows…<//>`;
  // a column is told by what sets its flow apart: of one substance, its compartment
  const oneName = new Set(flows.map((f) => f.name)).size === 1;
  const where = (f) => [f.place, f.location].filter(Boolean).join(" · ");
  const head = (k) => {
    const f = flows[k];
    return html`<span class="dot" style=${{ background: items[k].color }}></span>${k === 0 && html`<span class="role-tag ref">ref.</span> `}${truncate(oneName ? where(f) || f.name : f.name, 26)}
      ${!oneName && html`<span class="col-unit">${truncate(where(f), 26)}</span>`}`;
  };
  if (panel === "information") {
    const rows = flowRows(flows);
    return html`
      <table class="results compare-table compare-information">
        <thead><tr><th></th>${items.map((it, k) => html`<th class="tab-head" title=${it.label}>
          <button class="link" title="Open its window" onClick=${(e) => onFlow({ flow: it.index }, e)}>${head(k)}</button></th>`)}</tr></thead>
        <tbody>${rows.map((r) => {
          const differs = new Set(r.values).size > 1;
          return html`<tr key=${r.label} class=${differs ? "differs" : ""}><th>${r.label}</th>${r.values.map((v) => html`<td>${v || html`<span class="muted">–</span>`}</td>`)}</tr>`;
        })}</tbody>
      </table>
      <p class="note">A line in bold differs from one flow to another.</p>`;
  }
  const methods = [...new Set(flows.flatMap((f) => f.factors.map((x) => x.method)))];
  const units = flows.map((f) => f.unit);
  const oneUnit = new Set(units).size === 1;
  const rows = methods.map((m) => ({ method: m, label: methodTitle(info.methods[m]),
    values: flows.map((f) => f.factors.find((x) => x.method === m)?.cf ?? null) }));
  const ratio = (r, k) => (r.values[k] != null && r.values[0] ? r.values[k] / r.values[0] : null);
  const csv = () => downloadCsv("compare-flows-factors.csv", ["model", "model_unit", ...items.map((it, k) => `${it.label} (/${units[k]})`)],
    rows.map((r) => [r.label, info.methods[r.method].unit, ...r.values.map((v) => v ?? "")]));
  return html`
    ${!oneUnit && html`<div class="compare-info"><p class="warning">The flows are in ${[...new Set(units)].join(", ")}: their factors are per unit of each.</p></div>`}
    <div class="row"><span style="flex:1"></span><button class="link" onClick=${csv}>Export CSV</button></div>
    <${ListView} key=${items.map((i) => i.index).join()} columnsKey="compareFlowFactors" noun="model" rows=${rows} rowKey=${(r) => r.method}
      empty="No impact model of the project characterises these flows." match=${(r) => r.label} filterLabel="Filter the models"
      onOpen=${(r, e) => onModel(r.method, e)} onUse=${use && ((r, inTab) => use.model(r.method, inTab))}
      columns=${[
        { key: "method", label: "Model", value: (r) => r.label, tip: (r) => `${info.methods[r.method].name.join(" | ")} [${info.methods[r.method].unit}]` },
        { key: "unit", label: "Unit", kind: "unit", width: 130, value: (r) => (oneUnit ? `${info.methods[r.method].unit} / ${unit(units[0])}` : info.methods[r.method].unit) },
        ...items.map((it, k) => ({ key: `f${k}`, kind: "num", width: 150, title: it.label, value: (r) => r.values[k],
          label: html`${head(k)}${!oneUnit && html`<span class="col-unit">/ ${unit(units[k])}</span>`}` })),
        ...items.slice(1).map((it, n) => ({ key: `r${n + 1}`, kind: "num", title: `The factor of ${it.label} over that of the baseline`,
          label: items.length === 2 ? "comp. / ref." : `${n + 1} / ref.`, value: (r) => ratio(r, n + 1) })),
      ]} />`;
}

// ---------------------------------------------------------------- the window
// The compare window of flows or impact models, floating or docked, laid out as that of processes: what adds to the
// list, the comparison list, the panel bar, the panel. ``windows``: the flow (or impact model) windows open
function ObjectCompareWindow({ id, kind, target, win, docked, info, entries, missing, windows, compare, setCompare, active, onClose, onBack, onDock }) {
  const workspace = useContext(WindowsContext);
  const body = useRef(null);
  const csv = useRef(null);
  const usable = entries.filter((e) => !missing.has(e.id));
  const { chosen, baseline } = chosenOf(usable, compare);
  const ordered = baseline ? [baseline, ...chosen.filter((e) => e !== baseline)] : [];
  const labels = entryLabels(kind, entries, info);
  const [notice, setNotice] = useState(null);
  const words = KINDS[kind];
  const add = (list) => { setNotice(null); setCompare((c) => addEntries(c, list)); };
  // One found by the search: added; one the list has already is compared
  const addFound = (found) => {
    const state = kind === "model" ? { name: info.methods[found].name }
      : { flow: found.index, name: found.name, place: found.location, unit: found.unit, resource: found.resource, layout: info.layout };
    const there = usable.find((e) => (kind === "model" ? same(e.state.name, state.name) : e.state.flow === state.flow));
    if (!there) { add([{ id: newId("e"), win: null, state }]); return; }
    if (!chosen.includes(there)) setCompare((c) => ({ ...c, ...compareStep(usable, c, there.id) }));
    setNotice(`${labels[there.id]} is in the comparison list already.`);
  };
  const open = (what, event) => { const [x, y] = pointOf(event); workspace.open({ ...what, x, y }, id); };
  const onWindow = (e, event) => open(kind === "model" ? { category: indexOfModel(info, e.state.name) } : { flow: e.state.flow }, event);
  const panels = words.panels;
  const panel = panels.some(([p]) => p === compare.panel) ? compare.panel : panels[0][0];
  const keys = windowKeys({ tabs: panels.map(([p]) => ({ id: p })), shown: panel,
    setTab: (p) => setCompare((c) => ({ ...c, panel: p })), body, onClose: docked ? () => {} : onClose,
    toTabs: docked ? () => body.current?.closest(".window")?.querySelector(".panel-bar button.active")?.focus() : undefined });
  const color = (e) => colorFor(entries.indexOf(e));
  const models = kind === "model" ? ordered.map((e) => indexOfModel(info, e.state.name)) : [];
  const colors = kind === "model" ? Object.fromEntries(ordered.map((e, n) => [models[n], color(e)])) : {};
  const items = kind === "flow" ? ordered.map((e) => ({ entry: e, index: e.state.flow, label: labels[e.id], color: color(e) })) : [];
  const pending = kind === "flow" && ordered.some((e) => e.state.layout !== info.layout);
  return html`
    <${Window} docked=${docked} target=${target} win=${win} label="Compare" className="compare-window" width=${860} onClose=${onClose} onBack=${onBack}
      onDock=${onDock}
      menu=${kind === "model" ? [{ label: "Export CSV", title: "The rows of the table (all of them, filtered)", disabled: chosen.length < 2, run: () => csv.current?.() }] : []}
      onKeyDown=${(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !docked && onDock) { e.preventDefault(); e.stopPropagation(); onDock(null); return; }
        keys(e);
      }}
      head=${{
        mark: html`<span class="kind-mark compare" title=${words.title}><${CompareIcon} /></span>`,
        name: baseline ? `Compare · ${labels[baseline.id]}` : `Compare ${words.plural}`,
        subtitle: `${chosen.length} of ${entries.length} ${entries.length === 1 ? words.noun : `${words.noun}s`} compared` }}>
      ${active && html`<${ObjectAdd} kind=${kind} info=${info} entries=${entries} windows=${windows} add=${add} addFound=${addFound}
        like=${kind === "model" && models.length ? models[0] : null} />`}
      ${notice && html`<${Notice} place="tree" message=${notice} onDismiss=${() => setNotice(null)} />`}
      <div class="info-body compare-with">${active && html`<${ObjectList} kind=${kind} info=${info} entries=${entries} missing=${missing}
        windows=${windows} compare=${compare} setCompare=${setCompare} onWindow=${onWindow} />`}</div>
      <${PanelBar} className="compare-bar" label="Panels of the compare window" current=${panel} setCurrent=${(p) => setCompare((c) => ({ ...c, panel: p }))}
        panels=${panels.map(([p, label, icon]) => ({ id: p, label, icon }))} />
      <div class="info-body" ref=${body}>
        ${!active ? null : ordered.length < 2 ? html`<${EmptyState}>
            ${usable.length < 2 ? `${usable.length ? `Add a second ${words.noun}` : `Add at least two ${words.noun}s`} to compare: from the open ${words.noun} windows or the search above.`
              : `Tick at least two ${words.noun}s to compare.`}<//>`
          : pending ? html`<${EmptyState} busy>Finding the flows again…<//>`
          : kind === "model" ? html`<${ModelFactors} info=${info} models=${models} colors=${colors} compare=${compare} setCompare=${setCompare}
              active=${active} menuRef=${csv} onFlow=${open} />`
          : html`<${FlowCompare} info=${info} items=${items} panel=${panel} active=${active} onFlow=${open}
              onModel=${(category, e) => open({ category }, e)} />`}
      </div>
    <//>`;
}

// A compare window of flows or impact models with its state, as a tab or floating: { compare: { kind: "flow" |
// "model", from, entries, chosen, baseline, panel, organize } }. ``windows``: the windows open of that kind
// ({ id, state, floating }; the state of a flow window is its flow, of an impact model window its model)
function ObjectCompareTab({ id, info, initial, visible, onSave, onTitle, onOpenTab, windows, float }) {
  const [compare, setCompare] = useState(() => seeded(initial?.state?.compare || initial?.compare, windows, info));
  const { kind } = compare;
  const entries = followWindows(kind, compare.entries, windows, info);
  useEffect(() => {
    if (entries !== compare.entries) setCompare((c) => ({ ...c, entries: followWindows(kind, c.entries, windows, info) }));
  });
  useEffect(() => onSave(id, { compare }), [compare]);
  const stale = kind === "flow" ? entries.filter((e) => e.state.layout !== info.layout) : [];
  const [lost, setLost] = useState(() => new Set());
  useEffect(() => {
    for (const { id: entry, state } of stale) {
      relocate(state, info).then((found) => {
        if (!found) { setLost((s) => new Set([...s, entry])); return; }
        setCompare((c) => ({ ...c, entries: c.entries.map((e) => (e.id === entry && e.state.layout !== info.layout ? { ...e, state: found } : e)) }));
      }).catch(() => { /* asked again at the next change */ });
    }
  }, [info.layout, stale.map((e) => e.id).join()]);
  const missing = new Set(entries.filter((e) => (kind === "model" ? indexOfModel(info, e.state.name) < 0 : lost.has(e.id))).map((e) => e.id));
  const { baseline } = chosenOf(entries.filter((e) => !missing.has(e.id)), compare);
  const title = objectCompareTitle(kind, baseline ? entryLabels(kind, entries, info)[baseline.id] : "");
  useEffect(() => onTitle(id, title), [JSON.stringify(title)]);
  const view = useRef(null);
  useKeptScroll(view, visible);  // behind another tab, it keeps where its parts were scrolled
  // A double-click (Enter) on a row of its lists: the flow or impact model in a new tab
  const use = useTabOpening(id, onOpenTab);
  return html`
    <${TabUseContext.Provider} value=${use}>
    <div class="tab-view" ref=${view} style=${{ display: visible ? "" : "none" }}>
      <${ObjectCompareWindow} id=${id} kind=${kind} docked=${!float} target=${float ? float.target : {}} win=${float?.win} onClose=${float?.onClose}
        onBack=${float?.onBack} onDock=${float?.onDock} info=${info} entries=${entries} missing=${missing} windows=${windows} compare=${compare}
        setCompare=${setCompare} active=${visible} />
    </div>
    <//>`;
}
