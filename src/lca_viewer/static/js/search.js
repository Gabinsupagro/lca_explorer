// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Search and pickers (glossary 1.6): the search of the page (`GlobalSearch`), the head of a panel's search (`PanelSearch`), the search of one process in a box (`ProcessSearch`), `NodePicker`, the answers of `/api/search` (`useFound`), the search of impact models (`findModels`).
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { request, serverRequest } from "./api.js";
import { count, unit } from "./format.js";
import { familyKey, flowTitleNames, methodLabel, methodPath, methodTitle, processNames } from "./names.js";
import { emptyQuery, newCondition, OPS, QueryBuilder, toPredicate } from "./query.js";
import { Chevron, FlowIcon, ModelIcon, ProcessIcon, SearchIcon } from "./icons.js";
import { Modal } from "./overlays.js";

export {
  CountLine, findModels, NAMES_LAYOUT, NamesFoot, FoundName, flowQuery, flowTip, GlobalSearch, MODEL_SEARCH, modelQuery, modelSource, nodeLabel, NodePicker,
  PanelSearch, processQuery, ProcessSearch, processTip, useFound
};

// ---------------------------------------------------------------- results
function Highlight({ text, words }) {
  if (!words.length || !text) return text;
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return text.split(pattern).map((part, i) => (i % 2 ? html`<mark>${part}</mark>` : part));
}

// What tells results apart, in the tooltip of a result (a line each; what is not recorded left out)
const tipLines = (lines) => lines.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join("\n");
const processTip = (p) => tipLines([["Product", p.reference_product], ["Process", p.name], ["Unit", p.unit && unit(p.unit)],
  ["Activity type", p.activity_type], ["Location", p.location], ["Database", p.database]]);
// A flow of the search of the page has its compartment as ``location``, one of the search of a project ``categories``
const flowTip = (f) => tipLines([["Flow", f.name], ["Compartment", f.categories ? f.categories.join(", ") : f.location], ["Unit", f.unit && unit(f.unit)],
  ["Database", f.database]]);
// A result of a search, named as the Name display says: the main part of its name, its secondary part on a second line
const ResultName = ({ names, words = [] }) => html`<div><b><${Highlight} text=${names.main} words=${words} /></b></div>
  ${names.qual && html`<small><${Highlight} text=${names.qual} words=${words} /></small>`}`;
const wordsOf = (text) => text.toLowerCase().split(/\s+/).filter(Boolean);

// The answer of ``/api/search`` to ``asked`` (null: nothing is asked), asked once it has stopped changing for a moment:
// { found: { total, results } (the last answer, while the next one is on its way: ``stale``), error, stale }
function useFound(asked) {
  const key = asked ? JSON.stringify(asked) : null;
  const [answer, setAnswer] = useState({ key: null, found: null, error: null });
  useEffect(() => {
    if (!key) return;
    let live = true;
    const timer = setTimeout(() => request("/api/search", JSON.parse(key))
      .then((found) => live && setAnswer({ key, found, error: null }))
      .catch((e) => live && setAnswer({ key, found: null, error: e.message })), 200);
    return () => { live = false; clearTimeout(timer); };
  }, [key]);
  return key ? { found: answer.found, error: answer.error, stale: answer.key !== key } : { found: null, error: null, stale: false };
}

// A result as a row of a panel's list: the main part of its name over its secondary part
const FoundName = ({ names }) => html`<span class="found-main">${names.main}</span><span class="found-qual muted">${names.qual}</span>`;

// The filters of a search of processes, of elementary flows and of impact models, as they start: one condition, empty
const processQuery = () => emptyQuery("location", "contains");
const flowQuery = () => emptyQuery("compartment", "contains");
const modelQuery = () => emptyQuery("method", "contains");
const inUse = (filters) => filters.conditions.filter((c) => c.value.trim()).length;

// ---------------------------------------------------------------- the search of impact models
// The impact models are all in ``info``: they are searched here, not by the server. What their conditions test
const MODEL_FIELDS = { method: "impact method", name: "model name", indicator: "indicator", unit: "unit" };
const modelValues = (m) => ({ method: familyKey(m), name: m.name.join(" | "), indicator: methodPath(m).indicator, unit: m.unit || "" });
// The fields of the conditions (``QueryBuilder``'s ``fields`` and ``schema``, as ``databaseSchema`` for the database's)
const MODEL_SEARCH = {
  fields: Object.keys(MODEL_FIELDS),
  schema: { label: (f) => MODEL_FIELDS[f] || f, ops: () => OPS, number: () => false, short: (f) => f === "unit", classes: () => false,
    help: () => true, next: () => newCondition("method", "contains") },
};
// The values of a field among the models, with how many have each: the (?) and the suggestions of a condition
const modelSource = (methods) => ({
  options: (field, text, limit) => {
    const counts = new Map(), t = text.trim().toLowerCase();
    for (const m of methods) {
      const value = modelValues(m)[field];
      if (value && (!t || value.toLowerCase().includes(t))) counts.set(value, (counts.get(value) || 0) + 1);
    }
    const items = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, n]) => ({ value, count: n }));
    return Promise.resolve({ items: items.slice(0, limit), total: items.length, named: false });
  },
});
// Whether a model's values pass a predicate, its texts compared without case (as ``query.py`` reads the text operators)
function modelMatches(p, values) {
  if (p.all) return p.all.every((q) => modelMatches(q, values));
  if (p.any) return p.any.some((q) => modelMatches(q, values));
  const text = String(values[p.field] ?? "").toLowerCase(), wanted = String(p.value).toLowerCase();
  if (p.op === "eq") return text === wanted;
  if (p.op === "ne") return text !== wanted;
  if (p.op === "in") return p.value.some((v) => String(v).toLowerCase() === text);
  if (p.op === "startswith") return text.startsWith(wanted);
  if (p.op === "regex") { try { return new RegExp(p.value, "i").test(text); } catch { return false; } }
  return text.includes(wanted);
}
// The indices of the impact models of ``methods`` with every word of ``text`` in their name or unit, that pass
// ``predicate`` (null: all), in their order
function findModels(methods, text, predicate) {
  const words = wordsOf(text);
  return methods.map((m, i) => i).filter((i) => {
    const m = methods[i];
    const name = `${m.name.join(" ")} ${methodTitle(m)} ${m.unit}`.toLowerCase();
    return words.every((w) => name.includes(w)) && (!predicate || modelMatches(predicate, modelValues(m)));
  });
}

// ---------------------------------------------------------------- the head of a panel's search
// Where the *Names* control (the name display) of the panels of the left sidebar stands: layouts to choose between,
// asked for by the address (``?names=a``, ``b``, ``c``; ``?names=current``) and kept for the browser tab. "": a button
// by the search box; "a": at the end of the line above the list; "b": a section at the foot of the panel; "c": a button
// on a title row over the panel, opening a dialog
function namesLayout() {
  try {
    const asked = new URLSearchParams(location.search).get("names");
    if (asked) sessionStorage.setItem("namesLayout", asked);
    const kept = asked || sessionStorage.getItem("namesLayout");
    return ["a", "b", "c"].includes(kept) ? kept : "";
  } catch { return ""; }
}
const NAMES_LAYOUT = namesLayout();
const NAMES_TITLE = "Name display: how they are named everywhere, in every database";
const NamesBody = ({ names }) => html`<div class="panel-search-names name-display">${names}</div>`;

// The top of a panel of the left sidebar that searches (Processes, Biosphere, Methods): the box of the words, then
// the filters, one condition shown from the start. ``query`` / ``setQuery`` (``empty()``: the filters as they start),
// ``fields``, ``flows``, ``schema``, ``source``: as ``QueryBuilder``'s. ``names``: the **name display** of what the panel
// lists (``heading``: what it lists), shown by *Names* (``NAMES_LAYOUT``); ``extra``: after it
function PanelSearch({ text, setText, label, placeholder, title, onKeyDown, onFocus, query, setQuery, empty, fields, flows, schema, source, names, extra, heading }) {
  const [naming, setNaming] = useState(false);
  const layout = names ? NAMES_LAYOUT : null;
  return html`
    <div class="panel-search">
      ${layout === "c" && html`<div class="panel-title">
        <span>${heading}</span>
        <button class="names-toggle" onClick=${() => setNaming(true)} title=${NAMES_TITLE} aria-haspopup="dialog">Name display…</button>
      </div>`}
      <div class="panel-search-line">
        <input type="search" value=${text} placeholder=${placeholder} title=${title} aria-label=${label} onFocus=${onFocus}
          onInput=${(e) => setText(e.target.value)} onKeyDown=${onKeyDown} />
        ${layout === "" && html`<button class=${`names-toggle ${naming ? "on" : ""}`} aria-expanded=${naming} onClick=${() => setNaming((on) => !on)}
          title=${NAMES_TITLE}>Names</button>`}
        ${extra}
      </div>
      ${naming && layout === "" && html`<${NamesBody} names=${names} />`}
      ${naming && layout === "c" && html`<${Modal} title=${`Name display: ${heading}`} className="names-dialog" onClose=${() => setNaming(false)}>
        <div class="name-display">${names}</div>
      <//>`}
      <${QueryBuilder} query=${query} setQuery=${setQuery} fields=${fields} flows=${flows} schema=${schema} source=${source} />
      ${inUse(query) > 0 && html`<button class="panel-search-clear" onClick=${() => setQuery(empty())}>Clear filters</button>`}
    </div>`;
}

// The line above a panel's list: how many there are (``children``), then ``tools``; in layout "a", *Names* at its end,
// the name display opening under the line
function CountLine({ children, tools, names }) {
  const [naming, setNaming] = useState(false);
  const here = NAMES_LAYOUT === "a" && names;
  return html`
    <div class="found-count muted">
      <span>${children}</span>
      <span class="found-tools">${tools}
        ${here && html`<button class="link" aria-expanded=${naming} onClick=${() => setNaming((on) => !on)}
          title=${NAMES_TITLE}>Names ${naming ? "▴" : "▾"}</button>`}
      </span>
    </div>
    ${here && naming && html`<${NamesBody} names=${names} />`}`;
}

// Layout "b": the name display as a section at the foot of the panel
function NamesFoot({ names }) {
  const [naming, setNaming] = useState(false);
  if (NAMES_LAYOUT !== "b") return null;
  return html`
    <div class="names-foot">
      <button class="names-foot-head" aria-expanded=${naming} onClick=${() => setNaming((on) => !on)} title=${NAMES_TITLE}>
        <span>Name display</span><${Chevron} open=${naming} /></button>
      ${naming && html`<${NamesBody} names=${names} />`}
    </div>`;
}

// ---------------------------------------------------------------- the search of one process, in a box
// A box that finds a process among those of the project, by words (name, product, location) and filters, its results in a
// panel under it, to give to ``onSelect(process)``. ``root``: the one chosen, shown in the empty box; ``prompt``,
// ``hint``: the box's placeholder and tooltip; ``fields``: those of the filters
function ProcessSearch({ root, onSelect, fields, prompt, hint }) {
  const [text, setText] = useState("");
  const [filters, setFilters] = useState(processQuery);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const predicate = useMemo(() => toPredicate(filters), [filters]);
  const searching = Boolean(text.trim() || predicate);
  const { found, error, stale } = useFound(open && searching ? { text: text.trim(), predicate, limit: 100 } : null);
  const results = found?.results || [];
  useEffect(() => setActive(0), [found]);
  useEffect(() => {
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);
  useEffect(() => {
    box.current?.querySelector(".search-results .active")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const leave = () => {
    setOpen(false);
    box.current?.querySelector("input")?.blur();  // the keys of the tree (Ctrl+Z) are not for a field
  };
  function choose(r) {
    onSelect(r);
    setText("");
    leave();
  }
  function onKeyDown(e) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && !stale && results[active]) choose(results[active]);
    else if (e.key === "Escape") setOpen(false);
  }
  const current = root ? `${root.name} | ${root.location}${root.reference_product ? ` — ${root.reference_product}` : ""}` : "";
  const words = wordsOf(text);
  return html`
    <div class="fu process-search" ref=${box}>
      <input class="process-search-input" type="search" placeholder=${current || prompt || "Search a process: name, product, location…"} value=${text}
        title=${hint || "Search a process (name, product, location)"}
        onInput=${(e) => { setText(e.target.value); setOpen(true); }} onFocus=${() => setOpen(true)} onClick=${() => setOpen(true)}
        onKeyDown=${onKeyDown} aria-label="Process" />
      ${open && html`
        <div class="search-panel">
          <div class="search-filters">
            <${QueryBuilder} query=${filters} setQuery=${setFilters} fields=${fields} />
            ${inUse(filters) > 0 && html`<button onClick=${() => setFilters(processQuery())}>Clear filters</button>`}
          </div>
          ${error && html`<div class="error">${error}</div>`}
          <div class="search-meta">${!searching ? "Type words of a name, a product or a location, or use the filters."
            : !found ? "…" : `${count(found.total)} match${found.total === 1 ? "" : "es"}${found.total > results.length ? `, first ${results.length} shown` : ""} · ↑↓ Enter`}</div>
          ${searching && html`
            <div class="search-results" role="listbox">
              ${results.map((r, i) => html`
                <div key=${r.index} role="option" aria-selected=${i === active} class=${i === active ? "active" : ""} title=${processTip(r)}
                     onMouseEnter=${() => setActive(i)} onMouseDown=${(e) => e.preventDefault()} onClick=${() => choose(r)}>
                  <${ResultName} names=${processNames(r)} words=${words} />
                </div>`)}
            </div>`}
        </div>`}
    </div>`;
}

// ---------------------------------------------------------------- the search of the page
// The kinds it finds: [key, label]
const KINDS = [["all", "All"], ["process", "Processes"], ["flow", "Elementary flows"], ["model", "Impact models"]];
const FEW = { process: 8, flow: 6, model: 6 };  // results of each kind when all are listed
const MANY = 100;  // results when one kind is listed

// The **search** of the page (Ctrl/⌘ + K, s, the search icon of the left sidebar): a box over the page that finds
// processes, elementary flows and impact models by words, all kinds together or one, with the filters of its fields. Enter or a click opens the result in a new tab (``onOpen(kind, item)``; ``item``: a result of
// ``/api/search``, for a model its index), a right-click in a floating window (``onWindow(kind, item, e)``). ``open``:
// 0 closed, else it counts the times it was asked for (its box then takes the keys again). What was typed, the kind and
// the filters are kept from one time to the next.
function GlobalSearch({ open, info, onClose, onOpen, onWindow }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState("all");
  const [processFilters, setProcessFilters] = useState(processQuery);
  const [flowFilters, setFlowFilters] = useState(flowQuery);
  const [modelFilters, setModelFilters] = useState(modelQuery);
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const input = useRef(null);
  const before = useRef(null);  // what had the focus, given back when the search is dismissed
  const processPredicate = useMemo(() => toPredicate(processFilters), [processFilters]);
  const flowPredicate = useMemo(() => toPredicate(flowFilters), [flowFilters]);
  const modelPredicate = useMemo(() => toPredicate(modelFilters), [modelFilters]);
  const source = useMemo(() => modelSource(info?.methods || []), [info]);
  const words = wordsOf(text);
  const all = kind === "all";
  // All kinds: results once words are typed; one kind: its filters alone search too, and the flows (the most used first)
  // and the impact models are listed before anything is typed
  const asked = { process: open && (all ? words.length : kind === "process" && (words.length || processPredicate)),
    flow: open && (all ? words.length : kind === "flow"), model: open && (all ? words.length : kind === "model") };
  const processes = useFound(asked.process ? { text: text.trim(), predicate: processPredicate, limit: all ? FEW.process : MANY } : null);
  const flows = useFound(asked.flow ? { target: "flows", text: text.trim(), predicate: flowPredicate, limit: all ? FEW.flow : MANY } : null);
  const models = useMemo(() => (asked.model ? findModels(info.methods, text, all ? null : modelPredicate) : []),
    [!!asked.model, text, all, modelPredicate, info]);
  const groups = [
    asked.process && processes.found && { kind: "process", label: "Processes", total: processes.found.total, items: processes.found.results,
      filtered: inUse(processFilters) },
    asked.flow && flows.found && { kind: "flow", label: "Elementary flows", total: flows.found.total, items: flows.found.results,
      filtered: inUse(flowFilters) },
    asked.model && { kind: "model", label: "Impact models", total: models.length, items: models.slice(0, all ? FEW.model : MANY), filtered: 0 },
  ].filter(Boolean);
  const rows = groups.flatMap((g) => g.items.map((item) => ({ kind: g.kind, item })));
  const stale = (asked.process && processes.stale) || (asked.flow && flows.stale);
  const error = processes.error || flows.error;
  useEffect(() => setActive(0), [text, kind, processPredicate, flowPredicate, modelPredicate]);
  useEffect(() => {
    box.current?.querySelector(".search-results .active")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  useEffect(() => {
    if (!open) return;
    if (!box.current.contains(document.activeElement)) before.current = document.activeElement;
    input.current.focus({ preventScroll: true });
    input.current.select();
  }, [open]);
  if (!open) return null;

  const dismiss = () => {
    onClose();
    const back = before.current;
    setTimeout(() => back?.isConnected && back.focus?.({ preventScroll: true }), 0);
  };
  const use = (row) => { document.activeElement?.blur(); onClose(); onOpen(row.kind, row.item); };
  const float = (row, e) => { e.preventDefault(); onClose(); onWindow(row.kind, row.item, e); };
  // The keys pressed in the search are its own: none reaches the trees or the page's keys
  const keys = (e) => {
    e.stopPropagation();
    if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); dismiss(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current.focus(); input.current.select(); }
  };
  const inputKeys = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (!stale && rows[active]) use(rows[active]); }
  };
  const result = ({ kind, item }, i) => {
    const names = kind === "process" ? processNames(item) : kind === "flow" ? flowTitleNames(item)
      : { main: methodLabel(info.methods[item]), qual: "" };
    const tip = kind === "process" ? processTip(item) : kind === "flow" ? flowTip(item)
      : `${info.methods[item].name.join(" | ")} [${info.methods[item].unit}]`;
    return html`
      <div key=${`${kind}:${kind === "model" ? item : item.index}`} role="option" aria-selected=${i === active} title=${tip}
        class=${`search-result ${kind}-result ${i === active ? "active" : ""}`} onMouseMove=${() => i !== active && setActive(i)}
        onMouseDown=${(e) => e.preventDefault()} onClick=${() => use({ kind, item })} onContextMenu=${(e) => float({ kind, item }, e)}>
        <span class="result-mark">${kind === "flow" ? html`<${FlowIcon} resource=${item.resource} />`
          : kind === "model" ? html`<span class="model-mark"><${ModelIcon} /></span>` : html`<${ProcessIcon} />`}</span>
        <span class="result-name"><${ResultName} names=${names} words=${words} /></span>
        <span class="result-unit muted">${kind === "model" ? info.methods[item].unit : item.unit ? unit(item.unit) : ""}</span>
      </div>`;
  };
  let at = 0;
  const filters = kind === "process" ? { query: processFilters, set: setProcessFilters, empty: processQuery, fields: info.query_fields }
    : kind === "flow" ? { query: flowFilters, set: setFlowFilters, empty: flowQuery, fields: info.flow_query_fields, flows: true }
      : kind === "model" ? { query: modelFilters, set: setModelFilters, empty: modelQuery, ...MODEL_SEARCH, source } : null;
  const nothing = !all && !asked[kind] ? "Type words of a name, a product or a location, or use the filters."
    : all && !words.length ? "Type to search processes, elementary flows and impact models. Choose a kind to filter it by its fields."
    : !rows.length && !stale ? "Nothing found." : null;
  return html`
    <div class="search-backdrop" onMouseDown=${(e) => { if (e.target === e.currentTarget) { e.preventDefault(); if (e.button === 0) dismiss(); } }}
      onContextMenu=${(e) => { if (e.target === e.currentTarget) { e.preventDefault(); dismiss(); } }}>
      <div class="search-box" role="dialog" aria-label="Search" ref=${box} onKeyDown=${keys}>
        <div class="search-line">
          <${SearchIcon} size=${16} />
          <input ref=${input} type="search" placeholder="Search processes, elementary flows, impact models…" value=${text}
            onInput=${(e) => setText(e.target.value)} onKeyDown=${inputKeys} aria-label="Search" />
          <button onClick=${dismiss} aria-label="Close" title="Close (Esc)">×</button>
        </div>
        <div class="search-kinds segmented" role="group" aria-label="Kind">
          ${KINDS.map(([key, label]) => html`<button key=${key} class=${kind === key ? "primary" : ""} aria-pressed=${kind === key}
            onClick=${() => { setKind(key); input.current.focus(); }}>${label}</button>`)}
        </div>
        ${filters && html`
          <div key=${kind} class="search-filters">
            <${QueryBuilder} query=${filters.query} setQuery=${filters.set} fields=${filters.fields} flows=${filters.flows}
              schema=${filters.schema} source=${filters.source} />
            ${inUse(filters.query) > 0 && html`<button onClick=${() => filters.set(filters.empty())}>Clear filters</button>`}
          </div>`}
        ${error && html`<div class="error">${error}</div>`}
        ${nothing && html`<div class="search-meta">${nothing}</div>`}
        <div class="search-results" role="listbox">
          ${groups.filter((g) => g.total > 0).map((g) => {
            const start = at;
            at += g.items.length;
            return html`
              <div key=${`head:${g.kind}`} class="search-group" role="presentation">
                <span>${g.label} · ${count(g.total)}${g.filtered ? " (filtered)" : ""}</span>
                ${g.total > g.items.length && (all
                  ? html`<button class="link" onClick=${() => { setKind(g.kind); input.current.focus(); }}>Show more</button>`
                  : html`<span class="muted">first ${g.items.length} shown</span>`)}
              </div>
              ${g.items.map((item, i) => result({ kind: g.kind, item }, start + i))}`;
          })}
        </div>
        <div class="search-keys muted">↑↓ move · Enter or click: new tab · Right-click: floating window · Esc: close</div>
      </div>
    </div>`;
}

// ---------------------------------------------------------------- the picker
// A flow's compartment, a process's location (processes imported from SimaPro have categories too)
const FLOW_NODE_TYPES = ["emission", "natural resource", "economic", "inventory indicator", "social"];
const nodeLabel = (n) => (FLOW_NODE_TYPES.includes(n.type) ? (n.categories || []).join(", ") : n.location);

// Search box over the processes or flows of a project; picking one adds it as an exchange
// The fields the filters of the search of a project can use (what /api/brightway/search reads without opening the datasets)
const NODE_FILTER_FIELDS = { process: ["location", "reference_product", "name", "database"], flow: ["compartment", "subcompartment", "name", "unit", "database"] };

// The search of a process or a flow of the project, for the exchanges of a dataset: words and filters (always shown while
// it is open, as in the search of a process), the values of the filters read from the project. ``value``: the name
// of the one chosen, shown in the box as a field as wide as it (the name of an exchange being edited): typing over it
// searches, leaving it keeps it. ``autoFocus``: it takes the focus, open; ``onClose()``: it was left, or one was picked;
// ``startingFilters``: the filters it opens with (its results at once)
function NodePicker({ folder, project, kind, placeholder, onPick, value, label, className = "", autoFocus = false, onClose, startingFilters }) {
  const flows = kind === "resource" || kind === "emission";  // else processes ("waste": those treating one)
  const field = value !== undefined;
  const [text, setText] = useState("");
  const [dirty, setDirty] = useState(false);  // typed in since it took the focus
  const [filters, setFilters] = useState(() => startingFilters || emptyQuery(flows ? "compartment" : "location", "contains"));
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState(null);
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const input = useRef(null);
  useEffect(() => { if (autoFocus) input.current?.focus(); }, []);
  const predicate = useMemo(() => toPredicate(filters), [filters]);
  const activeFilters = filters.conditions.filter((c) => c.value.trim()).length;
  const searching = Boolean(text.trim() || predicate);  // the words alone search too
  const source = useMemo(() => ({
    options: (field, q, limit) => serverRequest(`/api/brightway/options?folder=${encodeURIComponent(folder)}&project=${encodeURIComponent(project)}`
      + `&kind=${kind}&field=${field}&q=${encodeURIComponent(q)}&limit=${limit}`),
  }), [folder, project, kind]);
  useEffect(() => {
    const away = (e) => box.current && !box.current.contains(e.target) && close();
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);
  useEffect(() => {
    if (!open || !searching) { setResults(null); return; }
    let live = true;
    const timer = setTimeout(() => serverRequest(`/api/brightway/search?folder=${encodeURIComponent(folder)}&project=${encodeURIComponent(project)}&kind=${kind}&q=${encodeURIComponent(text)}`
        + (predicate ? `&filters=${encodeURIComponent(JSON.stringify(predicate))}` : ""))
      .then((r) => { if (live) { setResults(r); setActive(0); } }).catch(() => live && setResults([])), 200);
    return () => { live = false; clearTimeout(timer); };
  }, [text, predicate, open, folder, project, kind]);
  useEffect(() => {
    box.current?.querySelector(".search-results .active")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const close = () => { setOpen(false); if (field) { setDirty(false); setText(""); } onClose?.(); };
  const pick = (n) => { onPick(n); setText(""); setDirty(false); setResults(null); setOpen(false); onClose?.(); };
  function onKey(e) {
    if (e.key === "Escape") { close(); if (field) e.target.blur(); return; }
    if (!results?.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(active + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(active - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(results[active]); }
  }
  const typing = html`
    <input ref=${input} value=${field && !dirty ? value : text} placeholder=${placeholder} class=${field ? "field" : undefined} aria-label=${label}
      title=${field ? placeholder : undefined} size=${field ? 1 : undefined} onInput=${(e) => { setText(e.target.value); setDirty(true); setOpen(true); }}
      onFocus=${(e) => { if (field) e.target.select(); if (!field || autoFocus) setOpen(true); }} onKeyDown=${onKey} disabled=${!project} />`;
  return html`
    <div class=${`node-picker ${className}`} ref=${box} onFocusOut=${(e) => {
      // left by the keyboard (a press elsewhere closes it by itself); the values of a filter ((?), drawn on the page) are its own
      const to = e.relatedTarget;
      if (field && to && box.current && !box.current.contains(to) && !to.closest(".help-menu")) close();
    }}>
      ${field ? html`<span class="grow" data-value=${dirty ? text : value}>${typing}</span>` : typing}
      ${open && html`
        <div class="search-panel">
          <div class="search-filters">
            <${QueryBuilder} query=${filters} setQuery=${setFilters} fields=${NODE_FILTER_FIELDS[flows ? "flow" : "process"]} flows=${flows} source=${source} />
            ${activeFilters > 0 && html`<button onClick=${() => setFilters(emptyQuery(flows ? "compartment" : "location", "contains"))}>Clear filters</button>`}
          </div>
          <div class="search-meta">${!searching ? "Type words, or use the filters above."
            : !results ? "…" : results.length ? `${results.length}${results.length === 40 ? "+" : ""} found · ↑↓ Enter` : "Nothing found"}</div>
          <div class="search-results">
            ${(results || []).map((n, i) => html`
              <div key=${`${n.database}/${n.code}`} class=${i === active ? "active" : ""} onMouseEnter=${() => setActive(i)}
                   title=${flows ? flowTip(n) : processTip(n)} onMouseDown=${(e) => { e.preventDefault(); pick(n); }}>
                <${ResultName} names=${flows ? flowTitleNames({ name: n.name, place: (n.categories || []).join(", ") }) : processNames(n)} />
              </div>`)}
          </div>
        </div>`}
    </div>`;
}
