// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Search and pickers (glossary 1.6): `ProcessSearch`, `NodePicker`.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { request, serverRequest } from "./api.js";
import { unit } from "./format.js";
import { flowTitleNames, processNames } from "./names.js";
import { pick } from "./rows.js";
import { emptyQuery, newCondition, QueryBuilder, toPredicate } from "./query.js";

export {
  nodeLabel, NodePicker, ProcessSearch
};

// ---------------------------------------------------------------- process search
function Highlight({ text, words }) {
  if (!words.length || !text) return text;
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return text.split(pattern).map((part, i) => (i % 2 ? html`<mark>${part}</mark>` : part));
}

// What tells results apart, in the tooltip of a result (a line each; what is not recorded left out)
const tipLines = (lines) => lines.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join("\n");
const processTip = (p) => tipLines([["Product", p.reference_product], ["Process", p.name], ["Unit", p.unit && unit(p.unit)],
  ["Activity type", p.activity_type], ["Location", p.location], ["Database", p.database]]);
const flowTip = (f) => tipLines([["Flow", f.name], ["Compartment", (f.categories || []).join(", ")], ["Unit", f.unit && unit(f.unit)],
  ["Database", f.database]]);
// A result of a search, named as the Name display says: the main part of its name, its secondary part on a second line
const ResultName = ({ names, words = [] }) => html`<div><b><${Highlight} text=${names.main} words=${words} /></b></div>
  ${names.qual && html`<small><${Highlight} text=${names.qual} words=${words} /></small>`}`;

// The box of the top bar is the value of the first filter, which starts as "activity name contains …": what is typed
// there fills it in (and the other way round); the other filters narrow the search
const searchQuery = () => emptyQuery("name", "contains");
// ``prompt``, ``hint``: the box's placeholder and tooltip, where the search does something else (a comparison list)
function ProcessSearch({ root, onSelect, fields, prompt, hint }) {
  const [filters, setFilters] = useState(searchQuery);
  const first = filters.conditions[0];
  const text = first ? first.value : "";
  const setText = (value) => setFilters((q) => (q.conditions.length
    ? { ...q, conditions: q.conditions.map((c, i) => (i === 0 ? { ...c, value } : c)) }
    : { ...q, conditions: [newCondition("name", "contains", value)] }));
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState({ total: 0, results: [] });
  const [active, setActive] = useState(0);
  const [error, setError] = useState(null);
  const box = useRef(null);
  const predicate = useMemo(() => toPredicate(filters), [filters]);
  const activeFilters = filters.conditions.filter((c) => c.value.trim()).length;
  const searching = Boolean(predicate);

  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  useEffect(() => {
    if (!open || !searching) { setFound({ total: 0, results: [] }); return; }
    const timer = setTimeout(() => {
      request("/api/search", { text: "", predicate, limit: 100 })
        .then((f) => { setFound(f); setActive(0); setError(null); })
        .catch((e) => setError(e.message));
    }, 200);
    return () => clearTimeout(timer);
  }, [predicate, open]);

  // ``inTab`` (Ctrl/⌘ with Enter or the click): the process opens in a new tab, this one stays as it is
  function choose(r, inTab) {
    onSelect(r, inTab);
    setText("");
    setOpen(false);
    // The keys of the tab (Ctrl+Z) are not for a field
    box.current?.querySelector("input")?.blur();
  }
  function onKeyDown(e) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, found.results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && found.results[active]) choose(found.results[active], e.ctrlKey || e.metaKey);
    else if (e.key === "Escape") setOpen(false);
  }
  useEffect(() => {
    box.current?.querySelector(".search-results .active")?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const current = root ? `${root.name} | ${root.location}${root.reference_product ? ` — ${root.reference_product}` : ""}` : "";
  const words = first && ["name", "reference_product"].includes(first.field) && first.op !== "regex" ? text.toLowerCase().split(/\s+/).filter(Boolean) : [];
  return html`
    <div class="fu" ref=${box}>
      <div class="fu-input">
        <input placeholder=${current || prompt || "Search a process: name, product, location…"} value=${text}
               title=${hint || `${current ? `${current} — ` : ""}Search a process (s or Ctrl/⌘ + K); Enter shows it in the tab, Ctrl/⌘ + Enter opens it in a new tab`}
               onInput=${(e) => { setText(e.target.value); setOpen(true); }} onFocus=${() => setOpen(true)}
               onKeyDown=${onKeyDown} aria-label="Process" />
      </div>
      ${open && html`
        <div class="search-panel">
          <div class="search-filters">
            <${QueryBuilder} query=${filters} setQuery=${setFilters} fields=${fields} />
            ${activeFilters > 0 && html`<button onClick=${() => setFilters(searchQuery())}>Clear filters</button>`}
          </div>
          ${error && html`<div class="error">${error}</div>`}
          ${searching
            ? html`
              <div class="search-meta">${found.total} match${found.total === 1 ? "" : "es"}${found.total > found.results.length ? `, first ${found.results.length} shown` : ""} · ↑↓ Enter</div>
              <div class="search-results" role="listbox">
                ${found.results.map((r, i) => html`
                  <div role="option" aria-selected=${i === active} class=${i === active ? "active" : ""} title=${processTip(r)}
                       onMouseEnter=${() => setActive(i)} onMouseDown=${(e) => { e.preventDefault(); choose(r, e.ctrlKey || e.metaKey); }}>
                    <${ResultName} names=${processNames(r)} words=${words} />
                  </div>`)}
              </div>`
            : html`<div class="search-meta">Type part of an activity name: it fills the first filter above (change its field or add filters: location, product, database…).</div>`}
        </div>`}
    </div>`;
}
// A flow's compartment, a process's location (processes imported from SimaPro have categories too)
const FLOW_NODE_TYPES = ["emission", "natural resource", "economic", "inventory indicator", "social"];
const nodeLabel = (n) => (FLOW_NODE_TYPES.includes(n.type) ? (n.categories || []).join(", ") : n.location);

// Search box over the processes or flows of a project; picking one adds it as an exchange
// The fields the filters of the search of a project can use (what /api/brightway/search reads without opening the datasets)
const NODE_FILTER_FIELDS = { process: ["location", "reference_product", "name", "database"], flow: ["compartment", "subcompartment", "name", "unit", "database"] };

// The search of a process or a flow of the project, for the exchanges of a dataset: words and filters (always shown while
// it is open, as in the search of the top bar), the values of the filters read from the project. ``value``: the name
// of the one chosen, shown in the box as a field as wide as it (the name of an exchange being edited): typing over it
// searches, leaving it keeps it. ``autoFocus``: it takes the focus, open; ``onClose()``: it was left, or one was picked;
// ``startingFilters``: the filters it opens with (its results at once)
function NodePicker({ folder, project, kind, placeholder, onPick, value, label, className = "", autoFocus = false, onClose, startingFilters }) {
  const flows = kind === "resource" || kind === "emission";  // else processes ("waste": those treating one)
  const field = value !== undefined;
  const [text, setText] = useState("");
  const [dirty, setDirty] = useState(false);  // typed in since it took the focus
  const [filters, setFilters] = useState(() => startingFilters || emptyQuery(flows ? "compartment" : "location", "eq"));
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
            ${activeFilters > 0 && html`<button onClick=${() => setFilters(emptyQuery(flows ? "compartment" : "location", "eq"))}>Clear filters</button>`}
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
