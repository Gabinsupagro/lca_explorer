// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { h, render, Fragment, createContext } from "preact";
import { useState, useEffect, useLayoutEffect, useMemo, useRef, useContext } from "preact/hooks";
import htm from "htm";

const html = htm.bind(h);
// A server with several models serves each one under /db/<key>/ (see server.create_multi_app)
const DATABASE = location.pathname.match(/^\/db\/([^/]+)/)?.[1] ?? null;
const API_BASE = DATABASE ? `/db/${DATABASE}` : "";
const STORAGE_KEY = DATABASE ? `lca_viewer.view.${DATABASE}` : "lca_viewer.view";
// Where the source of this version is (GNU AGPL, section 13): a modified version run for others must link to its own source
const SOURCE_URL = "https://github.com/Phurga/lca_explorer";

// ---------------------------------------------------------------- helpers
// The API of the database shown (under /db/<key>/)
// The calculations that only read the model (the rows of a tree, the contributions, the comparison) keep their answer
// for the same question: a panel opened again, or a comparison of what a tab already shows, does not calculate again.
// ``clearAnswers`` when the model changes.
const CACHED = /^\/api\/(rows|global|global\/contributors|flows|flows\/contributors|flows\/of-process|flows\/uncharacterised|compare)$/;
const answers = new Map();  // question -> { promise, value }
const clearAnswers = () => answers.clear();
// A database opens once its results are solved, while its build still reads the exchanges (comments, uncertainty,
// pedigree): bumped when they have arrived, so that the panels showing exchanges ask again
let exchangesStamp = 0;
function request(url, body) {
  const full = url.startsWith("/api/") ? API_BASE + url : url;
  if (body === undefined || !CACHED.test(url)) return serverRequest(full, body);
  const key = full + JSON.stringify(body);
  let entry = answers.get(key);
  if (entry) { answers.delete(key); answers.set(key, entry); return entry.promise; }  // the most recent last
  entry = { promise: null, value: undefined };
  entry.promise = serverRequest(full, body).then((value) => { entry.value = value; return value; }, (e) => { answers.delete(key); throw e; });
  answers.set(key, entry);
  if (answers.size > 120) answers.delete(answers.keys().next().value);
  return entry.promise;
}
// The answer to a question already asked, at once (undefined: not yet)
const peek = (url, body) => (body ? answers.get((url.startsWith("/api/") ? API_BASE + url : url) + JSON.stringify(body))?.value : undefined);
// The answer of the server to ``body`` (asked again when it changes; null: nothing asked), for a component: { data, error }.
// The last answer stays while the next one comes; one asked before is there at once.
function useRequest(url, body) {
  const key = body ? JSON.stringify(body) : null;
  const [state, setState] = useState(() => ({ data: body ? peek(url, body) ?? null : null, error: null }));
  useEffect(() => {
    if (!body) { setState({ data: null, error: null }); return; }
    let live = true;
    setState((s) => ({ ...s, error: null }));
    request(url, body).then((data) => live && setState({ data, error: null }), (e) => live && setState((s) => ({ ...s, error: e.message })));
    return () => { live = false; };
  }, [url, key]);
  return state;
}

// The server's own API (databases loaded, Projects)
async function serverRequest(url, body) {
  const options = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  const response = await fetch(url, options);
  if (!response.ok) {
    let detail = await response.text();
    try { detail = JSON.parse(detail).detail ?? detail; } catch { /* not JSON */ }
    if ((response.status === 404 && detail === "Not Found") || response.status === 405) {  // an unknown route
      detail = `The server does not know this request (${detail}). It is probably running older code: restart it.`;
    }
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return response.json();
}

function fmt(x) {
  if (x === 0) return "0";
  const a = Math.abs(x);
  return a >= 1e4 || a < 1e-3 ? x.toExponential(2) : x.toPrecision(3);
}
// An amount: three digits at most, so scientific notation below 0.01 and from 1000
function fmtAmount(x) {
  if (x === 0) return "0";
  const a = Math.abs(x);
  return a >= 1e3 || a < 0.01 ? x.toExponential(2) : x.toPrecision(3);
}
// A tick of a chart axis, with the rule of the numbers of the tree: scientific from 10 000 and below 0.001
function fmtAxis(v) {
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e4 || a < 1e-3) return v.toExponential(2).replace(/\.?0+e/, "e").replace("e+", "e");
  return String(Number(v.toPrecision(3)));
}
const pct = (x) => `${(x * 100).toFixed(1)}%`;
// The parts of a method's name. Brightway names a method (family, category, indicator…); the methods that come with an
// ecoinvent release (bw2io 0.9) have the release first, their source: ("ecoinvent-3.10.1", family, category, indicator).
// A first part "<name>-<version>" in a name of four parts or more is that source. The methods of the app's library
// (Projects) have "library" first in a model: ("library", family, category, indicator), or "library/<source>" when
// they have a source of their own ("library/ecoinvent-3.10.1").
const METHOD_SOURCE = /^[a-z][\w]*-\d+(\.\d+)+$/i;
function methodPath(m) {
  const source = (m.name.length >= 4 && METHOD_SOURCE.test(m.name[0])) || (m.name.length >= 2 && /^library(\/|$)/.test(m.name[0])) ? m.name[0] : "";
  const rest = source ? m.name.slice(1) : m.name;
  return { source, family: rest[0] ?? "", category: rest[1] ?? "", indicator: rest.slice(2).join(" | "), rest };
}
// A family as the lists group the methods: the family, and its source when it has one (the same family in two releases
// stays apart)
const familyKey = (m) => { const p = methodPath(m); return p.source ? `${p.family} · ${p.source}` : p.family; };
// How the impact methods are named in the results (set in the Methods panel): from parts (the source, the family, the
// category, the indicator, the unit after the name) or from a format of one's own with the
// tokens {source}, {family}, {category}, {indicator} and {unit}
const DEFAULT_NAME_FORMAT = { source: false, family: true, category: true, indicator: true, unit: true, mode: "parts", recipe: "{category} | {indicator} [{unit}]" };
const METHOD_TOKENS = ["source", "family", "category", "indicator", "unit"];
let nameFormat = DEFAULT_NAME_FORMAT;
let nameStamp = "";  // changes with the format, for the memos that hold names
// A format applied: empty brackets and separators left by an empty part are dropped
function applyMethodRecipe(recipe, m) {
  const p = methodPath(m);
  const values = { source: p.source, family: p.family, category: p.category, indicator: p.indicator, unit: m.unit ?? "" };
  return recipe.replace(/\{(\w+)\}/g, (token, key) => (key in values ? values[key] : token))
    .replace(/\[\s*\]|\(\s*\)/g, "").replace(/(\s*\|\s*)+(?=\s*\|)/g, "").replace(/^[\s|,·-]+|[\s|,·-]+$/g, "").replace(/\s+/g, " ").trim();
}
const customName = () => nameFormat.mode === "custom";
// The name of a method without its unit
const methodLabel = (m) => {
  if (customName()) return applyMethodRecipe(nameFormat.recipe.replace(/\s*\[?\{unit\}\]?/g, ""), m) || m.name.join(" | ");
  const p = methodPath(m);
  const parts = [nameFormat.source && p.source, nameFormat.family && p.family, nameFormat.category && p.category, nameFormat.indicator && p.indicator].filter(Boolean);
  return (parts.length ? parts : [m.name.join(" | ")]).join(" | ");
};
// A method with its unit, for the titles and the headers of files
const methodTitle = (m) => (customName() ? applyMethodRecipe(nameFormat.recipe, m) || m.name.join(" | ")
  : `${methodLabel(m)}${nameFormat.unit ? ` [${m.unit}]` : ""}`);
// A method as a row or a bar of the several methods (the family is the same for all of them: not repeated unless asked)
const methodRow = (m) => {
  if (customName()) return applyMethodRecipe(nameFormat.recipe, m) || m.name.join(" | ");
  const p = methodPath(m);
  const parts = [nameFormat.category && p.category, nameFormat.indicator && p.indicator].filter(Boolean);
  return parts.length ? parts.join(" | ") : p.rest.slice(1).join(" | ") || p.family;
};
const productOf = (rowId) => Number(rowId.split("/").pop());
// The reference product of a process row: its label starts with it ("product | name | location")
const productNameOf = (row) => (row.kind === "process" ? row.label.split(" | ")[0] : "");
const truncate = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const UNITS = {
  kilogram: "kg", "kilowatt hour": "kWh", megajoule: "MJ", "cubic meter": "m3", hectare: "ha",
  "ton kilometer": "tkm", "square meter": "m2", "square meter-year": "m2·a", "meter-year": "m·a",
  "cubic meter-year": "m3·a", "kilogram day": "kg·d", "person kilometer": "pkm", "vehicle kilometer": "vkm",
  "metric ton*km": "tkm", meter: "m", kilometer: "km", unit: "unit", hour: "h", litre: "l", "kilo becquerel": "kBq", "standard cubic meter": "Sm3",
};
const unit = (u) => UNITS[u] || (typeof u === "string" && UNITS[u.toLowerCase()]) || u;
const movable = (r) => r.depth > 0 && r.kind !== "others";
// Rows with details: a window (processes, direct emissions, flows) or a members panel (bundles)
const hasDetails = (r) => ["others", "merged", "group", "flow"].includes(r.kind) || !!r.meta;
// Key of a row's custom name: a process or a flow is renamed wherever it appears (by
// activity / flow), a merged or group row where it is; null: cannot be renamed
function labelKey(r) {
  if (r.kind === "process" && r.meta) return `p:${r.meta.index}`;
  if (r.kind === "flow") return `f:${r.flow.index}`;
  if (r.kind === "merged" || r.kind === "group") return `r:${r.id}`;
  return null;
}
// Rows with their custom name (``custom``), others rows' members included
function withLabels(rows, labels) {
  if (!Object.keys(labels).length) return rows;
  return rows.map((r) => {
    const custom = labelKey(r) && labels[labelKey(r)];
    const members = r.members && withLabels(r.members, labels);
    return custom || members ? { ...r, custom: custom || undefined, members: members || r.members } : r;
  });
}

// Inline editor of a row's name: Enter or leaving the field saves, Esc cancels; an empty
// name goes back to the original one
function RenameInput({ value, renamed, onDone }) {
  const input = useRef(null);
  const done = useRef(false);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const finish = (name) => { if (!done.current) { done.current = true; onDone(name); } };
  return html`
    <input class="rename" ref=${input} value=${value} aria-label="New name"
      onClick=${(e) => e.stopPropagation()} onMouseDown=${(e) => e.stopPropagation()}
      onKeyDown=${(e) => { if (e.key === "Enter") finish(e.target.value); else if (e.key === "Escape") { e.stopPropagation(); finish(null); } }}
      onBlur=${(e) => finish(e.target.value)} />
    ${renamed && html`<button class="rename-reset" title="Back to the original name" aria-label="Reset the name"
      onMouseDown=${(e) => { e.preventDefault(); e.stopPropagation(); }}
      onClick=${(e) => { e.stopPropagation(); finish(""); }}>↺</button>`}`;
}
// The row whose children a row is: its parent, or for a row shown inside an expanded
// others row, that row's parent (scope of merges and group rules)
const ownerOf = (r) => (r.parent?.endsWith("/rest") ? r.parent.slice(0, -"/rest".length) : r.parent);
// Shown inside an expanded others row: it can be pinned (taken out of others) rather than moved there
const inOthers = (r) => !!r.parent?.endsWith("/rest");
const compartmentOf = (flow) => [flow.compartment, flow.subcompartment].filter(Boolean).join(", ");
// Share of a row in the tree: of the total score, or of its parent row (the cut-off
// basis switch, "total | parent")
function shareOf(r, byId, rootImpact, basis) {
  const reference = basis === "parent" && r.parent != null ? byId.get(r.parent)?.impacts[0] : rootImpact;
  return reference ? r.impacts[0] / reference : 0;
}
// Cut-off modes (the menu next to the cut-off number). The number is a share in percent,
// except for "top" where it is a count of rows. Shares are shown of the total only for "total".
const CUTOFF_MODES = {
  total: { label: "of total", unit: "%", hint: "Smallest rows, as a share of the total" },
  parent: { label: "of parent", unit: "%", hint: "Smallest rows, as a share of their parent" },
  cumulative: { label: "cumulative", unit: "%", hint: "Largest rows, until this share of the parent" },
  top: { label: "largest", unit: "rows", hint: "This many largest rows" },
};
const CUTOFF_DEFAULTS = { total: 1, parent: 1, cumulative: 90, top: 5 };
const cutoffValue = (value, basis) => (basis === "top" ? value : value / 100);
const shareBasisOf = (basis) => (basis === "total" ? "total" : "parent");
// The reason in the others window, after "N" (N rows are in others because of the cut-off)
const cutoffReason = (value, basis) => ({
  total: `in the bottom ${value} % of the total`,
  parent: `in the bottom ${value} % of their parent`,
  cumulative: `after the largest rows reaching ${value} % of their parent`,
  top: `beyond the ${value} largest`,
})[basis];
// Colour per group: a group row and the rows below it (the nearest group wins) share one
// hue, derived from the rule that made the group (its name, or the field of a group-by
// rule) so that a group keeps its colour when others change, and matches its rule's swatch
const hueOf = (key) => [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
// The colours of the rules (the Settings dialog, kept by the workspace with its rules): ``keys`` are the rules of the set
// in use, in order; the palette gives its colours in that order ("auto": a hue derived from the name), a colour picked for
// a rule (``picked``: key -> "#rrggbb") wins. ``paletteStamp`` changes with any of them, for the memos that hold colours.
let rulePalette = { name: "auto", keys: [], own: {}, picked: {} };
let paletteStamp = "auto";
// The colour of any colour key (see colorKeyOf): a colour picked for it; an exchange type: its own colour, or its place in
// a palette chosen; a rule or a value: see colorOf
function colorFor(key) {
  if (rulePalette.picked[key]) return rulePalette.picked[key];
  if (key.startsWith("type:")) {
    const type = key.slice(5), colors = RULE_PALETTES[rulePalette.name]?.colors || rulePalette.own[rulePalette.name];
    return colors ? colors[Object.keys(FLOW_TYPES).indexOf(type) % colors.length] : FLOW_TYPES[type]?.color || cssVar("--bar");
  }
  return colorOf(key);
}
function colorOf(key) {
  if (rulePalette.picked[key]) return rulePalette.picked[key];
  const colors = RULE_PALETTES[rulePalette.name]?.colors || rulePalette.own[rulePalette.name];
  if (!colors) return `hsl(${hueOf(key)} 55% 52%)`;
  const i = rulePalette.keys.indexOf(key);
  return colors[(i >= 0 ? i : hueOf(key)) % colors.length];
}
// Black or white, whichever reads on ``color``
function textOn(color) {
  const hex = colorHex(color), [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? "#1f1f1f" : "#ffffff";
}
// "#rrggbb" of a colour, for the colour picker
function colorHex(color) {
  if (color.startsWith("#")) return color;
  const [h, s, l] = color.match(/[\d.]+/g).map(Number);
  const f = (n) => {
    const k = (n + h / 30) % 12, a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
// Colour mode "type" (``view.colorBy``): a row is coloured by the kind of exchange it stands for
const FLOW_TYPES = {
  product: { label: "Product", hint: "The process itself: its reference product, an output", color: "hsl(270 45% 58%)" },
  technosphere: { label: "Technosphere input", hint: "Input from another process", color: "hsl(212 65% 52%)" },
  waste: { label: "Waste", hint: "Output to treatment: the waste of the process above, treated by this one", color: "hsl(32 85% 50%)" },
  avoided: { label: "Avoided product", hint: "Negative input from another process: a product the process above replaces (substitution, as in consequential databases)", color: "hsl(320 50% 55%)" },
  resource: { label: "Resource", hint: "Input from nature (biosphere)", color: "hsl(135 45% 42%)" },
  emission: { label: "Emission", hint: "Output to nature (biosphere)", color: "hsl(2 65% 52%)" },
  direct: { label: "Direct", hint: "Direct emissions row: the exchanges with nature of the process above", color: "hsl(178 50% 38%)" },
};
// Columns of the list after the process (right-click the headers to choose); ``exchange``: what the exchange of the row
// says: supplying a process, in the dataset of the process above it; emitting a flow, in the dataset of its emitter
const COLUMNS = [
  { id: "amount", label: "Amount", width: 130 },
  { id: "impact", label: "Impact", width: 90 },
  { id: "share", label: "Share", width: 150 },
  { id: "comment", label: "Comment", width: 260, exchange: true, hint: "Comment on the exchange of the row: supplying a process (in the dataset of the process above it) or emitting a flow (in the dataset of the process emitting it); i: all of it" },
  { id: "uncertainty", label: "Uncertainty", width: 230, exchange: true, hint: "Uncertainty distribution recorded on the exchange (c: with the pedigree and the rest)",
    text: (r) => (r.exchanges || []).map(uncertaintyText).filter(Boolean).join("; ") },
  { id: "pedigree", label: "Pedigree", width: 110, exchange: true, hint: "Pedigree scores of the exchange: reliability, completeness, time, geography, technology",
    text: (r) => (r.exchanges || []).map((e) => e.pedigree && Object.values(e.pedigree).join(",")).filter(Boolean).join("; ") },
  { id: "formula", label: "Formula", width: 160, exchange: true, hint: "Formula of the amount, as recorded",
    text: (r) => (r.exchanges || []).map((e) => e.formula).filter(Boolean).join("; ") },
  { id: "variable", label: "Variable name", width: 130, exchange: true, hint: "Variable name of the exchange, as recorded",
    text: (r) => (r.exchanges || []).map((e) => e["variable name"]).filter(Boolean).join("; ") },
];
const DEFAULT_COLUMNS = ["amount", "impact", "share"];
// First start (nothing kept in the browser yet): the plain reading of a product system, and anything more complex one click
// away for whoever wants it. A tab shows a list with three columns (Comment, Uncertainty… in the columns menu), the rows
// all shown (no cut-off), nothing grouped, full names, no colours, the direct emissions organised by compartment. The page: the left sidebar (processes,
// methods, rules) closed, a tab's window on its Explore panel (see FIRST_PANELS). Once the user
// changes one of them, theirs is kept instead.
const DEFAULT_VIEW_COLUMNS = DEFAULT_COLUMNS;
const DEFAULT_CUTOFF = 0;
// The options of a tab's view, with their defaults: the preferences, the view files and the tabs' kept state follow this
// list (a switch is kept as "1"/"0", a list as JSON, a text as it is)
const DEFAULT_VIEW = {
  naming: "full", organize: "none", organizeFlows: "compartment", hideOthers: false, groupProducts: false, groupByRules: false, groupSubstance: false,
  groupCompartment: false, groupSubcompartment: false, groupFields: [], collapseSingletons: false, groupColors: false, colorBy: "group",
  columns: DEFAULT_VIEW_COLUMNS,
};
// The options the rows of a tree depend on (sent to /api/rows): kept with each tab, for the comparison of the tabs' trees
const TREE_OPTIONS = ["groupProducts", "groupByRules", "groupSubstance", "groupCompartment", "groupSubcompartment", "groupFields", "collapseSingletons"];
const pick = (object, keys) => Object.fromEntries(keys.filter((k) => k in object).map((k) => [k, object[k]]));
// The rules a workspace starts with
const DEFAULT_RULE_LABELS = ["Transport", "Electricity", "Heat & fuels", "Infrastructure", "Waste treatment"];
const defaultRules = () => DEFAULT_RULE_LABELS.map((label) => ({ scope: "*", ...PRESETS.find((q) => q.label === label).rule }));
const columnText = (c, r) => (c.text ? c.text(r) : r[c.id]) || "";
const fromNature = (compartment) => /resource/i.test(compartment || "");
// The type of a row (a key of FLOW_TYPES); none for an others row. A group or merged row takes the type of its first member.
function flowTypeOf(r) {
  if (r.kind === "others") return null;
  if (r.kind === "direct") return "direct";
  if (r.kind === "flow") return fromNature(r.flow.compartment) ? "resource" : "emission";
  if (r.depth === 0) return "product";
  const part = r.parts?.[0];
  if (part?.flow !== undefined) return fromNature(part.location) ? "resource" : "emission";
  if (r.kind === "process" ? r.waste : part?.waste) return "waste";
  // a negative input of a product (not a waste): an avoided product
  return (r.kind === "process" ? r.amount : part ? part.amount : r.amount) < 0 ? "avoided" : "technosphere";
}
// Organise by: below each row, its rows in sections, the list showing a heading for each; nothing is summed or hidden
// (Group by makes rows). One choice for the rows below a process (``view.organize``) and one for the elementary flows of
// a direct emissions row (``view.organizeFlows``), "none" for neither. *Type*: the sections of the form of a new process
// (and the flow type colours), in that order; the others are in the order of their largest row. The others rows come
// last, with no heading.
const ORGANIZE = { type: "Type", location: "Location", activity_type: "Activity type" };
const ORGANIZE_HINTS = { type: "Sections by exchange type: inputs from technosphere, direct emissions, waste…", location: "Sections by location",
  activity_type: "Sections by activity type (market, production…)" };
const ORGANIZE_FLOWS = { compartment: "Compartment", subcompartment: "Subcompartment", type: "Type" };
const ORGANIZE_FLOWS_HINTS = { compartment: "Direct emissions in sections by compartment: air, water, soil, natural resource",
  subcompartment: "Direct emissions in sections by compartment and subcompartment", type: "Direct emissions in sections: inputs from nature, emissions" };
const SPLIT_SECTIONS = [
  ["technosphere", "Inputs from technosphere"], ["resource", "Inputs from nature"], ["emission", "Emissions"],
  ["direct", "Direct emissions"], ["waste", "Waste to treatment"], ["avoided", "Avoided products"],
];
const SECTION_LABELS = Object.fromEntries(SPLIT_SECTIONS);
const SECTION_RANK = { ...Object.fromEntries(SPLIT_SECTIONS.map(([key], i) => [key, i])), rest: SPLIT_SECTIONS.length };  // the others rows last, with no heading of their own
// A row of elementary flows: a flow, or a group of them (below a direct emissions row)
const isFlowRow = (r) => r.kind === "flow" || r.parts?.[0]?.flow !== undefined;
// The section of a row, as the options organise it: { key, label } (key "others": an others row), none when not organised
function sectionOf(r, view) {
  if (r.kind === "others") return { key: "others", label: null };
  const flows = isFlowRow(r);
  const by = flows ? view.organizeFlows : view.organize;
  if (!by || by === "none" || r.depth === 0) return null;
  if (by === groupingOf(view)[flows ? "flows" : "processes"]) return null;  // grouped by it already: a heading per group row says nothing more
  if (by === "type") { const type = flowTypeOf(r); return { key: type, label: SECTION_LABELS[type] }; }
  if (!flows && r.kind === "direct") return { key: "direct", label: SECTION_LABELS.direct };
  const first = flows ? r.flow || r.parts[0] : r.meta || r.parts?.[0] || r.metas?.[0] || {};
  const value = by === "subcompartment" ? [first.compartment, first.subcompartment || "unspecified"].filter(Boolean).join(" · ")
    : (by === "location" && r.kind === "process" ? r.location : null) ?? first[by];
  const text = value || `no ${flows ? FLOW_FIELD_LABELS[by] || by : fieldLabel(by, false)}`;
  return { key: `${by}:${text}`, label: text };
}
const organizing = (view) => (view.organize && view.organize !== "none") || (view.organizeFlows && view.organizeFlows !== "none");
// The groups of the flows of a direct emissions row asked for by the options of the view (Group by substance, by
// compartment): rules on the elementary flows, applied after the others
const flowRulesOf = (view) => [
  ...(view.groupSubstance ? [{ by: "name", target: "flows", scope: "*", plain: true }] : []),
  ...(view.groupCompartment ? [{ by: "compartment", target: "flows", scope: "*", plain: true }] : []),
  ...(view.groupSubcompartment ? [{ by: "subcompartment", target: "flows", scope: "*", plain: true }] : []),
  // the fields of the By... menu: groups of processes by their location, activity type...
  ...(view.groupFields || []).map((by) => ({ by, scope: "*", plain: true })),
];
// Group by: the one grouping of the processes ("product", a field of the By… menu, or null) and of the flows ("name",
// "compartment", "subcompartment", or null) a view applies. A view saved when several could be chosen applies the first
// the server tries (the fields before the product; substance, compartment, subcompartment): ``oneGrouping`` keeps it.
function groupingOf(view) {
  const fields = view.groupFields || [];
  return {
    processes: fields[0] ?? (view.groupProducts ? "product" : null),
    flows: view.groupSubstance ? "name" : view.groupCompartment ? "compartment" : view.groupSubcompartment ? "subcompartment" : null,
  };
}
const processGrouping = (k) => ({ groupProducts: k === "product", groupFields: k && k !== "product" ? [k] : [] });
const flowGrouping = (k) => ({ groupSubstance: k === "name", groupCompartment: k === "compartment", groupSubcompartment: k === "subcompartment" });
const oneGrouping = (view) => { const g = groupingOf(view); return { ...view, ...processGrouping(g.processes), ...flowGrouping(g.flows) }; };
// Views kept before Organise by: *Split by type* organised the rows by type
const withOrganize = (view, kept) => (kept.splitByType && !("organize" in kept) ? { ...view, organize: "type", organizeFlows: "type" } : view);
// Hide others: the others rows and what an expanded one shows below it (its members, and their own rows). The rows are
// in display order, so what is below a row is what follows it, deeper.
function withoutOthers(rows) {
  const out = [];
  let below = null;  // depth of the others row whose rows are being skipped
  for (const r of rows) {
    if (below !== null && r.depth > below) continue;
    below = r.kind === "others" ? r.depth : null;
    if (below === null) out.push(r);
  }
  return out;
}
// The rows with the rows below each row ordered by section (the order inside a section is kept): the sections of a type
// in their order, the others in the order of their first row (the rows come largest first)
function splitRows(rows, view) {
  const below = new Map();
  for (const r of rows) {
    if (!below.has(r.parent)) below.set(r.parent, []);
    below.get(r.parent).push(r);
  }
  const out = [];
  const place = (r) => {
    out.push(r);
    const first = new Map();
    const rank = (c) => {
      const section = sectionOf(c, view);
      if (!section) return 0;
      if (section.key === "others") return 2e9;
      if (section.key === "direct" && view.organize !== "type") return 1e9;  // by location…: the direct emissions after the processes
      if (section.key in SECTION_RANK) return SECTION_RANK[section.key];
      if (!first.has(section.key)) first.set(section.key, SPLIT_SECTIONS.length + first.size);
      return first.get(section.key);
    };
    (below.get(r.id) || []).map((c) => [rank(c), c]).sort((a, b) => a[0] - b[0]).forEach(([, c]) => place(c));
  };
  rows.filter((r) => r.parent == null || !rows.some((q) => q.id === r.parent)).forEach(place);
  return out;
}
// Color by (one mode at a time): "group" (the rules of the Rules panel), "type" (of exchange), or a value of the row:
// "location", "activity_type" (processes), "compartment" (elementary flows). ``view.groupColors`` false: none.
const COLOR_MODES = { group: "Rules", type: "Type", location: "Location", activity_type: "Activity type", compartment: "Compartment" };
const COLOR_HINTS = { group: "By your rules: a group and the rows below it take its rule's colour", type: "By exchange type: technosphere, waste, emissions…",
  location: "Processes by their location", activity_type: "Processes by their activity type", compartment: "Direct emissions by compartment" };
const colorModeOf = (view) => (view.groupColors ? view.colorBy || "group" : "none");
// What gives a row its colour in ``mode``: { key (of colorFor, and of the colours picked), name (the legend's) }, or none
function colorKeyOf(r, mode) {
  if (r.kind === "others" || mode === "none") return null;
  if (mode === "group") return r.rule ? { key: r.rule, name: r.rule } : null;
  if (mode === "type") { const t = flowTypeOf(r); return t ? { key: `type:${t}`, name: FLOW_TYPES[t].label } : null; }
  const flows = isFlowRow(r);
  if (mode === "compartment") {
    const value = flows ? (r.flow || r.parts[0]).compartment : null;
    return value ? { key: `compartment:${value}`, name: value } : null;
  }
  if (flows || r.kind === "direct") return null;
  const first = r.meta || r.parts?.[0] || r.metas?.[0];
  const value = (mode === "location" && r.kind === "process" ? r.location : null) ?? first?.[mode];
  return value ? { key: `${mode}:${value}`, name: value } : null;
}
// The colour of each row (row id -> colour), empty with no colours. By rules, the rows below a group take its colour.
function groupColors(rows, view) {
  const colors = new Map();
  const mode = colorModeOf(view);
  if (mode === "none") return colors;
  for (const r of rows) {
    const found = colorKeyOf(r, mode);
    if (found) colors.set(r.id, colorFor(found.key));
    else if (mode === "group" && colors.has(r.parent)) colors.set(r.id, colors.get(r.parent));
  }
  return colors;
}
// The colours in use in ``rows``, once each, in the order of the rows: [{ key, name, color }]
function colorLegend(rows, view) {
  const mode = colorModeOf(view), seen = new Map();
  for (const r of rows) {
    const found = colorKeyOf(r, mode);
    if (found && !seen.has(found.key)) seen.set(found.key, { ...found, color: colorFor(found.key) });
  }
  return [...seen.values()];
}
// Amount column of a row: product supplied, waste treated, or elementary flow emitted
function rowAmount(r) {
  if (r.kind === "merged" || r.kind === "group" || r.kind === "flow") return r.unit ? `${fmtAmount(r.amount)} ${unit(r.unit)}` : "";
  if (r.kind !== "process") return "";
  return r.waste ? `${fmtAmount(-r.amount)} ${unit(r.unit)} treated` : `${fmtAmount(r.amount)} ${unit(r.unit)}`;
}
// Rows made of processes: a process, a merged process, a group of processes (not of flows)
const ofProcesses = (r) => r.kind === "process" || r.kind === "merged" || (r.kind === "group" && !!r.products);
// Status bar totals of the selected processes, merged processes and groups of processes
// included (a group or merged row counts its member processes): amounts per unit (waste as
// treated, as in the Amount column; units are not added together) and the summed impact. A row
// inside another selected row is left out: its impact is already in that row's cumulative one.
function selectedProcessTotals(byId, selection) {
  const inSelectedRow = (r) => {
    for (let p = byId.get(r.parent); p; p = byId.get(p.parent)) if (ofProcesses(p) && selection.has(p.id)) return true;
    return false;
  };
  const counted = [...selection].map((id) => byId.get(id))
    .filter((r) => r && ofProcesses(r) && !inSelectedRow(r));
  const amounts = new Map();
  let count = 0;
  for (const r of counted) {
    for (const p of r.parts || [r]) {
      const key = p.waste ? `${unit(p.unit)} treated` : unit(p.unit);
      amounts.set(key, (amounts.get(key) || 0) + (p.waste ? -p.amount : p.amount));
      count++;
    }
  }
  return {
    count,
    amounts: [...amounts].map(([u, n]) => `${fmtAmount(n)} ${u}`).join(" + "),
    impact: counted.reduce((sum, r) => sum + r.impacts[0], 0),
  };
}

function shortLabel(row, byId) {
  if (row.custom) return row.custom;
  if (row.kind === "direct") {
    const parent = byId.get(row.parent);
    return `direct: ${parent ? shortLabel(parent, byId) : ""}`;
  }
  if (row.kind === "process") {
    const [, name, location] = row.label.split(" | ");
    return `${name} (${location})`;
  }
  if (row.kind === "others") {
    const parent = byId.get(row.parent);
    return `others under ${parent ? shortLabel(parent, byId) : ""}`;
  }
  return row.label;
}

function frontier(rows) {
  return rows.filter((r) => !(r.expandable && r.expanded));
}

// A CSV file: the ``comments`` first (# …), the ``header``, then the ``rows`` (a number as it is, a text quoted)
const csvQuote = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
function downloadCsv(filename, header, rows, comments = []) {
  const line = (cells) => cells.map((v) => (typeof v === "number" ? String(v) : csvQuote(v))).join(",");
  download(filename, [...comments.map((c) => `# ${c}`), line(header), ...rows.map(line)].join("\n"), "text/csv");
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

// The single view saved before tabs existed (read once, to open it as the first tab)
function loadSaved() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch { return null; }
}
function loadPreference(name, fallback) {
  try { return localStorage.getItem(`lca_viewer.${name}`) || fallback; } catch { return fallback; }
}
function savePreference(name, value) {
  try { localStorage.setItem(`lca_viewer.${name}`, value); } catch { /* storage unavailable */ }
}

function describePredicate(p) {
  if (!p) return "";
  if (p.all) return p.all.map(describePredicate).join(" and ");
  if (p.any) return p.any.map(describePredicate).join(" or ");
  if (p.not) return `not (${describePredicate(p.not)})`;
  if (p.products) return `${p.products.length} selected processes`;
  if (p.flows) return `${p.flows.length} selected flows`;
  const value = Array.isArray(p.value) ? p.value.join(", ") : p.value;
  if (NUMBER_FIELDS.has(p.field)) return `${p.field} ${(NUMBER_OPS.find(([op]) => op === p.op) || [, p.op])[1]} ${value}`;
  return `${p.field} ${p.op} "${value}"`;
}

const PALETTE = [
  "#2f7d6d", "#d1793f", "#5b6fb5", "#c9a227", "#9c5a9e", "#4f9fc4", "#b5525c",
  "#7a9a3a", "#8c6d52", "#4c8a8f", "#d4a0c0", "#777777",
];
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const RULE_PALETTES = {
  auto: { label: "Automatic", hint: "A hue derived from each rule's or value's name; the exchange types their own colours", colors: null },
  categorical: { label: "Categorical", hint: "The colours of the charts", colors: PALETTE.slice(0, 11) },
  safe: { label: "Colour-blind safe", hint: "Eight colours told apart by most kinds of colour blindness (Okabe-Ito)",
    colors: ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#999999"] },
  vivid: { label: "Vivid", hint: "Saturated, far apart",
    colors: ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#46c0c0", "#f032e6", "#9aaa00", "#008080", "#9a6324"] },
  soft: { label: "Soft", hint: "Pastel, for many groups",
    colors: ["#8dd3c7", "#bebada", "#fb8072", "#80b1d3", "#fdb462", "#b3de69", "#fccde5", "#bc80bd", "#ccebc5", "#ffed6f"] },
  earth: { label: "Earth", hint: "Greens, browns and ochres",
    colors: ["#6b8e23", "#8b5a2b", "#cd853f", "#2e8b57", "#a0522d", "#bdb76b", "#556b2f", "#d2b48c", "#8fbc8f", "#b8860b"] },
};

// ---------------------------------------------------------------- number input
// Applies the value while typing (after a short pause), not only on blur/Enter
function NumberInput({ value, onValue, min, max, step, delay = 400, ...props }) {
  const [text, setText] = useState(String(value));
  const timer = useRef(null);
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]);
  function commit(raw) {
    clearTimeout(timer.current);
    const x = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(x)) return;
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, x));
    if (clamped !== value) onValue(clamped);
  }
  return html`<input type="number" value=${text} min=${min} max=${max} step=${step} ...${props}
    onInput=${(e) => { const raw = e.target.value; setText(raw); clearTimeout(timer.current); timer.current = setTimeout(() => commit(raw), delay); }}
    onChange=${(e) => commit(e.target.value)}
    onBlur=${() => setText(String(value))} />`;
}

// ---------------------------------------------------------------- chart
// ``exportRef``: where the chart is given to its export menu
function Chart({ option, height = 420, onClick, exportRef }) {
  const ref = useRef(null);
  const chart = useRef(null);
  const clickHandler = useRef(onClick);
  clickHandler.current = onClick;
  useEffect(() => {
    chart.current = echarts.init(ref.current);
    if (exportRef) exportRef.current = chart.current;
    chart.current.on("click", (e) => clickHandler.current?.(e));
    const observer = new ResizeObserver(() => chart.current.resize());
    observer.observe(ref.current);
    return () => { observer.disconnect(); if (exportRef) exportRef.current = null; chart.current.dispose(); };
  }, []);
  useEffect(() => { chart.current?.setOption(option, true); }, [option]);
  return html`<div class="chart" style=${{ height: `${height}px` }} ref=${ref}></div>`;
}

function baseOption() {
  const text = cssVar("--text"), muted = cssVar("--muted"), border = cssVar("--border");
  return {
    color: PALETTE,
    textStyle: { color: text, fontFamily: cssVar("--font") },
    grid: { left: 8, right: 64, top: 36, bottom: 8, containLabel: true },
    tooltip: { trigger: "item", confine: true },
    xAxis: { axisLabel: { color: muted, formatter: fmtAxis, hideOverlap: true }, splitLine: { lineStyle: { color: border } } },
    yAxis: { axisLabel: { color: text }, axisLine: { lineStyle: { color: border } } },
  };
}

// ---------------------------------------------------------------- shared query builder
// Used both by the process search and by the grouping rules, so filters read the same everywhere.
const OPS = [["contains", "contains"], ["eq", "is"], ["ne", "is not"], ["in", "is one of"], ["startswith", "starts with"], ["regex", "matches regex"]];
// The operators of a number (the amount of an exchange)
const NUMBER_OPS = [["lt", "<"], ["le", "≤"], ["gt", ">"], ["ge", "≥"], ["eq", "="], ["ne", "≠"]];
const NUMBER_FIELDS = new Set(["exchange_amount"]);
const opsOf = (field) => (NUMBER_FIELDS.has(field) ? NUMBER_OPS : OPS);
// The fields of the exchange that brings a row in (rules of the tree only): its type (technosphere, avoided product, waste;
// resource, emission for a flow) and its amount, as recorded in the dataset of the process above, per unit of its product
const EXCHANGE_FIELDS = new Set(["exchange_type", "exchange_amount"]);
const usesExchange = (p) => !!p && (p.all || p.any ? (p.all || p.any).some(usesExchange) : p.not ? usesExchange(p.not) : EXCHANGE_FIELDS.has(p.field));
const FIELD_LABELS = {
  name: "activity name", reference_product: "product", location: "location", unit: "unit",
  activity_type: "activity type", isic: "ISIC class", isic_division: "ISIC division",
  cpc: "CPC class", cpc_section: "CPC section", database: "database",
  exchange_type: "exchange type", exchange_amount: "exchange amount",
};
// flow_type: "product" or "waste" (the sign of what the process produces), not a type of elementary flow
FIELD_LABELS.flow_type = "product / waste";
const FLOW_FIELD_LABELS = { name: "substance", compartment: "compartment", subcompartment: "subcompartment", unit: "unit", database: "database",
  exchange_type: "exchange type", exchange_amount: "exchange amount" };
const fieldLabel = (f, flows) => (flows ? FLOW_FIELD_LABELS[f] : FIELD_LABELS[f]) || f;
let conditionIds = 0;

// ``source``: where the values of the fields come from, when not the open model: ``{ options(field, text, limit) }``
// giving ``{ items: [{ value, name?, count }], named, total }`` (the edit-mode search reads its project)
function useValues(field, text, flows, source) {
  const [values, setValues] = useState([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      (source
        ? source.options(field, text, 100).then((r) => r.items.map((i) => i.value))
        : request(`/api/values/${field}?q=${encodeURIComponent(text)}&limit=100${flows ? "&target=flows" : ""}`)
      ).then(setValues).catch(() => setValues([]));
    }, 150);
    return () => clearTimeout(timer);
  }, [field, text, flows, source]);
  return values;
}

// The (i) of a filter condition: what its field can hold. Locations come with the country or region (to find the
// code of a country), ISIC and CPC with the names of their codes, the others with their values and how many
// activities have each. A short list (unit, activity type, …) also shows when the pointer rests on the button;
// a click keeps any list open, with a box to search it, and a click on a row fills the value in.
// Children drawn in a box of the page itself (not clipped or moved by a transformed parent such as the search
// panel). Mouse presses in it stay in it, so that the panels closing on a press elsewhere keep their place.
function BodyPortal({ children }) {
  const host = useRef(null);
  if (!host.current) {
    host.current = document.createElement("div");
    host.current.addEventListener("mousedown", (e) => e.stopPropagation());
  }
  useEffect(() => {
    document.body.appendChild(host.current);
    return () => { render(null, host.current); host.current.remove(); };
  }, []);
  useEffect(() => { render(children, host.current); });
  return null;
}

// A window with an explanation when the pointer rests on an element, drawn on the page (not clipped by the panel it is in):
// ``const [props, window] = useTip(text)``, the props go on the element, the window next to it
// ``aligned``: the window starts where the header of the (i) starts, under it (not where the (i) is)
const TIP_HEADERS = "h3, h4, h5, legend, .fold-head, .view-group, .details-head, .info-title, label, .row";
function useTip(text, aligned = true) {
  const [box, setBox] = useState(null);
  const leave = useRef(null);
  const props = {
    onMouseEnter: (e) => {
      clearTimeout(leave.current);
      const own = e.currentTarget.getBoundingClientRect();
      const header = aligned ? e.currentTarget.closest(TIP_HEADERS) : null;
      setBox(header ? { left: header.getBoundingClientRect().left, bottom: own.bottom } : own);
    },
    onMouseLeave: () => { leave.current = setTimeout(() => setBox(null), 80); },
  };
  const width = Math.min(360, window.innerWidth - 16);
  const popover = box && html`<${BodyPortal}>
    <div class="tip" role="tooltip" style=${{ left: `${Math.max(8, Math.min(box.left, window.innerWidth - width - 8))}px`, top: `${box.bottom + 6}px`, width: `${width}px` }}>${text}</div>
  <//>`;
  return [props, popover];
}

// A tab whose name has its explanation in a popover
function TabButton({ tip, children, ...props }) {
  const [tipProps, popover] = useTip(tip, false);
  return html`<button ...${props} ...${tipProps}>${children}</button>${popover}`;
}

// A small (i) with an explanation in a popover
function Popover({ text, label = "What this is" }) {
  const [tipProps, popover] = useTip(text);
  return html`<button class="help-btn" aria-label=${label} ...${tipProps}>i</button>${popover}`;
}

// ---------------------------------------------------------------- notices and states
// The empty state: what a list, a panel or the page says when it has nothing to show, or while it waits (``busy``: an
// animated mark before the text). ``inline``: a short grey line at the top of a panel, not a box in its middle.
function EmptyState({ busy = false, inline = false, title, children }) {
  return html`<div class=${`empty ${inline ? "inline" : ""} ${busy ? "busy" : ""}`} role=${busy ? "status" : "note"} title=${title}>
    ${busy && html`<span class="spinner" aria-hidden="true"></span>`}${children}</div>`;
}
// A notice: a message, with an action (``action`` and ``onAction``: Undo), that goes away by itself (after ``timeout``
// ms, paused while the pointer is on it) or with its ×. ``place``: "page" (at the bottom of the page: a tab or a pane
// closed) or "tree" (above the tree: a cut-off change, Reset view). A new message starts its time again.
const NOTICE_TIME = 12000;
function Notice({ message, action, onAction, onDismiss, place = "page", timeout = NOTICE_TIME }) {
  const timer = useRef(null);
  const start = () => { clearTimeout(timer.current); timer.current = setTimeout(onDismiss, timeout); };
  useEffect(() => { start(); return () => clearTimeout(timer.current); }, [message]);
  return html`
    <div class=${`notice at-${place}`} role="status" onMouseEnter=${() => clearTimeout(timer.current)} onMouseLeave=${start}>
      <span class="notice-text">${message}</span>
      ${action && html`<button class="notice-action" onClick=${() => { clearTimeout(timer.current); onAction(); }}>${action}</button>`}
      <button class="notice-close" onClick=${onDismiss} aria-label="Dismiss" title="Dismiss">×</button>
    </div>`;
}
// A status of the top bar: something under way (``kind`` "busy": an animated mark) or that failed ("failed"); the
// details in its tooltip
function Status({ kind = "busy", title, children }) {
  return html`<span class=${`status ${kind}`} role="status" title=${title}>${kind === "busy" && html`<span class="spinner" aria-hidden="true"></span>`}${children}</span>`;
}

const SHORT_FIELDS = new Set(["unit", "activity_type", "flow_type", "database", "compartment", "exchange_type"]);
// ISIC and CPC classes are written "code:name" in the data, so a code is matched on the start of it
const CLASS_FIELDS = new Set(["isic", "cpc"]);

// What the fields of the conditions are (``schema``): the database's by default (``databaseSchema``: the search, the
// rules; their values from the server, or from ``source``), or the columns of a list (``listSchema``). { label(field),
// ops(field): [[op, label]], number(field), short(field): its values also show on hover, classes(field): ISIC and CPC
// codes (matched on their start), help(field): it has an (i), next(): the condition that "+ condition" adds,
// placeholder?(field, op) }
const databaseSchema = (flows) => ({
  label: (f) => fieldLabel(f, flows), ops: opsOf, number: (f) => NUMBER_FIELDS.has(f), short: (f) => SHORT_FIELDS.has(f),
  classes: (f) => CLASS_FIELDS.has(f), help: (f) => !NUMBER_FIELDS.has(f), next: () => newCondition(flows ? "compartment" : "location", "eq"),
});

function FieldHelp({ condition, flows, source, onPick, schema = databaseSchema(flows) }) {
  const { field } = condition;
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const [text, setText] = useState("");
  const [found, setFound] = useState(null);
  const [at, setAt] = useState(null);
  const button = useRef(null), leave = useRef(null), focusInput = useRef((el) => el && el.focus());
  const short = schema.short(field);
  const shown = pinned || (short && hover);
  useEffect(() => { setFound(null); setText(""); setPinned(false); setHover(false); }, [field]);
  useEffect(() => {
    if (!shown) return;
    const box = button.current.getBoundingClientRect();
    const width = Math.min(400, window.innerWidth - 16), top = box.bottom + 4;
    setAt({ left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)), top, width, maxHeight: Math.max(160, window.innerHeight - top - 12) });
  }, [shown]);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => {
      (source ? source.options(field, text, 300) : request(`/api/options/${field}?q=${encodeURIComponent(text)}&limit=300${flows ? "&target=flows" : ""}`))
        .then(setFound).catch(() => setFound({ items: [], total: 0, named: false }));
    }, found ? 150 : 0);
    return () => clearTimeout(timer);
  }, [shown, field, text, flows, source]);
  useEffect(() => {
    if (!pinned) return;
    const away = (e) => { if (!button.current?.parentElement.contains(e.target)) setPinned(false); };  // presses in the menu do not get here
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); setPinned(false); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [pinned]);
  const pick = (item) => {
    onPick(item);
    setPinned(false);
    setHover(false);
  };
  const items = found?.items || [];
  return html`
    <span class="help" onMouseEnter=${() => { clearTimeout(leave.current); setHover(true); }}
          onMouseLeave=${() => { clearTimeout(leave.current); leave.current = setTimeout(() => setHover(false), 200); }}>
      <button ref=${button} class=${`help-btn action ${pinned ? "on" : ""}`} aria-label=${`Values of ${schema.label(field)}`} aria-expanded=${shown}
        title=${schema.classes(field) || field === "location" || field.endsWith("division") || field.endsWith("section") ? "Codes and what they stand for" : "The values of this field"}
        onClick=${() => setPinned(!pinned)}>?</button>
      ${shown && at && html`<${BodyPortal}>
        <div class="help-menu" role="dialog" aria-label=${`Values of ${schema.label(field)}`}
             onMouseEnter=${() => { clearTimeout(leave.current); setHover(true); }}
             onMouseLeave=${() => { clearTimeout(leave.current); leave.current = setTimeout(() => setHover(false), 200); }}
             style=${{ left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, maxHeight: `${at.maxHeight}px` }}>
          ${!short && html`<input ref=${focusInput.current} placeholder=${found?.named ? "Search a code or a name" : "Search"} value=${text} onInput=${(e) => setText(e.target.value)} aria-label="Search the values" />`}
          <div class="help-list">
            ${!found ? html`<div class="muted help-note">…</div>`
              : !items.length ? html`<div class="muted help-note">No value${text ? " matches" : ""}.</div>`
              : html`<table>${items.map((it) => html`
                  <tr key=${it.value} onClick=${() => pick(it)} title=${it.full || it.value}>
                    <td class="code">${it.value}</td>
                    ${found.named && html`<td class="what">${it.name}</td>`}
                    <td class="num muted">${it.count}</td>
                  </tr>`)}</table>`}
          </div>
          ${found && found.total > items.length && html`<div class="muted help-note">${items.length} of ${found.total}: search to narrow the list.</div>`}
        </div><//>`}
    </span>`;
}

function Condition({ condition, fields, flows, source, onChange, onRemove, schema = databaseSchema(flows) }) {
  const listId = useMemo(() => `values-${++conditionIds}`, []);
  // For "is one of", suggest values for the item being typed
  const typed = condition.op === "in" ? condition.value.split(",").pop().trim() : condition.value;
  const values = useValues(condition.field, typed, flows, source);
  // A value chosen in the (i): added to the list of "is one of"; for ISIC and CPC the code, matched on its start
  // (the data reads "0111:Growing of …"; "is not" has to be given the whole text)
  const pick = (item) => {
    const { field, op, value } = condition;
    if (schema.classes(field)) {
      if (op === "ne") onChange({ ...condition, value: item.full });
      else onChange({ ...condition, value: item.value, op: op === "contains" || op === "regex" ? op : "startswith" });
    } else if (op === "in") {
      const list = value.split(",").map((v) => v.trim()).filter(Boolean);
      onChange({ ...condition, value: (list.includes(item.value) ? list : [...list, item.value]).join(", ") });
    } else onChange({ ...condition, value: item.value });
  };
  return html`
    <div class="row condition">
      <select value=${condition.field} aria-label="Field" onChange=${(e) => {
        const field = e.target.value, ops = schema.ops(field);
        onChange({ ...condition, field, op: ops.some(([op]) => op === condition.op) ? condition.op : ops[0][0] });
      }}>
        ${fields.map((f) => html`<option value=${f}>${schema.label(f)}</option>`)}
      </select>
      <select value=${condition.op} onChange=${(e) => onChange({ ...condition, op: e.target.value })} aria-label="Operator">
        ${schema.ops(condition.field).map(([op, label]) => html`<option value=${op}>${label}</option>`)}
      </select>
      <input value=${condition.value} list=${listId} placeholder=${schema.placeholder?.(condition.field, condition.op)
               ?? (condition.op === "in" ? "a, b, c" : schema.number(condition.field) ? "number" : "value")}
             inputmode=${schema.number(condition.field) ? "decimal" : undefined}
             onInput=${(e) => onChange({ ...condition, value: e.target.value })} aria-label="Value" />
      <datalist id=${listId}>
        ${values.map((v) => html`<option value=${condition.op === "in" ? condition.value.replace(/[^,]*$/, (condition.value.includes(",") ? " " : "") + v) : v} />`)}
      </datalist>
      ${schema.help(condition.field) && html`<${FieldHelp} condition=${condition} flows=${flows} source=${source} schema=${schema} onPick=${pick} />`}
      <button onClick=${onRemove} aria-label="Remove condition">×</button>
    </div>`;
}

function QueryBuilder({ query, setQuery, fields, flows, source, schema = databaseSchema(flows) }) {
  const { conditions, combinator } = query;
  const update = (patch) => setQuery({ ...query, ...patch });
  return html`
    <div class="query-builder">
      ${conditions.length > 1 && html`
        <div class="row">Match
          <select value=${combinator} onChange=${(e) => update({ combinator: e.target.value })} aria-label="Combine conditions">
            <option value="all">all conditions</option><option value="any">any condition</option>
          </select></div>`}
      ${conditions.map((c, i) => html`
        <${Condition} key=${c.id} condition=${c} fields=${fields} flows=${flows} source=${source} schema=${schema}
          onChange=${(next) => update({ conditions: conditions.map((x, j) => (j === i ? next : x)) })}
          onRemove=${() => update({ conditions: conditions.filter((_, j) => j !== i) })} />`)}
      <div class="row"><button type="button" onClick=${() => update({ conditions: [...conditions, schema.next()] })}>+ condition</button></div>
    </div>`;
}

const newCondition = (field = "name", op = "contains", value = "") => ({ id: ++conditionIds, field, op, value });
const emptyQuery = (field, op) => ({ combinator: "all", conditions: [newCondition(field, op)] });

function toPredicate({ conditions, combinator }) {
  const parts = conditions.filter((c) => c.value.trim()).map((c) => ({
    field: c.field, op: c.op,
    value: c.op === "in" ? c.value.split(",").map((v) => v.trim()).filter(Boolean)
      : NUMBER_FIELDS.has(c.field) ? Number(c.value.trim().replace(",", ".")) : c.value.trim(),
  })).filter((p) => !(NUMBER_FIELDS.has(p.field) && Number.isNaN(p.value)));
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  return { [combinator]: parts };
}

// ---------------------------------------------------------------- process search
function Highlight({ text, words }) {
  if (!words.length || !text) return text;
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return text.split(pattern).map((part, i) => (i % 2 ? html`<mark>${part}</mark>` : part));
}

// The box of the top bar is the value of the first filter, which starts as "activity name contains …": what is typed
// there fills it in (and the other way round); the other filters narrow the search
const searchQuery = () => emptyQuery("name", "contains");
function ProcessSearch({ root, onSelect, fields }) {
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
        <input placeholder=${current || "Search a process: name, product, location…"} value=${text}
               title=${`${current ? `${current} — ` : ""}Search a process (s or Ctrl/⌘ + K); Enter shows it in the tab, Ctrl/⌘ + Enter opens it in a new tab`}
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
                  <div role="option" aria-selected=${i === active} class=${i === active ? "active" : ""}
                       onMouseEnter=${() => setActive(i)} onMouseDown=${(e) => { e.preventDefault(); choose(r, e.ctrlKey || e.metaKey); }}>
                    <div><b><${Highlight} text=${r.name} words=${words} /></b> <span class="loc-chip">${r.location}</span></div>
                    <small><${Highlight} text=${r.reference_product} words=${words} /> · ${unit(r.unit)}</small>
                  </div>`)}
              </div>`
            : html`<div class="search-meta">Type part of an activity name: it fills the first filter above (change its field or add filters: location, product, ISIC…).</div>`}
        </div>`}
    </div>`;
}

// Started on your own computer (lca_explorer), the server stops with its last tab (see lifetime.py): each tab says it
// is open every 10 s, and whether it is hidden (the server then waits longer for the next time: browsers slow the
// timers of hidden tabs), and closing one asks first. The pings come from a worker: a dialog (confirm) or a long
// calculation holds up the page's own timers, not the worker's. ``leaving``: the page goes to another of its own pages
// (no question then); ``unreachable``: the last ping failed (no question either; the next ping tries again: one that
// fails, on waking up for instance, does not silence the tab).
let leaving = false, unreachable = false;
const goTo = (url) => { leaving = true; location.href = url; };
const LIFETIME = fetch("/api/app").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
const TAB = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const PINGS = `let url = "", hidden = false;
const ping = () => url && fetch(url + (hidden ? "&hidden=1" : ""), { method: "POST" })
  .then((r) => postMessage(r.ok), () => postMessage(false));
onmessage = (e) => { ({ url, hidden } = e.data); if (e.data.now) ping(); };
setInterval(ping, 10000);`;
LIFETIME.then(({ stops_with_browser }) => {
  if (!stops_with_browser) return;
  const url = `${location.origin}/api/tab/alive?tab=${TAB}`;
  let worker = null;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([PINGS], { type: "text/javascript" })));
    worker.onmessage = (e) => { unreachable = !e.data; };
  } catch { /* no worker: the page pings itself */ }
  // ``now``: ping at once (a tab going hidden does not: a tab that closes says nothing more than its goodbye)
  const alive = (now = true) => {
    if (worker) worker.postMessage({ url, hidden: document.hidden, now });
    else if (now) fetch(url + (document.hidden ? "&hidden=1" : ""), { method: "POST" })
      .then((r) => { unreachable = !r.ok; }, () => { unreachable = true; });
  };
  alive();
  if (!worker) setInterval(alive, 10000);
  addEventListener("visibilitychange", () => alive(!document.hidden));
  addEventListener("pageshow", (e) => { if (e.persisted) { leaving = false; alive(); } });  // back from the history
  addEventListener("pagehide", () => navigator.sendBeacon(`/api/tab/bye?tab=${TAB}`));
  // The browser's own question (its words: a page cannot choose them)
  addEventListener("beforeunload", (e) => { if (!leaving && !unreachable) { e.preventDefault(); e.returnValue = ""; } });
});

const openDatabase = (key) => goTo(`/db/${encodeURIComponent(key)}/`);
const count = (n) => n.toLocaleString("en-US");

function DatabaseSelect({ databases }) {
  // The databases loaded in the server; switching reloads the page on the other one
  if (!databases || !databases.some((d) => d.key === DATABASE)) return null;
  if (databases.length < 2) return html`<span class="database-title">${databases[0].title}</span>`;
  return html`<${MenuSelect} className="database" label="Database" title="The database open: choose another one loaded in the server"
    value=${DATABASE} options=${databases.map((d) => ({ value: d.key, label: d.title }))} onChange=${openDatabase} />`;
}

// A file chosen in the page, sent to the server (data/uploads) for an import: resolves to its path there
function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/upload?name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve(JSON.parse(xhr.responseText).path) : reject(new Error(xhr.responseText)));
    xhr.onerror = () => reject(new Error("The upload failed"));
    xhr.send(file);
  });
}

// A path on the server's computer: typed or pasted, or a file chosen here and uploaded
function PathInput({ value, onChange, accept, placeholder }) {
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const input = useRef(null);
  function choose(e) {
    const file = e.target.files[0];
    if (!file) return;
    setError(null);
    setProgress(0);
    uploadFile(file, setProgress).then((path) => { setProgress(null); onChange(path); })
      .catch((err) => { setProgress(null); setError(err.message); });
  }
  return html`
    <div class="path-input">
      <input value=${value} placeholder=${placeholder} onInput=${(e) => onChange(e.target.value.trim().replace(/^["']|["']$/g, ""))} />
      <input type="file" ref=${input} accept=${accept} style="display:none" onChange=${choose} />
      <button type="button" disabled=${progress !== null} onClick=${() => input.current.click()}
        title="Choose the file here: it is copied to the app's data folder for the import, then deleted">
        ${progress !== null ? `Uploading ${Math.round(progress * 100)} %` : "Choose file…"}</button>
    </div>
    ${error && html`<div class="error">${error}</div>`}`;
}

const ECOSPOLD_NAME = (path) => {
  // "ecoinvent 3.9.1_cutoff_ecoSpold02.7z" -> "ecoinvent-3.9.1-cutoff"
  const name = path.split(/[\\/]/).filter(Boolean).pop() || "";
  const version = name.match(/\d+\.\d+(\.\d+)?/)?.[0];
  const model = ["cutoff", "apos", "consequential", "en15804"].find((m) => name.toLowerCase().replace(/[-_ ]/g, "").includes(m));
  return version ? `ecoinvent-${version}${model ? `-${model}` : ""}` : name.replace(/\.(7z|csv)$/i, "");
};

// An ecoinvent release downloaded with the user's account, into the project. The password goes
// to the server once (checked with ecoinvent, then kept in the system's credential store, or in
// the server's memory only); the page only ever gets the user name back. ``biosphere``: a
// database of the project to link to, or null for the release's own biosphere and methods.
function EcoinventForm({ folder, project, existing, biosphere, unlinked, onJob, actions, head }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [checking, setChecking] = useState(false);
  const [versions, setVersions] = useState(null);
  const [version, setVersion] = useState("");
  const [models, setModels] = useState(null);
  const [model, setModel] = useState("cutoff");
  useEffect(() => { serverRequest("/api/ecoinvent").then(setStatus).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    if (!status?.username || versions) return;
    serverRequest("/api/ecoinvent/releases").then((r) => { setVersions(r.versions); setVersion(r.versions[0] || ""); })
      .catch((e) => setError(e.message));
  }, [status?.username]);
  useEffect(() => {
    setModels(null);
    if (!version) return;
    serverRequest(`/api/ecoinvent/releases?version=${encodeURIComponent(version)}`)
      .then((r) => { setModels(r.system_models); if (!r.system_models.includes(model)) setModel(r.system_models[0]); })
      .catch((e) => setError(e.message));
  }, [version]);

  function login(e) {
    e.preventDefault();
    setChecking(true);
    setError(null);
    serverRequest("/api/ecoinvent/login", { username, password, remember }).then((r) => {
      setPassword("");
      setVersions(r.versions);
      setVersion(r.versions[0] || "");
      setStatus(r);
    }).catch((err) => setError(err.message)).finally(() => setChecking(false));
  }
  const logout = () => serverRequest("/api/ecoinvent/logout", {}).then((s) => { setStatus(s); setVersions(null); setVersion(""); })
    .catch((e) => setError(e.message));

  if (!status) return html`${head()}${error ? html`<div class="error">${error}</div>` : html`<${EmptyState} busy>Checking the account…<//>`}`;
  if (!status.installed) return html`
    ${head()}
    <p>The download needs <code>ecoinvent_interface</code> and <code>keyring</code> in the Python environment running
      lca_viewer: run <code>pip install ecoinvent_interface keyring</code> in it, then restart the app.</p>
    ${actions(null)}`;
  if (!status.username) return html`
    ${head(html`<${Popover} text="Your ecoquery.ecoinvent.org account, with a licence for the releases." label="About the account" />`)}
    <form class="source-form" onSubmit=${login}>
      <label>User name <input value=${username} onInput=${(e) => setUsername(e.target.value)} autocomplete="username" autofocus /></label>
      <label>Password <input type="password" value=${password} onInput=${(e) => setPassword(e.target.value)} autocomplete="current-password" /></label>
      <label class="check"><input type="checkbox" checked=${remember} disabled=${!status.store} onChange=${(e) => setRemember(e.target.checked)} />
        ${status.store ? `Remember on this computer, in ${status.store}` : "Remember: no secure credential store on this computer, kept until the app stops"}</label>
      ${error && html`<div class="error">${error}</div>`}
      ${actions(checking ? "Checking with ecoinvent…" : "Log in", checking || (!username.trim() || !password) && "Give your user name and password")}
    </form>`;
  const database = `ecoinvent-${version}-${model}`;
  const taken = version && existing.includes(database);
  return html`
    ${head(html`<${Popover} text=${`Downloads the release (about 1 GB, kept for next time) and imports it as ${version ? database : "ecoinvent-<version>-<model>"} (10 to 20 minutes).`} label="About the download" />`)}
    <form class="source-form" onSubmit=${(e) => { e.preventDefault(); onJob("/api/ecoinvent/import", { folder, project, version, system_model: model, biosphere }); }}>
      <p class="muted small">Account <b>${status.username}</b> ${status.remembered ? `(remembered in ${status.store})` : "(until the app stops)"} ·
        <button type="button" class="link" onClick=${logout}>${status.remembered ? "Forget it" : "Log out"}</button></p>
      <label>Version
        <select value=${version} onChange=${(e) => setVersion(e.target.value)} disabled=${!versions}>
          ${!versions && html`<option>Asking ecoinvent…</option>`}
          ${(versions || []).map((v) => html`<option value=${v}>${v}</option>`)}
        </select></label>
      <label>System model
        <select value=${model} onChange=${(e) => setModel(e.target.value)} disabled=${!models}>
          ${(models || [model]).map((m) => html`<option value=${m}>${m}</option>`)}
        </select></label>
      ${taken && html`<div class="error">${project} already has ${database}.</div>`}
      ${error && html`<div class="error">${error}</div>`}
      ${actions("Download and import", !versions || !models ? "Asking ecoinvent for its releases…" : !version ? "No release for this account"
        : taken || unlinked)}
    </form>`;
}

// The default biosphere and methods for an ecoinvent version named in a file or database name
// ("ecoinvent 3.10.1_cutoff…" -> "3.10"): the same version, else the same major.minor; with 3.9,
// biosphere3 when the project has it already (bundled with Brightway, nothing to download)
function defaultsFor(text, versions, hasBundled) {
  const found = (text || "").match(/\d+\.\d+(\.\d+)?/)?.[0];
  if (!found) return null;
  const minor = (v) => v.split(".").slice(0, 2).join(".");
  if (minor(found) === "3.9" && hasBundled) return "bundled";
  return versions.find((v) => v === found) || versions.find((v) => minor(v) === minor(found)) || null;
}
const defaultsLabel = (v) => (v === "bundled" ? "ecoinvent 3.9, bundled with Brightway (biosphere3, no download)" : `ecoinvent ${v}`);

const DATABASE_SOURCES = [
  { kind: "ecospold2", label: "ecoSpold2", hint: "An ecoinvent release (.7z) or its unpacked folder" },
  { kind: "simapro", label: "SimaPro CSV", hint: "A process export, such as Agribalyse" },
  { kind: "bafu", label: "BAFU", hint: "The Swiss LCI database, from files.brightway.dev" },
  { kind: "ecoinvent", label: "ecoinvent", hint: "Downloaded with your ecoinvent account" },
  { kind: "repository", label: "Brightway repository", hint: "Biosphere and impact methods, from files.brightway.dev" },
  { kind: "project", label: "Another project", hint: "A database of another project, or a copy of one of this project" },
];

// The forms of the Brightway projects section: a new project (empty, or from a backup such as
// BAFU on files.brightway.dev), a database added to a project (ecoSpold2, SimaPro CSV, BAFU, ecoinvent
// with the user's account, with or without the default biosphere and methods), a deletion.
// Each starts a job.
// The key of an impact model by its name (the models chosen at a build, as a Set of keys)
const methodKey = (name) => name.join("\u001f");
// The **impact model list** (docs/glossary.md, U1): a list whose sections are the impact methods (``familyKey``) and whose
// rows are the impact models, with a mark column: the cycle in the Methods panel (``modelCycle``: ✓ shown together, ★
// the main model), the tick where models are chosen for a build, a copy or an addition. ``rows``: [{ key, model: { name,
// unit, library?, matched?, factors? } }]; ``foldedAtFirst(method)``: the sections folded at first (all of them by
// default); ``onOpen`` / ``onUse`` / ``hint``: the row gestures (``ListView``). To choose models: ``methods`` ([{ name,
// unit, … }]) and ``chosen`` / ``setChosen`` (a Set of ``methodKey``) in place of ``rows`` and ``mark``: a tick, which a
// double-click (Enter) on a row steps too.
function ImpactModelList({ rows: given, mark: cycle, methods, chosen, setChosen, foldedAtFirst = () => true, onOpen, onUse: use, hint: tip,
  rowClass, className = "" }) {
  const picking = !!setChosen;
  const rows = useMemo(() => given || methods.map((model) => ({ key: methodKey(model.name), model })), [given, methods]);
  const mark = picking ? tickMark(chosen, setChosen) : cycle;
  const onUse = picking ? (r) => mark.step(r) : use;
  const hint = picking ? "Its box, a double-click or Enter: choose it or leave it out" : tip;
  const order = useMemo(() => [...new Set(rows.map((r) => familyKey(r.model)))], [rows]);
  const sections = (shown) => {
    const by = new Map(order.map((family) => [family, []]));
    shown.forEach((r) => by.get(familyKey(r.model)).push(r));
    return [...by].filter(([, items]) => items.length).map(([family, items]) => ({ key: family, label: family, items }));
  };
  const name = (m) => { const p = methodParts(m); return html`${p.main}${p.qual && html` <span class="muted">${p.qual}</span>`}`; };
  const lossy = (m) => m.library && m.matched < m.factors;
  return html`<${ListView} columnsKey="impactModelColumns" className=${`model-list ${className}`} noun="model" rows=${rows} rowKey=${(r) => r.key} filter=${rows.length > 8}
    filterLabel="Filter the models" mark=${mark} sections=${sections} foldedAtFirst=${foldedAtFirst} onOpen=${onOpen} onUse=${onUse}
    hint=${hint} rowClass=${rowClass} nameWidth=${120} empty="No impact model."
    match=${(r) => `${r.model.name.join(" ")} ${r.model.unit || ""}`}
    columns=${[
      { key: "name", label: "Impact model", value: (r) => r.model.name.join(" | "), cell: (r) => name(r.model),
        tip: (r) => `${r.model.name.join(" | ")}${r.model.unit ? ` [${r.model.unit}]` : ""}${r.model.library ? `\nMethods library: ${r.model.matched} of ${r.model.factors} factors on flows of the project` : ""}`,
        chip: (r) => lossy(r.model) && html`<span class="coverage-note" title=${`${count(r.model.factors - r.model.matched)} of its ${count(r.model.factors)} factors find no elementary flow of the project: a build leaves them out`}>${count(r.model.matched)}/${count(r.model.factors)} factors</span>` },
      { key: "unit", label: "Unit", kind: "unit", width: 78, value: (r) => r.model.unit || "" },
    ]} />`;
}
// The tick of the impact models chosen (a Set of ``methodKey``): a row, or all the rows of an impact method
function tickMark(chosen, setChosen) {
  const set = (list, on) => {
    const next = new Set(chosen);
    list.forEach((r) => (on ? next.add(r.key) : next.delete(r.key)));
    setChosen(next);
  };
  return { kind: "tick", state: (r) => (chosen.has(r.key) ? "on" : "off"), step: (r) => set([r], !chosen.has(r.key)), setAll: set,
    label: (r) => r.model.name.join(" | "), title: (r) => (chosen.has(r.key) ? "Chosen: click to leave it out" : "Click to choose it") };
}
// The methods of the library ticked for a build: how many of their factors find an elementary flow of the project (by
// flow code, else name and compartments), how many a build drops. ``biosphere``: the project's flow databases. A method
// copied from another release of ecoinvent loses the factors of the flows that release added, renamed or split.
function LibraryCoverage({ methods, chosen, biosphere }) {
  const ticked = methods.filter((m) => m.library && chosen.has(methodKey(m.name)));
  if (!ticked.length) return null;
  const matched = ticked.reduce((a, m) => a + m.matched, 0);
  const total = ticked.reduce((a, m) => a + m.factors, 0);
  const lossy = ticked.filter((m) => m.matched < m.factors).sort((a, b) => (b.factors - b.matched) - (a.factors - a.matched));
  const from = [...new Set(ticked.flatMap((m) => m.databases || []))].filter((d) => !(biosphere || []).includes(d));
  return html`
    <div class=${`library-coverage${lossy.length ? " lossy" : ""}`}>
      <p><b>Methods library</b>: ${plural(ticked.length, "model")} ticked.
        ${lossy.length ? html` ${count(matched)} of ${count(total)} factors find an elementary flow of the project; <b>${count(total - matched)} are dropped</b>${` (${plural(lossy.length, "model")}): `}flows its biosphere${biosphere?.length ? ` (${biosphere.join(", ")})` : ""} does not have, or names otherwise.`
          : ` All their ${count(total)} factors find an elementary flow of the project.`}
        ${from.length > 0 && html` <span class="muted">Their factors were read on ${from.join(", ")}: they are found here by flow code (the UUID ecoinvent keeps across releases), else by name and compartments.</span>`}
        <${Popover} label="About methods of another release" text="A factor characterises one elementary flow. ecoinvent publishes its methods for each release, on that release's elementary flows. Flows keep their code (UUID) from one release to the next, so most factors are found; the flows a newer release added are not in an older biosphere (their factors are dropped and change nothing: no exchange of the database uses them), but flows renamed, split or replaced are lost too, and their impacts with them. For an older database, prefer the methods of its own release (those of the project), or copy them from a project of that release." /></p>
      ${lossy.length > 0 && html`<ul class="report-list">${lossy.slice(0, 8).map((m) => html`<li key=${methodKey(m.name)}>${m.name.slice(1).join(" | ")}${" "}<span class="muted small">${count(m.matched)} of ${count(m.factors)} factors (${count(m.factors - m.matched)} dropped)</span></li>`)}
        ${lossy.length > 8 && html`<li class="muted small">and ${plural(lossy.length - 8, "model")} more</li>`}</ul>`}
    </div>`;
}

// The impact methods a database is built with: one list per project (its cache), those of its previous builds, else the
// family of the default method (EF v3.1 when the project has it). The impacts of each method are computed with the
// build: the fewer, the lighter.
function BuildForm({ form, folder, onJob, actions }) {
  const [listing, setListing] = useState(null);
  const [error, setError] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  useEffect(() => {
    const q = new URLSearchParams({ folder, project: form.project, database: form.database });
    serverRequest(`/api/brightway/methods?${q}`).then((r) => {
      setListing({ ...r, methods: [...r.methods, ...(r.library || [])] });  // the methods library's after the project's
      setChosen(new Set((r.selected || r.default).map(methodKey)));
    }).catch((e) => setError(e.message));
  }, []);
  const names = listing ? listing.methods.filter((m) => chosen.has(methodKey(m.name))).map((m) => m.name) : [];
  const submit = (e) => {
    e.preventDefault();
    onJob("/api/load", { brightway: folder, project: form.project, database: form.database, rebuild: !!form.rebuild, methods: names });
  };
  const verb = form.rebuild ? "Rebuild" : "Build";
  return html`
    <form class="project-form" onSubmit=${submit}>
      <h4>${verb} ${form.database}: impact methods <${Popover} label="About the impact methods"
        text="The impacts of the methods ticked are computed with the build, for every process: the fewer, the faster and the lighter (a large database with hundreds of methods takes gigabytes). The project has one list for all its databases: methods unticked are dropped from all of them (no computing), methods ticked are computed for all of them. More can be added later, in the Methods panel of the open database: only their impacts are computed then. The methods of the Methods library (below the projects) follow the project's, under the source 'library'." /></h4>
      ${error && html`<div class="error">${error}</div>`}
      ${!listing ? !error && html`<${EmptyState} busy>Reading the impact methods of the project…<//>` : html`
        <div class="row">
          <button type="button" onClick=${() => setChosen(new Set(listing.methods.map((m) => methodKey(m.name))))}>All ${listing.methods.length}</button>
          <button type="button" onClick=${() => setChosen(new Set())}>None</button>
          <span class="muted small">${listing.selected ? "Ticked: those of the project's databases built so far" : "Ticked: the family of the default method"}</span>
        </div>
        <${ImpactModelList} methods=${listing.methods} chosen=${chosen} setChosen=${setChosen} />
        <${LibraryCoverage} methods=${listing.methods} chosen=${chosen} biosphere=${listing.biosphere} />`}
      ${actions(`${verb} and open with ${names.length} ${names.length === 1 ? "method" : "methods"}`,
        !listing ? true : !names.length && "Choose at least one impact model")}
    </form>`;
}

function ProjectForm({ form, folder, projects, onJob, onCancel, onForm, busy }) {
  const project = projects?.projects.find((p) => p.name === form.project);
  const flowDbs = (project?.databases || []).filter((d) => !d.processes).map((d) => d.name);
  const processDbs = (project?.databases || []).filter((d) => d.processes).map((d) => d.name);
  const [name, setName] = useState("");
  const [origin, setOrigin] = useState("empty");  // of a new project: "empty", "remote" or "file" (a backup)
  const [defaults, setDefaults] = useState(!flowDbs.length);  // the default biosphere and impact methods
  const [path, setPath] = useState("");
  const [database, setDatabase] = useState("");
  const [biosphere, setBiosphere] = useState(flowDbs.includes("biosphere3") || !flowDbs.length ? "biosphere3" : flowDbs[0]);
  const [linkTo, setLinkTo] = useState(processDbs.filter((d) => /ecoinvent/i.test(d)).slice(0, 1));
  const [adapters, setAdapters] = useState(null);
  const [chosen, setChosen] = useState(null);  // null: the defaults for linkTo
  const [remote, setRemote] = useState(null);
  const [remoteName, setRemoteName] = useState("BAFU-2025-v2");
  const [confirm, setConfirm] = useState("");
  const [copyFrom, setCopyFrom] = useState(null);  // a database of a project to copy: "project\ndatabase"
  const [copyName, setCopyName] = useState(null);  // the name of the copy; null: the suggested one
  const [versions, setVersions] = useState(["3.12", "3.11", "3.10", "3.9.1", "3.8"]);  // until the server answers
  const [version, setVersion] = useState(null);  // of the default biosphere and methods; null: the detected one
  const source = form.kind === "add" ? form.source : null;
  useEffect(() => {
    if (source === "ecospold2" || source === "simapro" || source === "repository") serverRequest("/api/brightway/defaults").then((r) => setVersions(r.versions)).catch(() => {});
  }, [source]);
  useEffect(() => { if (path && !database) setDatabase(ECOSPOLD_NAME(path)); }, [path]);
  useEffect(() => {
    if (source === "simapro") {
      serverRequest(`/api/adapters?${linkTo.map((d) => `link_to=${encodeURIComponent(d)}`).join("&")}`).then(setAdapters).catch(() => setAdapters({ adapters: [], default: [] }));
    }
  }, [source, linkTo.join("|")]);
  useEffect(() => { if (origin === "remote" && !remote) serverRequest("/api/brightway/remote").then(setRemote).catch(() => setRemote([])); }, [origin]);
  const migrations = chosen ?? adapters?.default ?? [];
  // Adapter files of the user's (randonneur datapackages, JSON), added next to randonneur_data's: { name, path, transformations }
  const [custom, setCustom] = useState([]);
  const [customPath, setCustomPath] = useState("");
  const [customError, setCustomError] = useState(null);
  const [customReading, setCustomReading] = useState(false);
  const addCustom = () => {
    setCustomReading(true);
    serverRequest(`/api/adapter-file?path=${encodeURIComponent(customPath)}`)
      .then((found) => { setCustom((list) => (list.some((c) => c.path === found.path) ? list : [...list, found])); setCustomPath(""); setCustomError(null); })
      .catch((e) => setCustomError(e.message)).finally(() => setCustomReading(false));
  };
  const adapterList = [...migrations, ...custom.map((c) => c.path)];  // what the import applies, in this order
  const toggle = (list, item) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  const submit = (url, body) => (e) => { e.preventDefault(); onJob(url, body); };
  // The buttons of a form; ``disabled``: false, or why the button is greyed out (true: no reason
  // to show, the form says it already)
  const actions = (label, disabled, danger) => html`
    <div class="form-actions">
      ${label && html`<button type="submit" class=${danger ? "danger" : "primary"} disabled=${!!disabled || busy}>${label}</button>`}
      <button type="button" onClick=${onCancel}>Cancel</button>
      ${label && (busy ? html`<span class="muted small">Wait for the job under way to end</span>`
        : typeof disabled === "string" && html`<span class="muted small">${disabled}</span>`)}
    </div>`;

  if (form.kind === "new") return html`
    <form class="project-form" onSubmit=${origin === "empty" ? submit("/api/brightway/projects", { folder, name: name.trim() })
      : submit("/api/brightway/restore", origin === "remote" ? { folder, remote: remoteName, name: name.trim() || null }
        : { folder, file: path, name: name.trim() || null })}>
      <h4>New Brightway project</h4>
      <label>Name <input value=${name} onInput=${(e) => setName(e.target.value)} autofocus
        placeholder=${origin === "empty" ? "Name" : "Name in the backup"} /></label>
      <fieldset>
        <legend>Start from</legend>
        <label class="check"><input type="radio" checked=${origin === "empty"} onChange=${() => setOrigin("empty")} />
          An empty project, to add databases to: ecoSpold2, SimaPro CSV, or ecoinvent with your account</label>
        <label class="check"><input type="radio" checked=${origin === "remote"} onChange=${() => setOrigin("remote")} />
          A Brightway backup from files.brightway.dev</label>
        ${origin === "remote" && html`
          <select value=${remoteName} onChange=${(e) => setRemoteName(e.target.value)} aria-label="Project to download">
            ${(remote || [{ name: "BAFU-2025-v2" }]).map((r) => html`<option value=${r.name}>${r.name}${r.name.startsWith("BAFU") ? " — Swiss LCI database (BAFU/UVEK)" : ""}</option>`)}
          </select>`}
        <label class="check"><input type="radio" checked=${origin === "file"} onChange=${() => setOrigin("file")} />
          A Brightway backup file (.tar.gz) you downloaded or made</label>
        ${origin === "file" && html`<${PathInput} value=${path} onChange=${setPath} accept=".gz,.tar.gz" placeholder="Path of the .tar.gz file" />`}
      </fieldset>
      ${actions(origin === "remote" ? "Download and create" : "Create project", origin === "empty" ? !name.trim() && "Give the project a name"
        : origin === "file" && !path && "Give the backup file")}
    </form>`;

  if (form.kind === "add") {
    const hasBundled = flowDbs.includes("biosphere3") && project?.methods > 0;
    const detectedFrom = source === "ecospold2" ? database || path : linkTo.find((d) => defaultsFor(d, versions, hasBundled));
    const detected = defaultsFor(detectedFrom, versions, hasBundled);
    const chosenVersion = version ?? detected ?? "";
    const already = chosenVersion === "bundled" ? hasBundled : flowDbs.includes(`ecoinvent-${chosenVersion}-biosphere`);
    // A biosphere for the elementary flows to link to (an ecoinvent download brings its own)
    const linked = defaults ? source === "ecoinvent" || !!chosenVersion : flowDbs.length > 0;
    const unlinked = !linked && (defaults ? "Choose the ecoinvent version of the biosphere above" : "Tick the box above to add a biosphere");
    const minor = (v) => (v === "bundled" ? "3.9" : v.split(".").slice(0, 2).join("."));
    const head = (tip = null) => html`
      <h4>Add a database to ${form.project} ${tip}</h4>
      <div class="source-choice" role="radiogroup" aria-label="Source of the database">
        ${DATABASE_SOURCES.map((s) => html`
          <button type="button" role="radio" aria-checked=${source === s.kind} class=${source === s.kind ? "selected" : ""} title=${s.hint}
            onClick=${() => onForm({ kind: "add", project: form.project, source: s.kind })}>
            <b>${s.label}</b></button>`)}
      </div>
      ${source && !["repository", "bafu", "project"].includes(source) && html`
        <label class="check"><input type="checkbox" checked=${defaults} onChange=${(e) => setDefaults(e.target.checked)} />
          <span>Add the default biosphere and impact methods ${source === "ecoinvent"
            && html`<${Popover} text="Those of the release: its elementary flows and impact methods." label="About the defaults" />`}</span></label>
        ${defaults && source !== "ecoinvent" && html`
          <label class="defaults-version">Of
            <select value=${chosenVersion} onChange=${(e) => setVersion(e.target.value)}>
              ${!chosenVersion && html`<option value="">Choose the ecoinvent version…</option>`}
              ${versions.map((v) => html`<option value=${v}>${defaultsLabel(v)}${v === detected ? " (detected)" : ""}</option>`)}
              <option value="bundled">${defaultsLabel("bundled")}${detected === "bundled" ? " (detected)" : ""}</option>
            </select>
            <${Popover} label="About the version" text=${`${!chosenVersion
              ? (source === "ecospold2" ? "Not found in the file name: choose the version of the release."
                : "No ecoinvent background ticked below: choose the ecoinvent version the export was made with.")
              : already ? "Already in this project: nothing to add."
                : chosenVersion === "bundled" ? "A few minutes, once per project."
                  : `ecoinvent's elementary flows and impact methods of ${chosenVersion}, from files.brightway.dev (about 20 MB, 3 minutes), once per project.`}${version === null && detected ? ` Detected from ${source === "ecospold2" ? "the file name" : detectedFrom}.` : ""}`} />
          </label>`}
        ${!defaults && (flowDbs.length ? html`
          <label>Elementary flows from
            <select value=${biosphere} onChange=${(e) => setBiosphere(e.target.value)}>
              ${flowDbs.map((d) => html`<option value=${d}>${d}</option>`)}
            </select></label>`
          : html`<p class="note">This project has no biosphere database yet: tick the box above to add one.</p>`)}`}`;
    if (!source) return html`<div class="project-form">${head()}${actions(null)}</div>`;
    if (source === "project") {
      const choices = (projects?.projects || []).filter((q) => q.twofive).flatMap((q) => q.databases.filter((d) => d.processes)
        .map((d) => ({ key: `${q.name}\n${d.name}`, project: q.name, database: d.name, depends: d.depends || [] })));
      const picked = choices.find((c) => c.key === copyFrom) || choices[0];
      const names = (project?.databases || []).map((d) => d.name);
      const suggestion = picked ? (picked.project === form.project ? `${picked.database} copy` : picked.database) : "";
      const target = (copyName ?? suggestion).trim();
      const missing = picked ? picked.depends.filter((d) => d !== picked.database && !names.includes(d)) : [];
      const taken = names.includes(target);
      return html`
        <div class="project-form">${head(html`<${Popover} text="Its processes and exchanges are copied, linked to the same databases of this project. About a minute for ecoinvent." label="About the copy" />`)}
          <form class="source-form" onSubmit=${submit("/api/brightway/databases/copy", { folder, project: form.project,
            database: picked?.database, new_name: target, from_project: picked?.project })}>
            <label>Database to copy
              <select value=${picked?.key} onChange=${(e) => { setCopyFrom(e.target.value); setCopyName(null); }}>
                ${choices.map((c) => html`<option value=${c.key}>${c.database} · project ${c.project}${c.project === form.project ? " (this one)" : ""}</option>`)}
              </select></label>
            <label>Name of the copy <input value=${copyName ?? suggestion} onInput=${(e) => setCopyName(e.target.value)} /></label>
            ${taken && html`<div class="error">${form.project} already has ${target}.</div>`}
            ${missing.length > 0 && html`<div class="error">${form.project} has no ${missing.join(", ")}, which ${picked.database} links to: add
              ${missing.length === 1 ? "it" : "them"} to this project first (the biosphere and impact methods: <i>Brightway repository</i>).</div>`}
            ${actions("Copy the database", !picked ? "No database to copy" : !target ? "Give the copy a name" : taken || missing.length > 0)}
          </form>
        </div>`;
    }
    if (source === "repository") {
      const repoVersion = version ?? versions[0] ?? "";
      const here = repoVersion === "bundled" ? hasBundled : flowDbs.includes(`ecoinvent-${repoVersion}-biosphere`);
      return html`
        <div class="project-form">${head(html`<${Popover} label="About the repository" text=${`${here ? "Its biosphere is already in this project: only the missing impact methods are added."
              : repoVersion === "bundled" ? "A few minutes, offline."
                : `ecoinvent's elementary flows and impact methods of ${repoVersion}, from files.brightway.dev (about 20 MB, 3 minutes).`} Databases imported afterwards can link to them.`} />`)}
          <form class="source-form" onSubmit=${submit("/api/brightway/defaults/install", { folder, project: form.project, version: repoVersion })}>
            <label>Biosphere and impact methods of
              <select value=${repoVersion} onChange=${(e) => setVersion(e.target.value)}>
                ${versions.map((v) => html`<option value=${v}>${defaultsLabel(v)}</option>`)}
                <option value="bundled">${defaultsLabel("bundled")}</option>
              </select></label>
            ${actions("Add from the repository", !repoVersion ? "Choose a version" : here && repoVersion === "bundled" && "Already in this project")}
          </form>
        </div>`;
    }
    if (source === "bafu") {
      const here = processDbs.includes(remoteName);
      const otherMethods = project?.methods > 0;
      return html`
        <div class="project-form">${head(html`<${Popover} label="About BAFU" text=${here ? `${remoteName} is already in this project.`
              : `${remoteName}: the Swiss LCI database of BAFU/UVEK (11,747 processes), with its elementary flows and the 21 Ecological Scarcity 2021 methods, from files.brightway.dev (about 60 MB).`} />`)}
          <form class="source-form" onSubmit=${submit("/api/brightway/remote/add", { folder, project: form.project, remote: remoteName })}>
            ${!here && otherMethods && html`<p class="note">BAFU has its own elementary flows: the methods already in this project
              score nothing on it, and its methods score nothing on the other databases.</p>`}
            ${actions("Add BAFU", here && `${remoteName} is already in this project`)}
          </form>
        </div>`;
    }
    if (source === "ecoinvent") return html`
      <div class="project-form">
        <${EcoinventForm} head=${head} folder=${folder} project=${form.project} existing=${processDbs} biosphere=${defaults ? null : biosphere}
          unlinked=${unlinked} onJob=${onJob} actions=${actions} />
      </div>`;
    if (source === "ecospold2") return html`
      <div class="project-form">${head(html`<${Popover} text="About 10 minutes for ecoinvent; an archive is unpacked first (2.6 GB, deleted afterwards)." label="About the import" />`)}
        <form class="source-form" onSubmit=${submit("/api/brightway/import", { folder, project: form.project, format: "ecospold2", path, database,
          biosphere, defaults: defaults ? chosenVersion : null })}>
          <label>ecoSpold2 release: the .7z archive, or the folder it was unpacked to
            <${PathInput} value=${path} onChange=${setPath} accept=".7z" placeholder="Path of the .7z or the folder" /></label>
          <label>Database name <input value=${database} onInput=${(e) => setDatabase(e.target.value)} placeholder="Database name" /></label>
          ${defaults && chosenVersion && (database.match(/\d+\.\d+/)?.[0] ?? minor(chosenVersion)) !== minor(chosenVersion) && html`
            <p class="note">The release is not ecoinvent ${minor(chosenVersion)}: with that biosphere, some elementary flows may
              not link and some impact factors may not match.</p>`}
          ${actions("Import", !path ? "Give the release first" : !database.trim() ? "Give the database a name" : unlinked)}
        </form>
      </div>`;
    return html`
      <div class="project-form">${head(html`<${Popover} text="Needs internet access (unit definitions). A large export takes a while: about 15 minutes for Agribalyse with its ecoinvent background." label="About the import" />`)}
        <form class="source-form" onSubmit=${submit("/api/brightway/import", {
          folder, project: form.project, format: "simapro-csv", path, database, biosphere, defaults: defaults ? chosenVersion : null,
          link_to: linkTo, migrations: adapterList,
          unlinked: form.unlinked || "fail" })}>
          <label>SimaPro CSV export (processes)
            <${PathInput} value=${path} onChange=${setPath} accept=".csv,.CSV" placeholder="Path of the CSV" /></label>
          <label>Database name <input value=${database} onInput=${(e) => setDatabase(e.target.value)} placeholder="Database name" /></label>
          <fieldset>
            <legend>Background databases its inputs link to</legend>
            ${processDbs.length ? processDbs.map((d) => html`
              <label class="check"><input type="checkbox" checked=${linkTo.includes(d)} onChange=${() => { setLinkTo(toggle(linkTo, d)); setChosen(null); }} /> ${d}</label>`)
              : html`<p class="muted small">None in this project: inputs from ecoinvent or another database will not link.</p>`}
          </fieldset>
          <details class="adapters" open=${adapterList.length > 0}>
            <summary>Adapters: ${adapterList.length ? [...migrations, ...custom.map((c) => c.name)].join(", ") : "none"}</summary>
            <${Popover} label="About adapters" text="Correspondence files (randonneur_data, PRé's SimaPro to ecoinvent names): they rename the inputs and flows to those of the background database before linking. Those of the databases chosen above are ticked." />
            <div class="adapter-list">
              ${(adapters?.adapters || []).map((a) => html`
                <label class="check" title=${a.description}><input type="checkbox" checked=${migrations.includes(a.name)}
                  onChange=${() => setChosen(toggle(migrations, a.name))} /> ${a.name}
                  <span class="muted small">${a.source} → ${a.target}</span></label>`)}
            </div>
            <h5>Your own adapter</h5>
            <${Popover} label="About your adapter" text="A file of your own in randonneur's format (a JSON datapackage of replace or update transformations with a source and a target). It is applied to the inputs left unlinked, after the others." />
            ${custom.map((c) => html`
              <div class="adapter-file" key=${c.path}>
                <span><b>${c.name}</b> <span class="muted small">${Object.entries(c.transformations).map(([v, n]) => `${n} ${v}`).join(", ") || "nothing to apply"}</span></span>
                <button type="button" class="link" aria-label="Remove" onClick=${() => setCustom(custom.filter((x) => x.path !== c.path))}>×</button>
              </div>`)}
            <div class="adapter-add">
              <${PathInput} value=${customPath} onChange=${(v) => { setCustomPath(v); setCustomError(null); }} accept=".json,application/json"
                placeholder="Path of an adapter file (.json)" />
              <button type="button" disabled=${!customPath || customReading} onClick=${addCustom}>${customReading ? "Reading it…" : "Add this adapter"}</button>
            </div>
            ${customError && html`<div class="error">${customError}</div>`}
          </details>
          <fieldset>
            <legend>If some inputs or flows can't be linked</legend>
            <label class="check"><input type="radio" checked=${form.unlinked !== "drop"} onChange=${() => onForm({ ...form, unlinked: "fail" })} />
              Stop and list them: nothing is written, to fix the links first</label>
            <label class="check"><input type="radio" checked=${form.unlinked === "drop"} onChange=${() => onForm({ ...form, unlinked: "drop" })} />
              Import without them, and list them</label>
          </fieldset>
          ${actions(form.unlinked === "drop" ? "Import without the unlinked exchanges" : "Import",
            !path ? "Give the CSV export first" : !database.trim() ? "Give the database a name" : unlinked)}
        </form>
      </div>`;
  }
  if (form.kind === "build") return html`<${BuildForm} form=${form} folder=${folder} onJob=${onJob} actions=${actions} />`;
  if (form.kind === "renameDb") {
    const users = (project?.databases || []).filter((d) => d.depends.includes(form.database)).map((d) => d.name);
    const taken = (project?.databases || []).some((d) => d.name === name.trim());
    return html`
      <form class="project-form" onSubmit=${submit("/api/brightway/databases/rename", { folder, project: form.project, database: form.database, new_name: name.trim() })}>
        <h4>Rename ${form.database} <${Popover} text="The links inside the database follow its name. A model already built from it stays in the app under the old name." label="About renaming" /></h4>
        <label>New name <input value=${name} onInput=${(e) => setName(e.target.value)} autofocus placeholder=${form.database} /></label>
        ${users.length > 0 && html`<div class="error">${`${users.join(", ")} ${users.length === 1 ? "links" : "link"} to it: it cannot be renamed while ${users.length === 1 ? "it does" : "they do"}.`}</div>`}
        ${taken && html`<div class="error">${form.project} already has ${name.trim()}.</div>`}
        ${actions("Rename database", !name.trim() || name.trim() === form.database || taken || users.length > 0)}
      </form>`;
  }
  if (form.kind === "renameProject" || form.kind === "copyProject") {
    const rename = form.kind === "renameProject";
    return html`
      <form class="project-form" onSubmit=${submit(`/api/brightway/projects/${rename ? "rename" : "copy"}`, { folder, project: form.project, new_name: name.trim() })}>
        <h4>${rename ? "Rename" : "Copy"} ${form.project} <${Popover} text=${rename ? "A model already built from it stays in the app under the old project name." : "Its databases and impact methods are copied: it can take a while."} label="About this" /></h4>
        <label>${rename ? "New name" : "Name of the copy"} <input value=${name} onInput=${(e) => setName(e.target.value)} autofocus placeholder=${form.project} /></label>
        ${actions(rename ? "Rename project" : "Copy project", !name.trim() || name.trim() === form.project)}
      </form>`;
  }
  if (form.kind === "removeDb") {
    const users = (project?.databases || []).filter((d) => d.depends.includes(form.database)).map((d) => d.name);
    return html`
      <form class="project-form danger" onSubmit=${submit("/api/brightway/databases/delete", { folder, project: form.project, database: form.database })}>
        <h4>Remove ${form.database} from ${form.project}</h4>
        <p>This deletes the database from the project, for Brightway and Activity Browser too. It cannot be undone.
          ${(project?.databases || []).find((d) => d.name === form.database)?.processes ? "The model already built from it stays in the app." : ""}</p>
        ${users.length > 0 && html`<div class="error">${`${users.join(", ")} ${users.length === 1 ? "links" : "link"} to it: remove ${users.length === 1 ? "it" : "them"} first.`}</div>`}
        ${actions("Remove database", users.length > 0, true)}
      </form>`;
  }
  if (form.kind === "graph") return project && html`<${DatabaseGraph} folder=${folder} project=${project} onClose=${onCancel} />`;
  if (form.kind === "delete") return html`
    <form class="project-form danger" onSubmit=${submit("/api/brightway/projects/delete", { folder, project: form.project, confirm })}>
      <h4>Delete the project ${form.project}</h4>
      <p>This deletes the project and its folder (${project?.databases.length || 0} databases), for Brightway and Activity
        Browser too. It cannot be undone. Models already built from it stay in the app.</p>
      <label>Type <b>${form.project}</b> to confirm <input value=${confirm} onInput=${(e) => setConfirm(e.target.value)} /></label>
      ${actions("Delete project", confirm !== form.project, true)}
    </form>`;
  return null;
}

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

// ---------------------------------------------------------------- storage
const fmtBytes = (n) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : n >= 2 ** 20 ? `${Math.round(n / 2 ** 20)} MB` : n > 0 ? `${Math.max(1, Math.round(n / 2 ** 10))} kB` : "0");

// What the app and Brightway take on disk (/api/storage), and what can be deleted: the project caches (a segment per
// database, or per databases built together; its results, G, solved again at its next build), models made from files,
// caches of an older layout, what failed builds left in data/cache, downloads. Brightway projects are only measured:
// they are deleted with Delete project… in Projects.
function StorageDialog({ onClose }) {
  const folder = loadPreference("brightwayFolder", "");
  const [listing, setListing] = useState(null);
  const [error, setError] = useState(null);
  const [asking, setAsking] = useState(null);  // { kind, path, text }: a deletion waiting for its confirmation
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(null);  // what a rebuild under way says
  const read = () => serverRequest(`/api/storage${folder ? `?folder=${encodeURIComponent(folder)}` : ""}`).then(setListing).catch((e) => setError(e.message));
  useEffect(() => { read(); }, []);
  const remove = async ({ kind, path }) => {
    setBusy(true); setError(null);
    try { await serverRequest("/api/storage/delete", { kind, path }); await read(); } catch (e) { setError(e.message); }
    setAsking(null); setBusy(false);
  };
  // A segment read again from its project (built only, not opened); the segments above it are solved again
  const rebuild = async (s) => {
    setBusy(true); setError(null); setRunning(`Building ${s.title} again`);
    try {
      let job = await serverRequest("/api/load", { brightway: s.folder, project: s.project, database: s.databases[0], rebuild: true, open: false });
      while (job.status === "running") {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        job = await serverRequest(`/api/jobs/${job.id}`);
        setRunning(job.message);
      }
      if (job.status === "failed") throw new Error(job.error);
      await read();
    } catch (e) { setError(e.message); }
    setRunning(null); setBusy(false);
  };
  const ask = (kind, path, text) => setAsking({ kind, path, text });
  const confirmRow = (kind, path) => asking && asking.kind === kind && asking.path === path && html`
    <div class="storage-confirm">${asking.text} <button class="danger" disabled=${busy} onClick=${() => remove(asking)}>Delete</button>
      <button disabled=${busy} onClick=${() => setAsking(null)}>Cancel</button></div>`;
  const items = listing?.items || [];
  const of = (kind) => items.filter((i) => i.kind === kind);
  const projects = of("project"), models = of("model"), obsolete = of("obsolete"), leftovers = of("leftover"), downloads = of("download");
  const segments = Object.fromEntries(of("segment").map((s) => [s.path, s]));
  const sum = (list) => list.reduce((a, i) => a + i.size, 0);
  const anyOpen = [...projects, ...models, ...obsolete].some((i) => i.open);
  // The tables of the dialog are lists (their filter, their sorting) whose rows are no objects: no selection, no
  // row gestures; their buttons act. Sizes sort as numbers.
  const list = (props) => html`<${ListView} className="storage-list" selectable=${false} nameWidth=${160} ...${props} />`;
  const size = (key, label, value, title) => ({ key, label, kind: "num", format: fmtBytes, width: 84, title, value });
  const openChip = (i) => (i.open ? html` <span class="loc-chip">open</span>` : "");
  // the project caches: a section per project (its size and its Delete), its segments as rows
  const segmentRows = projects.flatMap((p) => p.segments.map((path) => segments[path]).filter(Boolean).map((seg) => ({ ...seg, project: p.path })));
  const projectSections = (shown) => projects.map((p) => ({
    key: p.path, items: shown.filter((seg) => seg.project === p.path), count: `${p.segments.length} ${p.segments.length === 1 ? "segment" : "segments"}`,
    label: html`<b title=${p.path}>${p.title}</b> <span class="muted small">· ${p.methods} impact methods · project files ${fmtBytes(p.files)}</span>${p.orphan && html` <span class="small">· ${p.orphan}</span>`}`,
    className: p.orphan ? "muted" : "",
    cells: { size: html`<td class="num">${fmtBytes(p.size)}</td>`, actions: html`<td class="actions" onClick=${(e) => e.stopPropagation()}>
      <button class="link danger" disabled=${busy || p.open} title=${p.open ? "Close its databases first" : "Delete the cache of the project: its databases are built again when next opened"}
        onClick=${() => ask("project", p.path, `Delete the cache of ${p.title} (${fmtBytes(p.size)})?`)}>Delete</button>
      ${confirmRow("project", p.path)}</td>` },
  })).filter((section) => section.items.length || shown.length === segmentRows.length);
  return html`
    <${Modal} title="Storage" className="storage-dialog" onClose=${onClose}>
      ${error && html`<div class="error">${error}</div>`}
      ${running && html`<${EmptyState} busy>${running}<//>`}
      ${!listing ? (!error && html`<${EmptyState} busy>Measuring the folders…<//>`) : html`
        <p class="muted small">LCA Explorer: <b>${fmtBytes(listing.total)}</b> in <code>${listing.data}</code> and the download caches ·
          Brightway: <b>${fmtBytes(listing.brightway_total)}</b> in <code>${listing.brightway}</code>
          <${Popover} label="About storage" text="Each Brightway project has one cache, made of segments: one per database (databases that use each other are built together). A background database (ecoinvent) is stored once, and opening a database puts its segment and those it uses together. Results (G) are the cumulative impacts: dropped, they are solved again at the next build. A segment rebuilt is read again from its project, and the results of the segments that use it are solved again. Open databases must be closed first." /></p>
        <h3 class="dialog-head">Project caches <span class="muted small">${fmtBytes(sum(projects))}</span></h3>
        ${list({ columnsKey: "storageSegmentColumns", noun: "segment", rows: segmentRows, rowKey: (seg) => seg.path, sections: projectSections, empty: "No project cache.",
          rowClass: (seg) => (seg.orphan ? "muted" : ""), filterLabel: "Filter the caches",
          columns: [
            { key: "title", label: "Database", value: (seg) => seg.title, tip: (seg) => seg.path,
              chip: (seg) => html`${seg.databases.length > 1 ? html` <span class="muted small" title="These databases use each other's products">· built together</span>` : ""}${openChip(seg)}
                ${seg.orphan && html` <span class="small" title="It cannot be built again from its project">· ${seg.orphan}</span>`}` },
            size("size", "Size", (seg) => seg.size),
            size("results", "Results", (seg) => seg.results || null, "Its results (G): the cumulative impacts"),
            { key: "actions", label: "", kind: "actions", sort: false, width: 220, value: () => "", cell: (seg) => html`
              <button class="link" disabled=${busy || seg.open || !!seg.orphan} title=${seg.open ? "Close it first" : "Read it again from its project; the results of the databases that use it are solved again"}
                onClick=${() => rebuild(seg)}>Rebuild</button>
              <button class="link" disabled=${busy || !seg.results} title="Delete its results (G): solved again at its next build"
                onClick=${() => ask("results", seg.path, `Drop the results of ${seg.title} (${fmtBytes(seg.results)})?`)}>Drop results</button>
              <button class="link danger" disabled=${busy || seg.open} title=${seg.open ? "Close it first" : "Delete it: built again when a database that needs it is next opened"}
                onClick=${() => ask("segment", seg.path, `Delete ${seg.title} (${fmtBytes(seg.size)})?${seg.users.length ? ` The databases that use it are deleted too: ${seg.users.join("; ")}.` : ""}`)}>Delete</button>
              ${confirmRow("results", seg.path)}${confirmRow("segment", seg.path)}` },
          ] })}
        ${models.length > 0 && html`
          <h3 class="dialog-head">Models made from files <span class="muted small">${fmtBytes(sum(models))}</span></h3>
          ${list({ columnsKey: "storageModelColumns", noun: "model", rows: models, rowKey: (m) => m.path, rowClass: (m) => (m.orphan ? "muted" : ""),
            columns: [
              { key: "title", label: "Model", value: (m) => m.title, tip: (m) => m.path, chip: (m) => html`${openChip(m)}${m.orphan && html` <span class="small">· ${m.orphan}</span>`}` },
              size("size", "Size", (m) => m.size),
              size("results", "Results", (m) => m.results || null),
              { key: "actions", label: "", kind: "actions", sort: false, width: 170, value: () => "", cell: (m) => html`
                <button class="link" disabled=${busy || m.open || !m.results} title=${m.open ? "Close it first" : "Delete its results (G): computed again when it is next opened"}
                  onClick=${() => ask("results", m.path, `Drop the results of ${m.title} (${fmtBytes(m.results)})?`)}>Drop results</button>
                <button class="link danger" disabled=${busy || m.open} title=${m.open ? "Close it first" : "Delete the model: it is made again from its files only"}
                  onClick=${() => ask("model", m.path, `Delete the model ${m.title} (${fmtBytes(m.size)})?`)}>Delete</button>
                ${confirmRow("results", m.path)}${confirmRow("model", m.path)}` },
            ] })}`}
        ${obsolete.length > 0 && html`
          <h3 class="dialog-head">Obsolete caches <span class="muted small">${fmtBytes(sum(obsolete))}</span>
            <${Popover} label="About obsolete caches" text="Models of one database and all it uses, built before the project cache, and caches of another version of LCA Explorer. They are not opened any more: their databases are built again in the project cache." /></h3>
          ${list({ columnsKey: "storageCacheColumns", noun: "cache", rows: obsolete, rowKey: (o) => o.path,
            columns: [
              { key: "title", label: "Cache", value: (o) => o.title, tip: (o) => o.path, chip: openChip },
              { key: "reason", label: "Why", kind: "text", width: 220, value: (o) => o.reason },
              size("size", "Size", (o) => o.size),
            ] })}
          <div class="storage-bulk"><button class="link danger" disabled=${busy || obsolete.some((o) => o.open)}
            onClick=${() => ask("obsolete", null, `Delete the ${obsolete.length} obsolete caches (${fmtBytes(sum(obsolete))})?`)}>Delete all</button>
            ${confirmRow("obsolete", null)}</div>`}
        ${leftovers.length > 0 && html`
          <h3 class="dialog-head">Left-overs <span class="muted small">${fmtBytes(sum(leftovers))}</span></h3>
          ${list({ columnsKey: "storageLeftoverColumns", noun: "left-over", rows: leftovers, rowKey: (l) => l.path,
            columns: [
              { key: "title", label: "Folder or file", value: (l) => l.title, tip: (l) => l.path, chip: openChip },
              { key: "reason", label: "Why", kind: "text", width: 200, value: (l) => l.reason },
              size("size", "Size", (l) => l.size),
              { key: "actions", label: "", kind: "actions", sort: false, width: 90, value: () => "", cell: (l) => html`
                <button class="link danger" disabled=${busy || l.open} title=${l.open ? "An open database still reads it" : ""}
                  onClick=${() => ask("leftover", l.path, `Delete ${l.title} (${fmtBytes(l.size)})?`)}>Delete</button>
                ${confirmRow("leftover", l.path)}` },
            ] })}
          ${leftovers.some((l) => l.bulk) && html`<div class="storage-bulk"><button class="link danger" disabled=${busy}
            onClick=${() => ask("leftovers", null, `Delete what unfinished builds and rebuilds left (${fmtBytes(sum(leftovers.filter((l) => l.bulk)))})?`)}>Delete what builds left</button>
            ${confirmRow("leftovers", null)}</div>`}`}
        ${(projects.length > 0 || models.length > 0 || obsolete.length > 0) && html`<div class="storage-bulk">
          <button class="link danger" disabled=${busy || anyOpen} title=${anyOpen ? "Close the open databases first" : "Delete every cache and model: each database is built again when next opened"}
            onClick=${() => ask("all", null, `Delete all the caches and models (${fmtBytes(sum([...projects, ...models, ...obsolete, ...leftovers.filter((l) => l.bulk)]))})?`)}>Clear all app caches…</button>
          ${confirmRow("all", null)}</div>`}
        ${downloads.length > 0 && html`
          <h3 class="dialog-head">Downloads</h3>
          ${list({ columnsKey: "storageDownloadColumns", noun: "download", rows: downloads, rowKey: (d) => d.path,
            columns: [
              { key: "title", label: "Download", value: (d) => d.title, tip: (d) => d.path },
              size("size", "Size", (d) => d.size),
              { key: "actions", label: "", kind: "actions", sort: false, width: 90, value: () => "", cell: (d) => html`
                <button class="link danger" disabled=${busy || !d.size} title="Downloaded again when needed"
                  onClick=${() => ask("download", d.path, `Delete ${d.title} (${fmtBytes(d.size)})? Downloaded again when needed.`)}>Delete</button>
                ${confirmRow("download", d.path)}` },
            ] })}`}
        <h3 class="dialog-head">Brightway projects <span class="muted small">${fmtBytes(sum(listing.projects))}</span>
          <${Popover} label="About Brightway projects" text="The projects themselves (their databases, impact methods, search index, backups), for Activity Browser too. Delete one with Delete project… in Projects." /></h3>
        ${list({ columnsKey: "storageProjectColumns", noun: "project", rows: listing.projects, rowKey: (p) => p.path, initial: { key: "size", desc: true },
          columns: [
            { key: "name", label: "Project", value: (p) => p.name, tip: (p) => p.path, chip: (p) => (p.twofive ? "" : html` <span class="muted small">· Brightway 2</span>`) },
            size("size", "Size", (p) => p.size),
          ] })}`}
    <//>`;
}

// What the Projects dialog last listed, shown at once when it opens again while it is read again
// (the server keeps the projects too: reading them takes seconds): /api/sources, and the projects
// of each Brightway data folder
const projectsCache = { sources: null, folders: {} };
const elapsed = (s) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`);

// Projects: the databases already built open in seconds; a database of a Brightway project is first built
// into its project's cache (data/cache/project-<hash>: once, the databases it uses with it, each kept for the
// other databases that use them). Loads run on the server, the dialog follows them and opens the database when ready.
// The Brightway projects can also be changed here (new, deleted, restored, databases imported).
// The Storage dialog's button, next to + New project in the Projects dialog
function StorageButton({ onClick }) {
  return html`<button class="icon-plain" onClick=${onClick} aria-label="Storage"
    title="Storage: what the project caches and Brightway projects take on disk, and what can be deleted"><${StorageIcon} /></button>`;
}

function ProjectsDialog({ onClose, missing, onDatabases, onLocks }) {
  const [sources, setSources] = useState(projectsCache.sources);
  const [error, setError] = useState(null);
  const [job, setJob] = useState(null);
  const [folder, setFolder] = useState(() => loadPreference("brightwayFolder", ""));
  const [typed, setTyped] = useState(folder);
  const [projects, setProjects] = useState(() => projectsCache.folders[folder] || null);
  const [projectsError, setProjectsError] = useState(null);
  const [reading, setReading] = useState(false);  // the projects are being read again (the list shown stays)
  const asked = useRef(folder);  // the folder whose projects were asked for last
  const [showLog, setShowLog] = useState(false);
  const [form, setForm] = useState(null);  // { kind, project }: a ProjectForm open
  const [storageOpen, setStorageOpen] = useState(false);  // the Storage dialog, over this one
  const [jobAt, setJobAt] = useState(null);  // the project a job was started from: its progress shows there
  // The projects a database was opened from, the last one first; the ones whose databases are shown (all folded at first)
  const [recent, setRecent] = useState(() => { try { return JSON.parse(loadPreference("recentProjects", "[]")); } catch { return []; } });
  const [unfolded, setUnfolded] = useState(() => { try { return new Set(JSON.parse(loadPreference("unfoldedProjects", "[]"))); } catch { return new Set(); } });
  const noteProject = (name) => {
    const next = [name, ...recent.filter((n) => n !== name)].slice(0, 30);
    setRecent(next);
    savePreference("recentProjects", JSON.stringify(next));
  };
  // A project with a database open comes first, then the ones opened from last to first, then the others
  const rank = (q) => (q.databases.some((d) => d.model?.key) ? -1 : recent.indexOf(q.name) >= 0 ? recent.indexOf(q.name) : 1e9);
  const toggleProject = (name) => {
    const next = new Set(unfolded);
    next.has(name) ? next.delete(name) : next.add(name);
    setUnfolded(next);
    savePreference("unfoldedProjects", JSON.stringify([...next]));
  };

  const refresh = () => serverRequest("/api/sources").then((s) => {
    projectsCache.sources = s;
    setSources(s);
    if (s.jobs.length) setJob((j) => j || s.jobs[0]);  // a load started before (dialog closed meanwhile)
    if (!folder && s.brightway.length) setFolder(s.brightway[0].path);
  }).catch((e) => setError(e.message));
  useEffect(() => { refresh(); }, []);

  // The projects of a folder: those listed before are shown while they are read again. ``again``:
  // the server reads them again too (changes made outside the app), else it answers from what it keeps.
  function listProjects(path, again = false) {
    asked.current = path;
    setProjectsError(null);
    setProjects((shown) => (shown && shown === projectsCache.folders[path] ? shown : projectsCache.folders[path] || null));
    if (!path) return;
    setReading(true);
    serverRequest(`/api/brightway?folder=${encodeURIComponent(path)}${again ? "&refresh=true" : ""}`)
      .then((r) => {
        projectsCache.folders[path] = r;
        if (asked.current !== path) return;
        setProjects(r);
        savePreference("brightwayFolder", path);
      })
      .catch((e) => asked.current === path && setProjectsError(e.message))
      .finally(() => asked.current === path && setReading(false));
  }
  useEffect(() => { if (folder) listProjects(folder); }, [folder]);

  // Follow the job under way: open the database a load made ready; after a change to the
  // projects, list them again
  useEffect(() => {
    if (!job?.id || job.status !== "running") return;
    const timer = setTimeout(() => serverRequest(`/api/jobs/${job.id}`).then((j) => {
      setJob(j);
      if ((j.status === "done" || j.ready) && j.key) openDatabase(j.key);  // ready: open while its exchanges are read
      else if (j.status === "done") {  // a new empty project: add its first database
        setForm(j.project ? { kind: "add", project: j.project } : null);
        listProjects(folder);
      }
    }).catch((e) => setJob({ ...job, status: "failed", error: e.message })), 700);
    return () => clearTimeout(timer);
  }, [job]);

  // Shown as under way at once, until the server answers with the job (its checks can take a moment)
  const startJob = (url, body, at = form?.project) => {
    setShowLog(false);
    setJobAt(at || null);
    setJob({ status: "running", message: "Starting…", log: [] });
    serverRequest(url, body).then(setJob).catch((e) => setJob({ status: "failed", error: e.message, log: [] }));
  };
  const start = (body) => { if (body.project) noteProject(body.project); startJob("/api/load", body, body.project); };
  const busy = job?.status === "running" || (job?.status === "done" && !!job.key);
  const unload = (key) => serverRequest("/api/unload", { key }).then((list) => {
    if (key === DATABASE) { goTo("/"); return; }
    onDatabases?.(list);
    refresh();
    listProjects(folder);
  }).catch((e) => setError(e.message));

  // A locked database cannot be edited, whichever database is open when one of its processes is reached
  const [locking, setLocking] = useState(null);  // the database being locked or unlocked (dbKey)
  const dbKey = (p, d) => `${p.name}\n${d.name}`;
  const lockDatabase = (p, d) => {
    setLocking(dbKey(p, d));
    serverRequest("/api/brightway/lock", { folder: projects.folder, project: p.name, database: d.name, locked: !d.locked })
      .then(() => { listProjects(folder); onLocks?.(); }).catch((e) => setError(e.message)).finally(() => setLocking(null));
  };
  // The lock of a database: shown when it is locked (a click unlocks it), else on the row's hover (a click locks it)
  const lockButton = (p, d) => html`
    <button class=${`lock-btn${d.locked ? " locked" : ""}`} disabled=${locking === dbKey(p, d)} onClick=${() => lockDatabase(p, d)}
      aria-label=${d.locked ? `Unlock ${d.name}` : `Lock ${d.name}`} aria-pressed=${!!d.locked}
      title=${d.locked ? "Locked: what this database contains cannot be edited, deleted or added to, from any database. Click to unlock it."
        : "Lock: nothing in this database can be edited, deleted or added to, from any database"}><${LockIcon} open=${!d.locked} /></button>`;
  // Why the row of a database cannot be opened (greyed out), or null
  const greyed = (p, d) => (!p.twofive ? "A database of a Brightway 2 project: upgrade the project to Brightway 2.5 (Activity Browser 3) to open it"
    : !d.processes ? "Elementary flows only (a biosphere database): nothing to open, the databases of this project link to its flows" : null);
  const known = sources?.brightway || [];
  const isKnown = known.some((d) => d.path === folder);
  const dbAction = (p, d) => {
    if (!p.twofive || !d.processes) return null;
    const body = { brightway: projects.folder, project: p.name, database: d.name };
    if (d.model?.key) return html`<button onClick=${() => { noteProject(p.name); openDatabase(d.model.key); }}>${d.model.key === DATABASE ? "Shown" : "Switch to"}</button>`;
    if (d.model && !d.model.outdated) return html`<button class="primary" disabled=${busy} onClick=${() => start(body)}>Open</button>`;
    return html`
      <button class="primary" disabled=${busy} onClick=${() => { noteProject(p.name); setForm({ kind: "build", project: p.name, database: d.name, rebuild: !!d.model }); }}
        title="Choose the impact methods, then build the model the app reads (about a minute for ecoinvent), kept for next time in data/cache">
        ${d.model ? "Rebuild and open…" : "Build and open…"}</button>`;
  };

  // A double-click (Enter) on a database: what its button does (open it, switch to it, or the form of its build)
  const useDatabase = (p, d) => {
    if (!p.twofive || !d.processes) return;
    if (d.model?.key) { noteProject(p.name); openDatabase(d.model.key); }
    else if (busy) return;
    else if (d.model && !d.model.outdated) start({ brightway: projects.folder, project: p.name, database: d.name });
    else { noteProject(p.name); setForm({ kind: "build", project: p.name, database: d.name, rebuild: !!d.model }); }
  };
  // The options of a database: close it, rename it, remove it (locked with its lock icon)
  const dbOptions = (p, d) => {
    const open = d.model?.key;
    const body = { brightway: projects.folder, project: p.name, database: d.name };
    return [
      ...(open ? [{ label: "Close (free its memory)", title: "Stop serving this database", run: () => unload(open) }] : []),
      ...(d.model?.outdated && !open && d.processes ? [{ label: "Open the old build", disabled: busy, title: "Open the model built before the database changed", run: () => start(body) }] : []),
      // A build up to date can still lack what newer versions record (e.g. the factors of the methods outside the model)
      ...(d.model && !d.model.outdated && !open && d.processes ? [{ label: "Rebuild and open", disabled: busy,
        title: "Build the model again (about a minute for ecoinvent): for what a newer version of the app records, as the method factors on flows outside the model",
        run: () => start({ ...body, rebuild: true }) }] : []),
      { label: "Rename…", disabled: busy || d.locked || !!open, title: d.locked ? "Unlock it first" : open ? "Close it first" : "Give the database another name", run: () => setForm({ kind: "renameDb", project: p.name, database: d.name }) },
      { label: "Remove…", danger: true, disabled: busy || d.locked, title: "Delete this database from the project", run: () => setForm({ kind: "removeDb", project: p.name, database: d.name }) },
    ];
  };
  // Built models that no database of a listed project explains (made from files, or of a database renamed since)
  const otherModels = (sources?.models || []).filter((m) => !m.source?.project
    || (projects && !projects.projects.some((q) => q.name === m.source.project && q.databases.some((d) => d.name === m.source.database))));
  const jobBox = job && html`
      <div class=${`load-job ${job.status}`}>
        <div class="load-job-head">
          ${job.status === "running" && html`<span class="spinner" aria-hidden="true"></span>`}
          <span>${job.status === "failed" ? html`<b>${job.title || "It"} failed.</b> ${job.error}` : job.message}
            ${job.status === "running" && job.seconds >= 2 && html` <span class="muted small">· ${elapsed(job.seconds)}</span>`}</span>
          ${job.log?.length > 0 && html`<button class="link" onClick=${() => setShowLog(!showLog)}>${showLog ? "Hide details" : "Details"}</button>`}
          ${job.status !== "running" && html`<button class="link" onClick=${() => setJob(null)}>Dismiss</button>`}
        </div>
        ${showLog && html`<pre class="load-log">${job.log.slice(-40).join("\n")}</pre>`}
        ${job.report && html`
          <div class="unlinked">
            <p>${job.report.length}${job.report.length === 300 ? "+" : ""} distinct inputs or flows could not be linked
              ${job.status === "done" ? "and were left out" : ""} (listed in <code>${job.report_path}</code>).
              ${job.status === "done" ? "" : "Link them with other background databases or adapters, or import without them."}</p>
            ${job.status !== "done" && form?.source === "simapro" && html`<button onClick=${() => { setForm({ ...form, unlinked: "drop" }); setJob(null); }}>Import without them…</button>`}
            <div class="unlinked-list"><table class="load-table">
              <tr><th>Type</th><th>Name</th><th>Compartment</th><th>Unit</th><th class="num">Exchanges</th></tr>
              ${job.report.slice(0, 100).map((r) => html`<tr><td>${r.type}</td><td>${r.name}</td><td>${r.categories}</td>
                <td>${r.unit}</td><td class="num">${r.exchanges}</td></tr>`)}
            </table></div>
          </div>`}
      </div>`;
  // The projects table: a list whose sections are the projects (folded but those kept in ``unfoldedProjects``; open while
  // a form or a job of the project is under its header) and whose rows are their databases. A double-click (Enter) on a
  // database opens it, or builds it.
  const ranked = (projects?.projects || []).filter((q) => q.databases.length || q.twofive).sort((x, y) => rank(x) - rank(y));
  const projectRows = ranked.flatMap((q) => q.databases.map((d) => ({ p: q, d })));
  const projectSections = (shown) => ranked.map((q) => {
    const opened = q.databases.filter((d) => d.model?.key);
    const databases = q.databases.filter((d) => d.processes).length;
    return {
      key: q.name, project: q, items: shown.filter((r) => r.p === q),
      label: html`<b class="project-name">${q.name}</b>${!q.twofive && html`<span class="muted"> · Brightway 2 project: lca_viewer reads Brightway 2.5 projects only (upgrade it in Activity Browser 3 or Brightway 2.5)</span>`}
        ${opened.length > 0 && html` <span class="loc-chip" title="Databases of this project that are open">${opened.map((d) => d.name).join(", ")} open</span>`}`,
      count: !q.twofive ? "" : q.databases.length ? `${plural(databases, "database")}, ${count(q.methods)} impact models` : "empty",
      open: form?.project === q.name || jobAt === q.name,
      lead: (form?.project === q.name || (jobAt === q.name && jobBox)) && html`${form?.project === q.name && projectForm}${jobAt === q.name && jobBox}`,
      actions: html`<${MenuButton} label=${html`<${GearIcon} />`} className="gear-btn" title="Options of this project" items=${[
        ...(q.twofive ? [{ label: "Add database…", title: "Import a database into this project: an ecoSpold2 release, a SimaPro CSV export, BAFU, ecoinvent with your account, or a copy of one of another project",
          run: () => setForm({ kind: "add", project: q.name }) }] : []),
        ...(q.twofive ? [
          { label: "Rename…", disabled: busy, title: "Give the project another name", run: () => setForm({ kind: "renameProject", project: q.name }) },
          { label: "Copy…", disabled: busy, title: "A copy of the project, with its databases", run: () => setForm({ kind: "copyProject", project: q.name }) },
          { label: "Databases graph…", title: "The databases of this project, which ones each uses, and what a change rebuilds", run: () => setForm({ kind: "graph", project: q.name }) }] : []),
        { label: "Delete project…", danger: true, title: "Delete this project", run: () => setForm({ kind: "delete", project: q.name }) }]} />`,
    };
  }).filter((section) => section.items.length || section.open || (shown.length === projectRows.length && !section.project.databases.length));
  // Forms on a project, and the jobs started from a project, open under its row (where it was clicked)
  const listed = (name) => !!name && !!projects?.projects.some((p) => p.name === name);
  const projectForm = form && html`<${ProjectForm} key=${`${form.kind}:${form.project || ""}:${form.database || ""}`} form=${form} folder=${folder}
    projects=${projects} busy=${busy} onJob=${startJob} onCancel=${() => setForm(null)} onForm=${setForm} />`;

  const content = html`
    ${missing && html`<p class="load-missing">The database <b>${missing}</b> is not loaded (the server was restarted, or it was closed). Load it again below.</p>`}
    ${error && html`<div class="error">${error}</div>`}
    ${!listed(jobAt) && jobBox}
    ${!sources ? (!error && html`<${EmptyState} busy>Looking for databases…<//>`) : html`
      <div class="view-group load-folder" role="group" aria-label="Brightway data folder">
        <span class="view-group-label" title="The Brightway data folder: the one with projects.db">Folder</span>
        <select aria-label="Brightway data folder" value=${isKnown ? folder : "other"}
          onChange=${(e) => { if (e.target.value === "other") { setTyped(folder); setFolder(""); setProjects(null); } else setFolder(e.target.value); }}>
          ${known.map((d) => html`<option value=${d.path}>${d.label} — ${d.path}</option>`)}
          <option value="other">Other folder…</option>
        </select>
        ${!isKnown && html`
          <form class="load-other" onSubmit=${(e) => { e.preventDefault(); setFolder(typed.trim().replace(/^["']|["']$/g, "")); }}>
            <input value=${typed} placeholder="Another Brightway data folder (the one with projects.db)"
              onInput=${(e) => setTyped(e.target.value)} />
            <button type="submit">List projects</button>
          </form>`}
      </div>
      <section>
        <h3 class="dialog-head">Projects <${Popover} text="Brightway 2.5 projects and their databases. Import into a project first (+, then Add database in the project's ⋯ menu), then open a database. Your own datasets: Edit mode." label="About projects" />
          <span class="load-head-tools">
            ${folder && html`
              <button class="icon-plain" onClick=${() => setForm({ kind: "new" })} aria-label="New project"
                title="New project: an empty one, to add databases to, or one from a Brightway backup (BAFU, …)"><${PlusIcon} /></button>`}
            <${StorageButton} onClick=${() => setStorageOpen(true)} />
            ${folder && html`
              <button class="icon-plain" disabled=${reading} onClick=${() => { refresh(); listProjects(folder, true); }}
                aria-label=${reading ? "Reading the projects" : "Refresh"}
                title=${reading ? "Reading the projects…" : "Refresh: read the projects and databases again, for changes made outside the app (Activity Browser, a script…). Only the projects written since are counted again."}>
                ${reading ? html`<span class="spinner" aria-hidden="true"></span>` : html`<${RefreshIcon} />`}</button>`}
          </span></h3>
        ${!listed(form?.project) && projectForm}
        ${projectsError && html`<div class="error">${projectsError}</div>`}
        ${folder && !projects && !projectsError && html`<${EmptyState} busy>Reading the projects…<//>`}
        ${projects && html`
          <${ListView} columnsKey="projectsColumns" className="projects-list" noun="database" rows=${projectRows} rowKey=${(r) => `${r.p.name}/${r.d.name}`} sections=${projectSections}
            isFolded=${(name) => !unfolded.has(name)} onFold=${toggleProject} filterLabel="Filter the projects and databases"
            match=${(r) => `${r.p.name} ${r.d.name}`} rowClass=${(r) => (greyed(r.p, r.d) ? "muted" : "")} rowProps=${(r) => ({ title: greyed(r.p, r.d) || undefined })}
            onUse=${(r) => useDatabase(r.p, r.d)} hint="Double-click or Enter: open it (or build it)" empty=""
            columns=${[
              { key: "name", label: "Database", value: (r) => r.d.name,
                chip: (r) => html`${r.p.twofive && lockButton(r.p, r.d)}${r.d.model?.outdated && html`<span class="chip outdated" title=${`${r.d.model.outdated}${r.d.model.key ? ": close it to rebuild it" : ""}`}>outdated</span>`}` },
              { key: "size", label: "Size", kind: "num", width: 120, title: "Processes of a database, elementary flows of a biosphere database",
                value: (r) => r.d.processes || r.d.flows, cell: (r) => html`<span class="muted">${r.d.processes ? `${count(r.d.processes)} processes` : `${count(r.d.flows)} flows`}</span>` },
              { key: "actions", label: "", kind: "actions", sort: false, width: 200, value: () => "",
                cell: (r) => html`${dbAction(r.p, r.d)}${r.p.twofive && html`<${MenuButton} label=${html`<${GearIcon} />`} className="gear-btn" title="Options of this database" items=${dbOptions(r.p, r.d)} />`}` },
            ]} />
          ${!projects.projects.length && html`<p class="muted">No project in this folder yet: create one with <b>+</b> above.</p>`}`}
      </section>
      ${folder && html`<${MethodsLibrary} folder=${projects?.folder || folder} projects=${projects} />`}
      ${otherModels.length > 0 && html`
        <section>
          <h3>Other models <${Popover} text="Built from files, or from a database no longer listed." label="About other models" /></h3>
          <table class="load-table">
            ${otherModels.map((m) => html`
              <tr key=${m.path}>
                <td><b>${m.title}</b>${m.source?.project && html`<div class="muted small">Project ${m.source.project}, database ${m.source.database}</div>`}</td>
                <td class="num muted">${m.built ? "" : "not built"}</td>
                <td class="actions">
                  ${m.key
                    ? html`<button onClick=${() => openDatabase(m.key)}>${m.key === DATABASE ? "Shown" : "Switch to"}</button>
                        <button title="Stop serving this database, to free its memory" onClick=${() => unload(m.key)}>Close</button>`
                    : html`<button class="primary" disabled=${busy || !m.built} onClick=${() => start({ path: m.path })}>Open</button>`}
                </td>
              </tr>`)}
          </table>
        </section>`}`}`;

  const storage = storageOpen && html`<${StorageDialog} onClose=${() => setStorageOpen(false)} />`;
  // Without ``onClose``: the welcome page, the same dialog drawn as the page
  return html`<${Modal} title="Projects" className="projects-dialog" page=${!onClose} onClose=${onClose}>${content}<//>${storage}`;
}

// ---------------------------------------------------------------- methods library
// Impact methods kept by the app (data/methods), not by a Brightway project: copied from a project, made empty or
// imported from a CSV file, edited here, and offered at build next to the project's methods (their source: "library").
// Their factors are keyed by flow (database, code) and found in the project of a build by key, by code, else by name
// and compartments (lca_viewer.methods_library).
const LIBRARY_API = "/api/library/methods";
const PART_LABELS = ["Family", "Category", "Indicator"];
const libraryRest = (m) => m.name.slice(1).join(" | ") || m.name[0];
const flowProjects = (projects) => (projects?.projects || []).filter((p) => p.twofive && p.databases.some((d) => !d.processes));
const csvUrl = (id) => `${LIBRARY_API}/${id}/csv`;
const saveCsv = (id) => { const a = document.createElement("a"); a.href = csvUrl(id); a.download = ""; a.click(); };

// The parts of a method's name: family, category, indicator… (empty parts are dropped)
function NameParts({ parts, setParts }) {
  const set = (k, v) => setParts(parts.map((p, i) => (i === k ? v : p)));
  return html`
    <fieldset class="name-parts">
      <legend>Name <${Popover} label="About the name" text="A method is named by parts, as in Brightway: its family (e.g. EF v3.1), its category (climate change), its indicator. The method lists group by family; in a model the source 'library' comes first." /></legend>
      ${parts.map((p, k) => html`
        <label key=${k}>${PART_LABELS[k] || `Part ${k + 1}`}
          <span class="name-part"><input value=${p} onInput=${(e) => set(k, e.target.value)} autofocus=${k === 0} aria-label=${PART_LABELS[k] || `Part ${k + 1}`} />
            ${k > 0 && k === parts.length - 1 && html`<button type="button" class="link" aria-label="Remove this part" onClick=${() => setParts(parts.slice(0, -1))}>×</button>`}</span>
        </label>`)}
      <button type="button" class="link" onClick=${() => setParts([...parts, ""])}>+ part</button>
    </fieldset>`;
}
const cleanParts = (parts) => parts.map((p) => p.trim().replace(/\s+/g, " ")).filter(Boolean);

// The project whose elementary flows a method's factors are matched to, and the search of a flow looks through: a menu,
// a native list inside a form (``inForm``)
function ProjectSelect({ projects, value, onChange, label = "Project", inForm = false }) {
  const listed = flowProjects(projects);
  if (!inForm) return html`
    <div class="menu-field"><span>${label}</span>
      <${MenuSelect} label=${label} value=${value} placeholder="Choose a project" onChange=${onChange}
        options=${listed.map((p) => ({ value: p.name, label: p.name }))} /></div>`;
  return html`
    <label>${label}
      <select value=${value} onChange=${(e) => onChange(e.target.value)}>
        ${!listed.some((p) => p.name === value) && html`<option value=${value}>${value || "Choose a project"}</option>`}
        ${listed.map((p) => html`<option value=${p.name}>${p.name}</option>`)}
      </select></label>`;
}

// The name of a library method in a model: "library" first, or "library/<source>" when it has a source of its own
const libraryModelName = (name, source) => [source ? `library/${source}` : "library", ...name];
// A library method's family as the method lists group it ("EF v3.1 · library/ecoinvent-3.10.1")
const libraryFamily = (m) => familyKey({ name: m.model_name || libraryModelName(m.name, m.source) });
const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

// The methods library of *Projects*: a section (``Fold``, kept open or folded in ``methodsLibraryOpen``) whose list has
// the impact methods of the library as sections and their impact models as rows; a model's form or editor opens under
// its row. A double-click (or Enter) on a model edits it.
function MethodsLibrary({ folder, projects }) {
  const [open, setOpen] = useState(() => loadPreference("methodsLibraryOpen", "0") === "1");
  const [methods, setMethods] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState(null);  // { kind: "new" | "copy" | "import" | "duplicate" | "delete", method }
  const [editing, setEditing] = useState(null);  // the id of the method open in the editor
  const [curating, setCurating] = useState(false);  // the Curate names view in place of the list
  const list = () => serverRequest(LIBRARY_API).then(setMethods).catch((e) => setError(e.message));
  useEffect(() => { list(); }, []);
  const unfold = (on) => { setOpen(on); savePreference("methodsLibraryOpen", on ? "1" : "0"); };
  const show = (kind, method) => { unfold(true); setCurating(false); setForm({ kind, method }); };
  const done = (made) => { if (form?.kind === "delete") setEditing(null); setForm(null); list(); if (made?.id) setEditing(made.id); };
  const curate = () => { unfold(true); setForm(null); setEditing(null); setCurating(true); };
  const edit = (m) => setEditing(editing === m.id ? null : m.id);
  const props = { folder, projects, onCancel: () => setForm(null), onDone: done, onListed: list, onCurate: curate };
  const menu = (m) => [
    { label: "Edit…", run: () => setEditing(m.id) },
    { label: "Duplicate…", title: "A copy of this method under another name", run: () => show("duplicate", m) },
    { label: "Export CSV", title: "Its factors as a CSV file: name, compartment, subcompartment, unit, factor, database, code", run: () => saveCsv(m.id) },
    { label: "Delete…", danger: true, run: () => show("delete", m) },
  ];
  // The impact methods of the library as sections, in the order of the library
  const sections = (shown) => {
    const by = new Map();
    shown.forEach((m) => by.set(libraryFamily(m), [...(by.get(libraryFamily(m)) || []), m]));
    return [...by].map(([family, items]) => ({ key: family, label: family, items }));
  };
  // Under a model: its form (duplicate, delete) or its editor
  const below = (m) => html`
    ${form?.method?.id === m.id && html`<tr class="form-row" key=${`form:${m.id}`}><td colspan="4"><${LibraryForm} key=${form.kind} form=${form} ...${props} /></td></tr>`}
    ${editing === m.id && html`<tr class="form-row" key=${`edit:${m.id}`}><td colspan="4">
      <${MethodEditor} id=${m.id} folder=${folder} projects=${projects} onClose=${() => setEditing(null)} onChanged=${list}
        onForm=${(kind) => show(kind, m)} /></td></tr>`}`;
  const origin = (m) => (!m.origin?.project ? "" : m.origin.method ? `Copied from ${m.origin.method.join(" | ")} (${m.origin.project})` : `Imported, matched to ${m.origin.project}`);
  return html`
    <${Fold} className="methods-library" title="Methods library" shown=${open} setShown=${unfold} count=${methods ? plural(methods.length, "model") : ""}
      actions=${html`
        <${Popover} label="About the methods library" text="Impact methods of your own, kept by the app (in data/methods), not by a project: copy methods of a project to edit their factors, make one, or import CSV files of factors. Building a database (Build and open, Rebuild and open) offers them next to the project's methods, under the source 'library' (or 'library/<source>'), and Add impact methods in the Methods panel too. Their factors are found in the project of the build by flow (database and code), else by code, else by name and compartments. Curate names sets their source, family, category and indicator, several at once." />
        ${methods?.length > 0 && html`<button class=${curating ? "selected" : ""} aria-pressed=${curating} onClick=${() => (curating ? setCurating(false) : curate())}
          title="The names of all the library's methods as a table of their parts: edit them, several at once, and see how the method lists will read them">Curate names</button>`}
        <${MenuButton} label=${html`<${PlusIcon} />`} className="icon-plain" title="Add methods to the library" items=${[
          { label: "Copy methods of a project…", title: "Editable copies of methods of a Brightway project, several at once", run: () => show("copy") },
          { label: "New empty method…", title: "A method with no factors yet: add them from the flows of a project", run: () => show("new") },
          { label: "Import CSV files…", title: "Factors by flow name, compartment, subcompartment, unit, matched to the flows of a project; one method per file, or several in a file with a method column", run: () => show("import") }]} />`}>
      ${error && html`<div class="error">${error}</div>`}
      ${form && !["duplicate", "delete"].includes(form.kind) && html`<${LibraryForm} key=${form.kind} form=${form} ...${props} />`}
      ${!methods ? !error && html`<${EmptyState} busy>Reading the methods library…<//>` : curating ? html`
        <${CurateNames} methods=${methods} onClose=${() => setCurating(false)} onApplied=${setMethods} />` : !methods.length ? !form && html`
        <p class="muted">No method yet: <button class="link" onClick=${() => show("copy")}>copy methods of a project</button>,
          <button class="link" onClick=${() => show("new")}>make one</button> or <button class="link" onClick=${() => show("import")}>import CSV files</button>.</p>` : html`
        <${ListView} columnsKey="libraryColumns" className="library-list" noun="model" rows=${methods} rowKey=${(m) => m.id} sections=${sections} below=${below}
          filterLabel="Filter the models" match=${(m) => `${m.source} ${m.name.join(" ")} ${m.unit}`}
          onUse=${edit} hint="Double-click or Enter: edit it (its name, unit and factors)"
          columns=${[
            { key: "name", label: "Impact model", value: libraryRest, tip: (m) => [m.model_name.join(" | "), origin(m)].filter(Boolean).join("\n") },
            { key: "unit", label: "Unit", kind: "unit", value: (m) => (m.unit ? unit(m.unit) : "") },
            { key: "factors", label: "Factors", kind: "num", format: count, width: 72, value: (m) => m.factors },
            { key: "actions", label: "", kind: "actions", sort: false, width: 120, value: () => "", cell: (m) => html`<span class="row-actions-cell">
              <button onClick=${(e) => { e.stopPropagation(); edit(m); }} aria-expanded=${editing === m.id}>${editing === m.id ? "Close" : "Edit"}</button>
              <${MenuButton} label=${html`<${GearIcon} />`} className="gear-btn" title="Options of this method" items=${menu(m)} /></span>` },
          ]} />`}
    <//>`;
}

// CSV files, each typed or pasted (a path on the server's computer), or chosen here (several at once) and uploaded.
// ``files``: [{ path, name }], ``name`` the file's name as chosen (an uploaded file is renamed).
function PathsInput({ files, setFiles, accept }) {
  const [typed, setTyped] = useState("");
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const input = useRef(null);
  const add = (more) => setFiles((now) => [...now, ...more.filter((f) => !now.some((g) => g.path === f.path))]);
  async function choose(e) {
    const chosen = [...e.target.files];
    e.target.value = "";
    if (!chosen.length) return;
    setError(null);
    const done = [];
    try {
      for (const [k, file] of chosen.entries()) {
        setProgress(`${k + 1}/${chosen.length}`);
        done.push({ path: await uploadFile(file, () => {}), name: file.name });
      }
    } catch (err) { setError(err.message); }
    setProgress(null);
    add(done);
  }
  const addTyped = () => {
    const path = typed.trim().replace(/^["']|["']$/g, "");
    if (path) add([{ path, name: "" }]);
    setTyped("");
  };
  return html`
    <div class="paths-input">
      ${files.map((f) => html`<div class="path-chip" key=${f.path}><span title=${f.path}>${f.name || f.path.split(/[\\/]/).pop()}</span>
        <button type="button" class="link" aria-label=${`Leave out ${f.name || f.path}`} onClick=${() => setFiles(files.filter((g) => g !== f))}>×</button></div>`)}
      <div class="path-input">
        <input value=${typed} placeholder=${files.length ? "Another file: its path" : "Path of a CSV file"} onInput=${(e) => setTyped(e.target.value)}
          onKeyDown=${(e) => { if (e.key === "Enter") { e.preventDefault(); addTyped(); } }} aria-label="Path of a CSV file" />
        ${typed.trim() && html`<button type="button" onClick=${addTyped}>Add</button>`}
        <input type="file" multiple ref=${input} accept=${accept} style="display:none" onChange=${choose} />
        <button type="button" disabled=${progress !== null} onClick=${() => input.current.click()}
          title="Choose the files here (several at once): they are copied to the app's data folder for the import, then deleted">
          ${progress !== null ? `Uploading ${progress}` : "Choose files…"}</button>
      </div>
      ${error && html`<div class="error">${error}</div>`}
    </div>`;
}

// The forms of the library: a new method, copies of a project's, CSV files, a duplicate, a deletion
function LibraryForm({ form, folder, projects, onCancel, onDone, onListed, onCurate }) {
  const listed = flowProjects(projects);
  const method = form.method;
  const [parts, setParts] = useState(() => (form.kind === "duplicate" ? [...method.name.slice(0, -1), `${method.name.at(-1)} (copy)`] : ["", "", ""]));
  const [unitText, setUnit] = useState("");
  const [description, setDescription] = useState("");
  const [project, setProject] = useState(listed[0]?.name || "");
  const [files, setFiles] = useState([]);  // the CSV files of an import: [{ path, name }]
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [report, setReport] = useState(null);  // of a copy or an import: what was added, skipped, left out
  // A copy: the methods of the project, those ticked
  const [source, setSource] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  useEffect(() => { if (!project && listed[0]) setProject(listed[0].name); }, [listed.length]);  // the projects read after the form opened
  useEffect(() => {
    if (form.kind !== "copy" || !project) return;
    setSource(null); setChosen(new Set());
    serverRequest(`/api/brightway/methods?${new URLSearchParams({ folder, project })}`).then((r) => setSource(r.methods)).catch((e) => setError(e.message));
  }, [project]);
  const send = (url, body) => {
    setBusy(true); setError(null);
    return serverRequest(url, body).finally(() => setBusy(false));
  };
  // Methods of a project copied a few at a time (all those of an ecoinvent release: 600 methods, 20 s), with their
  // progress; Stop keeps those copied so far
  const [progress, setProgress] = useState(null);  // { done, total }
  const stopped = useRef(false);
  const copyInChunks = async (body, names) => {
    setBusy(true); setError(null); stopped.current = false;
    const out = { added: [], skipped: [] };
    try {
      for (let k = 0; k < names.length && !stopped.current; k += COPY_CHUNK) {
        setProgress({ done: k, total: names.length });
        const r = await serverRequest(`${LIBRARY_API}/copy`, { ...body, methods: names.slice(k, k + COPY_CHUNK) });
        out.added.push(...r.added); out.skipped.push(...r.skipped);
      }
      out.stopped = stopped.current;
      return out;
    } catch (err) {
      if (out.added.length) onListed();
      throw new Error(`${err.message}${out.added.length ? ` (${plural(out.added.length, "model")} copied before it)` : ""}`);
    } finally { setBusy(false); setProgress(null); }
  };
  const name = cleanParts(parts);
  const picked = (source || []).filter((m) => chosen.has(methodKey(m.name))).map((m) => m.name);
  const copyBody = { folder, project };
  const importBody = { folder, project, paths: files.map((f) => f.path), names: files.map((f) => f.name), unit: unitText };
  const reported = (kind, body) => (r) => {
    setReport({ kind, body, project, added: kind === "copy" ? r.added : r.methods, skipped: r.skipped, unmatched: r.unmatched || [], stopped: r.stopped });
    onListed();
  };
  const submit = (e) => {
    e.preventDefault();
    const failed = (err) => setError(err.message);
    if (form.kind === "new") send(LIBRARY_API, { name, unit: unitText, description }).then(onDone).catch(failed);
    else if (form.kind === "copy") copyInChunks(copyBody, picked).then(reported("copy", copyBody)).catch(failed);
    else if (form.kind === "import") send(`${LIBRARY_API}/import`, importBody).then(reported("import", importBody)).catch(failed);
    else if (form.kind === "duplicate") send(`${LIBRARY_API}/${method.id}/duplicate`, { name }).then(onDone).catch(failed);
    else if (form.kind === "delete") send(`${LIBRARY_API}/${method.id}/delete`, {}).then(() => onDone()).catch(failed);
  };
  // The methods skipped because the library has their names, added again with a suffix to their last part
  const rename = (suffix) => {
    const taken = report.skipped.filter((s) => s.taken);
    const done = report.kind === "copy" ? copyInChunks({ ...report.body, on_conflict: "rename", suffix }, taken.map((s) => s.method))
      : send(`${LIBRARY_API}/import`, { ...report.body, on_conflict: "rename", suffix, only: taken.map((s) => libraryModelName(s.name, s.source)) });
    return done.then((r) => {
      setReport({ ...report, added: [...report.added, ...(report.kind === "copy" ? r.added : r.methods)],
        skipped: [...report.skipped.filter((s) => !s.taken), ...r.skipped], renamed: true });
      onListed();
    }).catch((err) => setError(err.message));
  };
  const actions = (label, disabled, danger) => html`
    <div class="form-actions">
      <button type="submit" class=${danger ? "danger" : "primary"} disabled=${!!disabled || busy}>${busy ? "…" : label}</button>
      ${progress ? html`<${CopyProgress} progress=${progress} onStop=${() => { stopped.current = true; }} />`
        : html`<button type="button" onClick=${onCancel}>Cancel</button>`}
      ${!progress && typeof disabled === "string" && html`<span class="muted small">${disabled}</span>`}
    </div>`;
  const noName = !name.length && "Give the method a name";
  if (report) return html`<${AddReport} report=${report} busy=${busy} progress=${progress} onStop=${() => { stopped.current = true; }} error=${error} onRename=${rename}
    onEdit=${(m) => onDone(m)} onCurate=${onCurate} onClose=${() => onDone()} />`;
  if (form.kind === "delete") return html`
    <form class="project-form danger" onSubmit=${submit}>
      <h4>Delete ${method.name.join(" | ")}</h4>
      <p>The method and its ${count(method.factors)} factors are deleted from the library. It cannot be undone (export it as CSV first to keep
        a copy). Databases built with it keep it until they are built again.</p>
      ${error && html`<div class="error">${error}</div>`}
      ${actions("Delete method", false, true)}
    </form>`;
  const head = { new: "New method", copy: "Copy methods of a project", import: "Import CSV files of factors", duplicate: `Duplicate ${method?.name.join(" | ")}` }[form.kind];
  return html`
    <form class="project-form" onSubmit=${submit}>
      <h4>${head}${form.kind === "import" ? html` <${Popover} label="About the CSV files" text="One factor per row: flow name, compartment, subcompartment, unit, factor (a header row with these names may give them in another order, and database and code columns, as the export writes them, find the flows by key). Comma, semicolon or tab separated; a decimal comma is read. A file of several methods names the method of each row: a 'method' column (its parts separated by '|', e.g. EF v3.1 | climate change | GWP100), or 'source', 'family', 'impact category' and 'indicator' columns, and a 'method unit' column its unit. Else a file is one method, named after the file. Each row is matched to an elementary flow of the project: by database and code, else by name and compartments (an 'unspecified' subcompartment is none), its unit checked. Rows of no flow are listed and left out. Curate names sets the names' parts afterwards." />`
        : form.kind === "copy" && html` <${Popover} label="About the copies" text="Each copy keeps the name of its method; an ecoinvent release first in the name (ecoinvent-3.10.1) becomes its source, so in the method lists a copy reads 'EF v3.1 · library/ecoinvent-3.10.1', apart from the project's. Curate names sets the names' parts afterwards, several at once. A method whose name the library has already is skipped, and can then be added with a suffix." />`}</h4>
      ${(form.kind === "copy" || form.kind === "import") && html`<${ProjectSelect} inForm projects=${projects} value=${project} onChange=${setProject}
        label=${form.kind === "copy" ? "From the project" : "Match the flows of the project"} />`}
      ${form.kind === "copy" && (!project ? html`<p class="muted small">Choose a project (its list is still being read)</p>`
        : !source ? !error && html`<${EmptyState} busy>Reading the impact methods of the project…<//>` : html`
        <div class="row">
          <button type="button" onClick=${() => setChosen(new Set(source.map((m) => methodKey(m.name))))}>All ${count(source.length)}</button>
          <button type="button" onClick=${() => setChosen(new Set())}>None</button>
          <span class="muted small">Tick a family to take all its methods</span>
        </div>
        <${ImpactModelList} methods=${source} chosen=${chosen} setChosen=${setChosen} />`)}
      ${form.kind === "import" && html`<label>CSV files <${PathsInput} files=${files} setFiles=${setFiles} accept=".csv,.CSV,.txt" /></label>
        <label>Unit <input value=${unitText} onInput=${(e) => setUnit(e.target.value)} placeholder="Of the methods the files give no unit for (method unit column), e.g. kg CO2-eq" /></label>`}
      ${(form.kind === "new" || form.kind === "duplicate") && html`<${NameParts} parts=${parts} setParts=${setParts} />`}
      ${form.kind === "new" && html`
        <label>Unit <input value=${unitText} onInput=${(e) => setUnit(e.target.value)} placeholder="e.g. kg CO2-eq" /></label>
        <label>Description <textarea rows="2" value=${description} onInput=${(e) => setDescription(e.target.value)} /></label>`}
      ${error && html`<div class="error">${error}</div>`}
      ${actions(form.kind === "copy" ? `Copy ${plural(picked.length, "model")}` : { new: "Create model", import: files.length > 1 ? `Import ${count(files.length)} files` : "Import", duplicate: "Duplicate" }[form.kind],
        form.kind === "copy" ? !picked.length && "Tick the methods to copy" : form.kind === "import" ? !files.length && "Give the CSV files" : noName)}
    </form>`;
}

// What a copy or an import added: the methods added (renamed ones with the name they wanted), those skipped (a name
// the library has: added with a suffix, or left), the rows of no flow of the project
function AddReport({ report, busy, progress, onStop, error, onRename, onEdit, onCurate, onClose }) {
  const [suffix, setSuffix] = useState(" (copy)");
  const taken = report.skipped.filter((s) => s.taken);
  const other = report.skipped.filter((s) => !s.taken);
  const named = (s) => [s.source, ...s.name].filter(Boolean).join(" | ");
  return html`
    <div class="project-form add-report">
      <h4>${report.added.length ? `${plural(report.added.length, "model")} added to the library` : "No model added"}${report.stopped ? " (stopped)" : ""}
        ${report.kind === "import" && report.added.length > 0 && html` <span class="muted small">(factors matched to ${report.project})</span>`}</h4>
      ${report.added.length > 0 && html`<ul class="report-list">${report.added.map((m) => html`
        <li key=${m.id}>${[m.source, ...m.name].filter(Boolean).join(" | ")} <span class="muted small">${plural(m.factors, "factor")}${m.unit ? ` · ${unit(m.unit)}` : ""}${m.origin?.left_out ? ` · ${plural(m.origin.left_out, "factor")} on flows the project lacks, left out` : ""}</span>
          ${m.wanted && html` <span class="muted small">(renamed: the library has ${[m.source, ...m.wanted].filter(Boolean).join(" | ")})</span>`}</li>`)}</ul>`}
      ${taken.length > 0 && html`
        <div class="report-taken">
          <p>${plural(taken.length, "model")} skipped: the library has ${taken.length === 1 ? "a model of this name" : "models of these names"} already.</p>
          <ul class="report-list">${taken.map((s) => html`<li key=${named(s)}>${named(s)}${s.file ? html` <span class="muted small">${s.file}</span>` : ""}</li>`)}</ul>
          <div class="form-actions">
            <label class="inline">Suffix after the last part <input class="suffix-input" value=${suffix} onInput=${(e) => setSuffix(e.target.value)} /></label>
            <button class="primary" disabled=${busy} onClick=${() => onRename(suffix)}
              title="Add them under their names with the suffix after the last part (numbered if that one is taken too)">${busy ? "…" : `Add ${taken.length === 1 ? "it" : "them"} renamed`}</button>
            ${progress ? html`<${CopyProgress} progress=${progress} onStop=${onStop} />`
              : html`<span class="muted small">or leave ${taken.length === 1 ? "it" : "them"} out (Close)</span>`}
          </div>
        </div>`}
      ${other.length > 0 && html`
        <p>${plural(other.length, "model")} not added:</p>
        <ul class="report-list">${other.map((s) => html`<li key=${named(s)}>${named(s)} <span class="muted small">${s.reason}${s.file ? ` · ${s.file}` : ""}</span></li>`)}</ul>`}
      ${report.unmatched.length > 0 && html`
        <p>${plural(report.unmatched.length, "row")} of the ${report.body.paths?.length > 1 ? "files" : "file"} left out (no flow of ${report.project}, or unreadable):</p>
        <${UnmatchedRows} rows=${report.unmatched} />`}
      ${report.kind === "import" && !report.unmatched.length && report.added.length > 0 && html`<p class="muted small">Every row matched a flow of ${report.project}.</p>`}
      ${error && html`<div class="error">${error}</div>`}
      <div class="form-actions">
        ${report.added.length === 1 && html`<button onClick=${() => onEdit(report.added[0])}>Edit the method</button>`}
        ${report.added.length > 0 && html`<button onClick=${onCurate} title="Set the source, family, category and indicator of the library's methods, several at once">Curate names…</button>`}
        <button class=${report.added.length ? "" : "primary"} onClick=${onClose}>Close</button>
      </div>
    </div>`;
}

// The methods of a copy sent this many at a time: each request a second or two, its progress shown
const COPY_CHUNK = 40;
function CopyProgress({ progress, onStop }) {
  return html`<span class="copy-progress"><progress max=${progress.total} value=${progress.done} />
    <span class="muted small">${count(progress.done)} of ${count(progress.total)} copied</span>
    <button type="button" onClick=${onStop} title="Stop after the methods being copied: those copied so far stay in the library">Stop</button></span>`;
}

function UnmatchedRows({ rows }) {
  const files = new Set(rows.map((r) => r.file).filter(Boolean)).size > 1;
  const methods = rows.some((r) => r.method);
  return html`
    <div class="unlinked-list"><table class="load-table">
      <tr>${files && html`<th>File</th>`}<th>Line</th>${methods && html`<th>Method</th>`}<th>Flow</th><th>Compartment</th><th>Unit</th><th class="num">Factor</th><th>Why</th></tr>
      ${rows.slice(0, 200).map((r) => html`<tr key=${`${r.file}:${r.line}`}>${files && html`<td class="muted small">${r.file}</td>`}<td class="num">${r.line}</td>
        ${methods && html`<td class="small">${r.method}</td>`}<td>${r.name || r.code}</td>
        <td>${[r.compartment, r.subcompartment].filter(Boolean).join(", ")}</td><td>${r.unit}</td><td class="num">${r.factor}</td>
        <td class="muted small">${r.reason}</td></tr>`)}
    </table>${rows.length > 200 && html`<p class="muted small">and ${count(rows.length - 200)} more</p>`}</div>`;
}

// ---- Curate names: every method of the library as a table of its name's parts, edited in place or several at once
// (set a part, find and replace, split a part in two, merge two parts), previewed as the method lists group them, then
// applied in one request (/api/library/methods/names). A method renamed keeps its former name: a database built with
// it finds it again and is shown as to rebuild.
const CURATE_LIMIT = 300;  // rows drawn before "Show all"
const draftOf = (m) => ({ id: m.id, source: m.source || "", parts: [...m.name], unit: m.unit || "" });
const tidy = (s) => (s || "").trim().replace(/\s+/g, " ");
const draftName = (d) => ({ source: tidy(d.source).replace(/^library(\/|$)/, "").trim(), name: d.parts.map(tidy).filter(Boolean), unit: tidy(d.unit) });
const draftKey = (d) => { const n = draftName(d); return libraryModelName(n.name, n.source).join("\u001f"); };
// A part of the name, as the bulk tools choose it: 0 the source, 1 the family, 2 the category…
const partLabel = (k) => ["Source", "Family", "Category", "Indicator"][k] || `Part ${k}`;
const partsOf = (d) => [d.source, ...d.parts];
const withParts = (d, all) => { const full = Array.from(all, (p) => p ?? ""); return { ...d, source: full[0] ?? "", parts: full.slice(1) }; };

function CurateNames({ methods, onClose, onApplied }) {
  const [drafts, setDrafts] = useState(() => methods.map(draftOf));
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  // The bulk tools: the part they act on, their values
  const [setPart, setSetPart] = useState(1);
  const [setValue, setSetValue] = useState("");
  const [findPart, setFindPart] = useState(-1);  // -1: every part
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [splitPart, setSplitPart] = useState(1);
  const [splitOn, setSplitOn] = useState("_");
  const [mergePart, setMergePart] = useState(1);
  const [mergeWith, setMergeWith] = useState(" ");
  const original = useMemo(() => new Map(methods.map((m) => [m.id, m])), [methods]);
  const changed = (d) => {
    const m = original.get(d.id), n = draftName(d);
    return n.source !== (m.source || "") || n.name.join("\u001f") !== m.name.join("\u001f") || n.unit !== (m.unit || "");
  };
  const width = Math.max(3, ...drafts.map((d) => d.parts.length));  // the name parts drawn: family, category, indicator, more
  const edits = drafts.filter(changed);
  // What is wrong with the names as they will be: a method with no name, a name starting with "library", two of a name
  const problems = useMemo(() => {
    const out = new Map(), seen = new Map();
    drafts.forEach((d) => {
      const n = draftName(d);
      if (!n.name.length) out.set(d.id, "No name: give it a family at least");
      else if (/^library(\/|$)/.test(n.name[0])) out.set(d.id, "A name cannot start with 'library'");
      const key = draftKey(d);
      if (seen.has(key)) { out.set(d.id, "Two methods of this name"); out.set(seen.get(key), "Two methods of this name"); }
      seen.set(key, d.id);
    });
    return out;
  }, [drafts]);
  const update = (fn, ids = selected) => { setDrafts((now) => now.map((d) => (ids.has(d.id) ? fn(d) : d))); setMessage(null); };
  const setCell = (id, k, value) => update((d) => (k === "unit" ? { ...d, unit: value } : withParts(d, Object.assign([...partsOf(d)], { [k]: value }))), new Set([id]));
  // The tick of the rows to change together (the list's mark; its header ticks all the rows shown)
  const tickAll = (list, on) => setSelected((s) => { const next = new Set(s); list.forEach((d) => (on ? next.add(d.id) : next.delete(d.id))); return next; });
  const mark = { kind: "tick", state: (d) => (selected.has(d.id) ? "on" : "off"), step: (d) => tickAll([d], !selected.has(d.id)), setAll: tickAll,
    label: (d) => `Tick ${d.parts.join(" | ")}` };
  // The bulk changes, on the rows ticked
  const bulkSet = () => update((d) => withParts(d, Object.assign([...partsOf(d)], { [setPart]: setValue })));
  const bulkReplace = () => find && update((d) => withParts(d, partsOf(d).map((p, k) => (findPart < 0 || k === findPart ? (p || "").split(find).join(replace) : p))));
  const bulkSplit = () => splitOn && update((d) => {
    const parts = partsOf(d), value = parts[splitPart] || "", at = value.indexOf(splitOn);
    if (at < 0) return d;
    return withParts(d, [...parts.slice(0, splitPart), value.slice(0, at), value.slice(at + splitOn.length), ...parts.slice(splitPart + 1)]);
  });
  const bulkMerge = () => update((d) => {
    const parts = partsOf(d);
    if (mergePart + 1 >= parts.length) return d;
    const joined = [parts[mergePart], parts[mergePart + 1]].map((p) => p || "").filter((p) => p.trim()).join(mergeWith);
    return withParts(d, [...parts.slice(0, mergePart), joined, ...parts.slice(mergePart + 2)]);
  });
  const apply = () => {
    setBusy(true); setError(null);
    serverRequest(`${LIBRARY_API}/names`, { changes: edits.map((d) => ({ id: d.id, ...draftName(d) })) })
      .then((r) => {
        onApplied(r.methods);
        setDrafts(r.methods.map(draftOf));
        setMessage(`${plural(r.changed.length, "model")} renamed. Databases built with ${r.changed.length === 1 ? "it" : "them"} find ${r.changed.length === 1 ? "it" : "them"} under the former names and are shown as to rebuild, to take the new names.`);
      })
      .catch((e) => setError(e.message)).finally(() => setBusy(false));
  };
  const partOptions = (from = 0, last = width) => Array.from({ length: last + 1 - from }, (_, k) => html`<option value=${k + from}>${partLabel(k + from)}</option>`);
  const none = !selected.size && "Tick the methods to change first";
  // The preview: the models as the impact model lists will group and name them, sorted as the library lists them
  const preview = useMemo(() => [...drafts].sort((a, b) => draftKey(a).toLowerCase().localeCompare(draftKey(b).toLowerCase()))
    .filter((d) => draftName(d).name.length)
    .map((d) => { const n = draftName(d); return { key: d.id, d, model: { name: libraryModelName(n.name, n.source), unit: n.unit } }; }), [drafts]);
  const partCell = (k) => (d) => html`<input value=${partsOf(d)[k] || ""} onInput=${(e) => setCell(d.id, k, e.target.value)}
    aria-label=${`${partLabel(k)} of ${d.parts.join(" | ")}`} placeholder=${k === 0 ? "none" : ""} />`;
  return html`
    <div class="project-form curate-names">
      <h4>Curate names <${Popover} label="About the names" text="A method is named by parts: its source (the release it came from, or none), its family (e.g. EF v3.1), its category (climate change), its indicator (GWP100), and more parts if need be. In a model and in the method lists, a library method's source is 'library', or 'library/<source>': the lists group the methods by family and source ('EF v3.1 · library/ecoinvent-3.10.1'). Edit a part in place, or tick rows and change them together; the preview shows the names as the lists will read them. Nothing is written until Apply. A method renamed keeps its former name: databases built with it find it and are shown as to rebuild." />
        <button class="link close" onClick=${onClose} aria-label="Close Curate names">×</button></h4>
      <div class="curate-tools">
        <div class="curate-tool"><span>Set</span><select value=${setPart} onChange=${(e) => setSetPart(Number(e.target.value))} aria-label="Part to set">${partOptions(0, 3)}</select>
          <span>to</span><input value=${setValue} onInput=${(e) => setSetValue(e.target.value)} aria-label="Value of the part" placeholder="(empty: none)" />
          <button disabled=${!!none} title=${none || "Set this part of the methods ticked"} onClick=${bulkSet}>Set</button></div>
        <div class="curate-tool"><span>Replace</span><input value=${find} onInput=${(e) => setFind(e.target.value)} aria-label="Text to find" placeholder="text" />
          <span>with</span><input value=${replace} onInput=${(e) => setReplace(e.target.value)} aria-label="Replacement" placeholder="(nothing)" />
          <span>in</span><select value=${findPart} onChange=${(e) => setFindPart(Number(e.target.value))} aria-label="Part to search"><option value="-1">every part</option>${partOptions()}</select>
          <button disabled=${!!none || !find} title=${none || "Replace the text in the methods ticked"} onClick=${bulkReplace}>Replace</button></div>
        <div class="curate-tool"><span>Split</span><select value=${splitPart} onChange=${(e) => setSplitPart(Number(e.target.value))} aria-label="Part to split">${partOptions()}</select>
          <span>in two at the first</span><input class="sep-input" value=${splitOn} onInput=${(e) => setSplitOn(e.target.value)} aria-label="Separator to split on" />
          <button disabled=${!!none || !splitOn} title=${none || "The text after the separator becomes the next part; the parts after move right"} onClick=${bulkSplit}>Split</button></div>
        <div class="curate-tool"><span>Merge</span><select value=${mergePart} onChange=${(e) => setMergePart(Number(e.target.value))} aria-label="Part to merge">${partOptions(0, width - 1)}</select>
          <span>with the next part, joined by</span><input class="sep-input" value=${mergeWith} onInput=${(e) => setMergeWith(e.target.value)} aria-label="Text joining the two parts" />
          <button disabled=${!!none} title=${none || "The two parts become one; the parts after move left"} onClick=${bulkMerge}>Merge</button></div>
      </div>
      <p class="muted small">${selected.size ? `${count(selected.size)} ticked` : "Tick rows to change them together"}</p>
      <${ListView} columnsKey="curateColumns" className="curate-list" noun="model" rows=${drafts} rowKey=${(d) => d.id} mark=${mark} limit=${CURATE_LIMIT} filter
        filterLabel="Filter the models" match=${(d) => `${d.source} ${d.parts.join(" ")} ${d.unit}`} nameWidth=${110}
        rowClass=${(d) => `${changed(d) ? "edited" : ""}${problems.get(d.id) ? " problem" : ""}`} rowProps=${(d) => ({ title: problems.get(d.id) || undefined })}
        columns=${[
          { key: "p0", label: partLabel(0), value: (d) => partsOf(d)[0] || "", cell: partCell(0) },
          ...Array.from({ length: width }, (_, j) => ({ key: `p${j + 1}`, label: partLabel(j + 1), width: 130, value: (d) => partsOf(d)[j + 1] || "", cell: partCell(j + 1) })),
          { key: "unit", label: "Unit", width: 110, value: (d) => d.unit, cell: (d) => html`<input class="unit-input" value=${d.unit} onInput=${(e) => setCell(d.id, "unit", e.target.value)} aria-label=${`Unit of ${d.parts.join(" | ")}`} />` },
          { key: "undo", label: "", kind: "actions", sort: false, width: 30, value: () => "", cell: (d) => changed(d) && html`<button class="link" title="Undo the changes of this method" aria-label="Undo"
            onClick=${(e) => { e.stopPropagation(); update(() => draftOf(original.get(d.id)), new Set([d.id])); }}>↺</button>` },
        ]} />
      <details class="curate-preview" open>
        <summary>Preview: the names as the impact model lists will read them <span class="muted small">(grouped by impact method and source)</span></summary>
        <${ImpactModelList} rows=${preview} foldedAtFirst=${() => false} rowClass=${(r) => (changed(r.d) ? "edited" : "")} />
      </details>
      ${error && html`<div class="error">${error}</div>`}
      ${message && html`<p class="muted small">${message}</p>`}
      <div class="form-actions">
        <button class="primary" disabled=${busy || !edits.length || problems.size > 0} onClick=${apply}>${busy ? "…" : edits.length ? `Apply ${plural(edits.length, "change")}` : "Apply"}</button>
        <button disabled=${!edits.length} onClick=${() => { setDrafts(methods.map(draftOf)); setMessage(null); }}>Discard</button>
        ${problems.size > 0 && html`<span class="error small">${plural(problems.size, "name")} to fix first (red rows)</span>`}
        ${edits.length > 0 && !problems.size && html`<span class="muted small">Databases built with the methods renamed will be shown as to rebuild</span>`}
        <span class="spacer"></span>
        <button onClick=${onClose}>Close</button>
      </div>
    </div>`;
}

// A factor's value, written when it is left (Enter or a click away)
function FactorInput({ value, onCommit, label }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const x = Number(text.trim().replace(",", "."));
    if (text.trim() === "" || !Number.isFinite(x)) { setText(String(value)); return; }
    if (x !== value) onCommit(x);
  };
  return html`<input class="factor-input" value=${text} aria-label=${label} onInput=${(e) => setText(e.target.value)} onBlur=${commit}
    onKeyDown=${(e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } else if (e.key === "Escape") setText(String(value)); }} />`;
}

const FACTOR_LIMIT = 300;  // rows drawn before "Show all"

// The editor of a method of the library: its name, unit and description, its factors (changed, removed, added from
// the flows of a project), a CSV file imported into it, and the other actions
function MethodEditor({ id, folder, projects, onClose, onChanged, onForm }) {
  const [method, setMethod] = useState(null);
  const [error, setError] = useState(null);
  const [parts, setParts] = useState(null);
  const [unitText, setUnit] = useState("");
  const [description, setDescription] = useState("");
  const [project, setProject] = useState(null);
  const [kind, setKind] = useState("emission");
  const [value, setValue] = useState("1");
  const [csv, setCsv] = useState(null);  // the path of a CSV file to import into the method (null: closed)
  const [report, setReport] = useState(null);
  const [saving, setSaving] = useState(false);
  const read = (p = project) => serverRequest(`${LIBRARY_API}/${id}${p ? `?${new URLSearchParams({ folder, project: p })}` : ""}`)
    .then((m) => {
      setMethod(m); setError(null);
      if (parts === null) { setParts([...m.name]); setUnit(m.unit); setDescription(m.description || ""); }
      if (p === null) {  // the project the method came from, else the first with elementary flows
        const listed = flowProjects(projects);
        const first = listed.find((q) => q.name === m.origin?.project)?.name || listed[0]?.name;
        if (first) { setProject(first); read(first); }
      }
    }).catch((e) => setError(e.message));
  useEffect(() => { read(null); }, [id]);
  const change = (body) => serverRequest(`${LIBRARY_API}/${id}/factors`, body).then(() => { read(); onChanged(); }).catch((e) => setError(e.message));
  const save = (e) => {
    e.preventDefault();
    setSaving(true);
    serverRequest(`${LIBRARY_API}/${id}`, { name: cleanParts(parts), unit: unitText, description })
      .then((m) => { setParts([...m.name]); read(); onChanged(); }).catch((err) => setError(err.message)).finally(() => setSaving(false));
  };
  const importCsv = () => serverRequest(`${LIBRARY_API}/import`, { folder, project, path: csv, id })
    .then((r) => { setReport(r); setCsv(null); read(); onChanged(); }).catch((e) => setError(e.message));
  if (!method) return error ? html`<div class="error">${error}</div>` : html`<${EmptyState} busy>Reading the method…<//>`;
  const edited = parts && (cleanParts(parts).join("\u001f") !== method.name.join("\u001f") || unitText !== method.unit || description !== (method.description || ""));
  const coverage = method.coverage;
  const added = (n) => change({ set: [{ database: n.database, code: n.code, name: n.name, categories: n.categories, unit: n.unit, cf: Number(value.replace(",", ".")) }] });
  return html`
    <div class="project-form method-editor">
      <h4>${method.name.join(" | ")} <span class="muted small">· library</span>
        <button class="link close" onClick=${onClose} aria-label="Close the editor">×</button></h4>
      <form class="source-form" onSubmit=${save}>
        <${NameParts} parts=${parts} setParts=${setParts} />
        <label>Unit <input value=${unitText} onInput=${(e) => setUnit(e.target.value)} placeholder="e.g. kg CO2-eq" /></label>
        <label>Description <textarea rows="2" value=${description} onInput=${(e) => setDescription(e.target.value)} /></label>
        ${edited && html`<div class="form-actions"><button type="submit" class="primary" disabled=${saving || !cleanParts(parts).length}>Save</button>
          <button type="button" onClick=${() => { setParts([...method.name]); setUnit(method.unit); setDescription(method.description || ""); }}>Undo</button>
          <span class="muted small">Databases built with the method: rebuild them to take the change</span></div>`}
      </form>
      ${error && html`<div class="error">${error}</div>`}
      <fieldset>
        <legend>Factors <${Popover} label="About the factors" text="One factor per elementary flow, kept with its database and code and shown with the flow's name, compartments and unit. A change is saved at once. In the project chosen here, a factor whose flow the project does not have (by key, code, or name and compartments) is greyed out: a build of that project leaves it out. Databases built with the method take the changes when they are built again (Projects shows them as to rebuild)." /></legend>
        <div class="row library-tools">
          <${ProjectSelect} projects=${projects} value=${project || ""} onChange=${(p) => { setProject(p); read(p); }} label="Flows of the project" />
          ${coverage && html`<span class="muted small">${count(coverage.matched)} of ${count(coverage.total)} factors on flows of ${coverage.project}</span>`}
        </div>
        ${project && html`
          <div class="row library-add">
            <select value=${kind} onChange=${(e) => setKind(e.target.value)} aria-label="Kind of flow">
              <option value="emission">Emission</option><option value="resource">Resource</option></select>
            <input class="factor-input" value=${value} onInput=${(e) => setValue(e.target.value)} aria-label="Factor of the flow to add" title="The factor of the flow picked" />
            <${NodePicker} key=${`${project}:${kind}`} folder=${folder} project=${project} kind=${kind}
              placeholder=${`Add a factor: search the ${kind === "resource" ? "resources" : "emissions"} of ${project}`} onPick=${added} />
          </div>`}
        ${!method.factors.length ? html`<p class="muted small">No factor yet: search a flow above to add one, or import a CSV file.</p>` : html`
          <${ListView} columnsKey="methodFactorColumns" className="factor-list" noun="factor" rows=${method.factors} rowKey=${(f) => `${f.database}/${f.code}`} limit=${FACTOR_LIMIT}
            filter=${method.factors.length > 10} filterLabel="Filter the factors" match=${(f) => `${f.name} ${f.categories.join(" ")} ${f.database} ${f.unit}`}
            rowClass=${(f) => (f.reason ? "muted" : "")} rowProps=${(f) => ({ title: f.reason ? `Not in ${project}: ${f.reason}` : undefined })}
            columns=${[
              { key: "name", label: "Flow", value: (f) => f.name || f.code },
              { key: "compartment", label: "Compartment", value: (f) => f.categories.join(", ") },
              { key: "unit", label: "Unit", kind: "unit", width: 60, value: (f) => unit(f.unit) },
              { key: "database", label: "Database", kind: "text", width: 120, value: (f) => f.database },
              { key: "cf", label: "Factor", kind: "num", width: 96, value: (f) => f.cf,
                cell: (f) => html`<${FactorInput} value=${f.cf} label=${`Factor of ${f.name}`} onCommit=${(cf) => change({ set: [{ database: f.database, code: f.code, cf }] })} />` },
              { key: "remove", label: "", kind: "actions", sort: false, width: 30, value: () => "", cell: (f) => html`<button class="link" aria-label=${`Remove the factor of ${f.name}`} title="Remove this factor"
                onClick=${(e) => { e.stopPropagation(); change({ remove: [[f.database, f.code]] }); }}>×</button>` },
            ]} />`}
      </fieldset>
      ${csv !== null && html`
        <div class="library-csv">
          <label>CSV file, matched to the flows of ${project}: its factors are set in this method
            <${PathInput} value=${csv} onChange=${setCsv} accept=".csv,.CSV,.txt" placeholder="Path of the CSV file" /></label>
          <div class="form-actions"><button class="primary" disabled=${!csv || !project} onClick=${importCsv}>Import</button>
            <button onClick=${() => setCsv(null)}>Cancel</button></div>
        </div>`}
      ${report && html`<div class="library-csv">
        <p>${count(report.matched)} ${report.matched === 1 ? "factor" : "factors"} set${report.unmatched.length ? `; ${count(report.unmatched.length)} rows left out:` : "."}
          <button class="link" onClick=${() => setReport(null)}>Dismiss</button></p>
        ${report.unmatched.length > 0 && html`<${UnmatchedRows} rows=${report.unmatched} />`}</div>`}
      <div class="form-actions">
        <button onClick=${() => { setCsv(""); setReport(null); }} disabled=${!project}>Import CSV…</button>
        <button onClick=${() => saveCsv(id)}>Export CSV</button>
        <button onClick=${() => onForm("duplicate")}>Duplicate…</button>
        <span class="spacer"></span>
        <button class="danger" onClick=${() => onForm("delete")}>Delete…</button>
      </div>
    </div>`;
}

// ---------------------------------------------------------------- create dataset
// A new process, entered as in SimaPro, written into a Brightway project (lca_viewer.editing)
const DATASET_SECTIONS = [
  ["technosphere", "Inputs from technosphere", "process", "Search a process"],
  ["resource", "Inputs from nature", "resource", "Search a resource"],
  ["emission", "Emissions", "emission", "Search an emission and its compartment"],
  ["waste", "Waste to treatment", "process", "Search the process treating the waste"],
  ["avoided", "Avoided products", "process", "Search the process it replaces"],
];
const DOCUMENTATION_FIELDS = [
  ["technology", "Technology"], ["time period", "Time period"], ["geography", "Geography"],
  ["data sources", "Data sources and literature"], ["collection method", "Collection method"],
  ["data treatment", "Data treatment"], ["allocation rules", "Allocation rules"], ["verification", "Verification"],
  ["data entry by", "Data entry by"],
];
const BW_UNITS = ["kilogram", "cubic meter", "kilowatt hour", "megajoule", "unit", "ton kilometer", "square meter",
  "square meter-year", "hectare", "litre", "meter", "kilometer", "hour", "person kilometer", "kilogram day"];
const DRAFT_KEY = "lca_viewer.datasetDraft";
const emptyDraft = () => ({
  project: "", database: "", newDatabase: "",
  process: { name: "", location: "GLO", comment: "", documentation: {} },
  products: [{ name: "", amount: "1", unit: "kilogram", allocation: "100", comment: "" }],
  exchanges: [],
});
// A flow's compartment, a process's location (processes imported from SimaPro have categories too)
const FLOW_NODE_TYPES = ["emission", "natural resource", "economic", "inventory indicator", "social"];
const nodeLabel = (n) => (FLOW_NODE_TYPES.includes(n.type) ? (n.categories || []).join(", ") : n.location);

// Search box over the processes or flows of a project; picking one adds it as an exchange
// The fields the filters of the search of a project can use (what /api/brightway/search reads without opening the datasets)
const NODE_FILTER_FIELDS = { process: ["location", "reference_product", "name", "database"], flow: ["compartment", "subcompartment", "name", "unit", "database"] };

// The search of a process or a flow of the project, for the exchanges of a dataset: words and filters (always shown while
// it is open, as in the search of the top bar), the values of the filters read from the project
function NodePicker({ folder, project, kind, placeholder, onPick }) {
  const flows = kind !== "process";
  const [text, setText] = useState("");
  const [filters, setFilters] = useState(() => emptyQuery(flows ? "compartment" : "location", "eq"));
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState(null);
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const predicate = useMemo(() => toPredicate(filters), [filters]);
  const activeFilters = filters.conditions.filter((c) => c.value.trim()).length;
  const searching = Boolean(text.trim() || predicate);  // the words alone search too
  const source = useMemo(() => ({
    options: (field, q, limit) => serverRequest(`/api/brightway/options?folder=${encodeURIComponent(folder)}&project=${encodeURIComponent(project)}`
      + `&kind=${kind}&field=${field}&q=${encodeURIComponent(q)}&limit=${limit}`),
  }), [folder, project, kind]);
  useEffect(() => {
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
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
  const pick = (n) => { onPick(n); setText(""); setResults(null); setOpen(false); };
  function onKey(e) {
    if (e.key === "Escape") { setOpen(false); return; }
    if (!results?.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(active + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(active - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(results[active]); }
  }
  return html`
    <div class="node-picker" ref=${box}>
      <input value=${text} placeholder=${placeholder} onInput=${(e) => { setText(e.target.value); setOpen(true); }} onFocus=${() => setOpen(true)}
        onKeyDown=${onKey} disabled=${!project} />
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
                   onMouseDown=${(e) => { e.preventDefault(); pick(n); }}>
                <div><b>${n.name}</b> <span class="loc-chip">${nodeLabel(n)}</span></div>
                <small>${kind === "process" && n.reference_product ? `${n.reference_product} · ` : ""}${unit(n.unit || "")} · ${n.database}</small>
              </div>`)}
          </div>
        </div>`}
    </div>`;
}

// ---------------------------------------------------------------- editing: shared pieces
// What the windows, the tree and the right sidebar need of Edit mode: { editing, origin, staged, locked, stale,
// stage(change), openForm(what) }. Outside edit mode only ``editing`` (false) is there.
const EditorContext = createContext({ editing: false, staged: [], locked: [] });
// What a double-click (or Enter) on a row of a process, a flow or a model does in the tab it is in (docs/ui.md, *Row
// clicks*): ``process(index, inTab)``, ``flow(target, inTab)`` (``target``: { flow }), ``model(method, inTab)``. ``inTab``:
// Ctrl/⌘, in a new tab. Given by each tab (``TabTree``, ``FlowTab``, ``ModelTab``) to its lists and windows: a process
// becomes the process of a process tab, a flow the flow of a flow tab, a model the model of a model tab; anything else
// opens in a new tab.
const TabUseContext = createContext(null);
// The floating windows of the workspace (``App``): { open(target, from), closeUnpinned(except), unpinnedOpen(except) }.
// A tab or a window opens an object (a process, a flow, an impact model, an exchange) in a floating window here; the
// windows are above the panes, not in a tab, so they stay when another tab is shown.
const WindowsContext = createContext(null);
const activityOf = (index, method) => request(`/api/activity/${index}?method=${method}`);
// The gestures of a row (the same in the tree, its graph and the lists of the windows): a click selects, a right-click
// opens its window (as Space), a double-click uses it in the tab (as Enter), Ctrl/⌘ + double-click in a new tab (as
// Ctrl/⌘+Enter). ``use(inTab, e)``; the second click does not select the text.
const dblUse = (use) => (use ? {
  onDblClick: (e) => { e.stopPropagation(); use(e.ctrlKey || e.metaKey, e); },
  onMouseDown: (e) => { if (e.detail > 1) e.preventDefault(); },
} : {});
// Where a gesture on a row happened, for the window it opens: the pointer, else (a key) the right of the row
const pointOf = (e) => {
  if (e?.clientX || e?.clientY) return [e.clientX, e.clientY];
  const r = e?.currentTarget?.getBoundingClientRect?.() || e?.target?.getBoundingClientRect?.();
  return r ? [Math.round(r.left + r.width / 2), r.top] : [Math.round(window.innerWidth / 3), 96];
};
// The tooltip line of a row's name: what its gestures do
const rowHint = (open, use) => [open && "Right-click or Space: its window", use && "Double-click or Enter: use it in this tab (Ctrl/⌘: in a new tab)"]
  .filter(Boolean).join(" · ");
const bwQuery = (o) => `folder=${encodeURIComponent(o.folder)}&project=${encodeURIComponent(o.project)}`;
const datasetUrl = (o, database, code) => `/api/brightway/dataset?${bwQuery(o)}&database=${encodeURIComponent(database)}&code=${encodeURIComponent(code)}`;

// A dataset as the form holds it: amounts are text. A copy has no identity: no ids, no product codes.
// ``id`` (of an exchange, of a product's exchange) lets the server change what is there instead of rewriting it.
function formOf(read, copy = false) {
  return {
    process: { name: copy ? `${read.process.name} (copy)` : read.process.name, location: read.process.location || "GLO",
      comment: read.process.comment || "", documentation: read.process.documentation || {} },
    products: read.products.map((p) => ({ ...(copy ? {} : { code: p.code, id: p.id, processCode: p.process_code }), name: p.name,
      amount: String(p.amount), unit: p.unit, allocation: String(p.allocation), comment: p.comment || "" })),
    exchanges: read.exchanges.map((e) => ({ ...(copy ? {} : { id: e.id }), section: e.section, node: e.node, amount: String(e.amount),
      comment: e.comment || "", sd2: e.sd2 ? String(e.sd2) : "" })),
  };
}

// What the server writes for a form (``code``: the dataset it replaces, if any)
function specOf(draft, target, code) {
  const several = draft.products.length > 1;
  return {
    database: target, new_database: draft.database === "__new__", ...(code ? { code } : {}),
    process: draft.process,
    products: draft.products.map((p) => ({ code: p.code, name: p.name, unit: p.unit, comment: p.comment,
      amount: Number(p.amount), allocation: several ? Number(p.allocation) : 100 })),
    exchanges: draft.exchanges.map((e) => ({ id: e.id, section: e.section, database: e.node.database, code: e.node.code,
      amount: Number(e.amount), comment: e.comment, sd2: e.sd2 ? Number(e.sd2) : null })),
  };
}

// Change one thing in a dataset (any process of it): what is staged for it, or else what the project holds, is
// changed by ``patch(draft, read)`` and staged again. Rejects when the database is locked.
async function quickEdit(ctx, database, code, patch) {
  const read = await serverRequest(datasetUrl(ctx.origin, database, code));
  if (read.locked) throw new Error(`${read.database} is locked: unlock it in Projects to change what it contains`);
  const staged = ctx.staged.find((c) => c.kind === "edit" && c.database === read.database && c.code === read.code);
  const draft = structuredClone(staged?.form || { ...emptyDraft(), project: ctx.origin.project, database: read.database, ...formOf(read) });
  patch(draft, read);
  await ctx.stage({ id: staged?.id, kind: "edit", title: `Edit ${draft.process.name}`, database: read.database, code: read.code,
    spec: specOf(draft, read.database, read.code), form: draft });
}

// The exchange of a dataset's form that a row of a window stands for: the one linked to the same node
// (``input``: [database, code]). ``shown`` is the amount the window shows, which for a process allocated from a
// multi-output one is its share of the dataset's: the ratio of the two is kept when the amount is changed.
function patchExchange(input, shown, text) {
  return (draft) => {
    const value = Number(text);
    if (!Number.isFinite(value)) throw new Error("Give a number");
    const found = draft.exchanges.filter((x) => x.node.database === input[0] && x.node.code === input[1]);
    if (!found.length) throw new Error("This exchange is not in the dataset any more: reopen it");
    const exchange = found.reduce((best, x) => (Math.abs(Math.abs(Number(x.amount)) - Math.abs(shown)) < Math.abs(Math.abs(Number(best.amount)) - Math.abs(shown)) ? x : best));
    const ratio = Math.abs(shown) / (Math.abs(Number(exchange.amount)) || Math.abs(shown) || 1);
    exchange.amount = String((Number(exchange.amount) < 0 ? -1 : 1) * Math.abs(value) / ratio);
  };
}
// The patch of a dataset's form that links the exchange of ``input`` ([database, code]) to another process or flow
function patchSupplier(input, node) {
  return (draft) => {
    const exchange = draft.exchanges.find((x) => x.node.database === input[0] && x.node.code === input[1]);
    if (!exchange) throw new Error("This exchange is not in the dataset any more: reopen it");
    exchange.node = node;
  };
}

// A value that can be changed by double-clicking it in edit mode: ``onCommit(text)`` returns a promise.
// ``edit``: what the input starts with when that differs from what is shown; ``load``: the same, fetched when needed;
// ``format``: how the value is shown (the input has it in full). ``start``: a token (any new object) that opens the
// input without a double-click, ``onStarted`` is then called, whether or not it could open.
function Editable({ value, display, edit, multiline, load, onCommit, disabled, title, format, start, onStarted, className = "" }) {
  const ctx = useContext(EditorContext);
  const [text, setText] = useState(null);  // null: not being edited
  const [shown, setShown] = useState(null);  // what was just staged, until the model is built again
  const input = useRef(null);
  const closing = useRef(false);
  const begin = async (e) => {
    e?.stopPropagation();
    closing.current = false;
    try { setText(load ? await load() : edit ?? String(value ?? "")); } catch (err) { window.alert(err.message); }
  };
  useEffect(() => setShown(null), [value]);
  useEffect(() => { if (text !== null) input.current?.focus(); }, [text === null]);
  useEffect(() => {
    if (!start) return;
    if (ctx.editing && !disabled) begin();
    onStarted?.();
  }, [start]);
  const looks = (v) => (format && Number.isFinite(Number(v)) ? format(Number(v)) : v);
  if (!ctx.editing) return html`<span class=${className}>${display ?? looks(value)}</span>`;
  if (disabled) return html`<span class=${`${className} locked`} title=${title || "Locked: unlock its database in Projects to change it"}>${display ?? looks(value)}</span>`;
  const finish = (commit) => {
    if (closing.current) return;  // Enter or Escape came first: the blur that follows is not a second answer
    closing.current = true;
    const typed = text;
    setText(null);
    if (!commit || typed === null || typed === (edit ?? String(value ?? ""))) return;
    onCommit(typed).then(() => setShown(typed)).catch((err) => window.alert(err.message));
  };
  if (text !== null) {
    const keys = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); finish(false); }
      else if (e.key === "Enter" && (!multiline || e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); finish(true); }
      e.stopPropagation();
    };
    const props = { ref: input, value: text, onInput: (e) => setText(e.target.value), onKeyDown: keys, onBlur: () => finish(true),
      onClick: (e) => e.stopPropagation(), onDblClick: (e) => e.stopPropagation() };
    return multiline
      ? html`<textarea class="editing" rows="4" ...${props}></textarea>`
      : html`<input class="editing" size=${Math.max(4, Math.min(40, text.length + 2))} ...${props} />`;
  }
  return html`<span class=${`${className} editable ${shown !== null ? "staged" : ""}`} title=${title || "Double-click to change it"}
    onClick=${(e) => e.detail > 1 && e.stopPropagation()} onDblClick=${begin}>${shown !== null ? looks(shown) : (display ?? looks(value))}</span>`;
}

// ---------------------------------------------------------------- the process form (staged, not written)
// The form of a process: a new one (empty, or a copy of any process of the project) or, with ``edit``
// { database, code }, any dataset of the project. Saving *stages* the change (``onStage``): nothing
// reaches Brightway until the staged changes are applied from the right sidebar.
// ``current``: { folder, project, database } the open database was built from; ``initial``: a change staged
// before ({ id, form }) to open again; ``copyFrom``: { database, code } a process to start from;
// ``deleted``: Set of "database/code" of the datasets staged for deletion (they stop using what they use);
// ``staged``: the staged changes (an edit of the same dataset is opened again); ``locked``: locked databases.
function DatasetForm({ onClose, current, edit, initial, copyFrom: start, deleted, staged, locked = [], onStage }) {
  const folder = current.folder;
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState(null);
  const fresh = !edit && !initial && !start;  // a new process from scratch: the form is a draft kept in the browser
  const [draft, setDraft] = useState(() => {
    const base = { ...emptyDraft(), project: current.project, ...(edit ? { database: edit.database } : {}) };
    if (initial?.form) return { ...base, ...initial.form, project: current.project };
    if (!fresh) return base;
    try { return { ...base, ...JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"), project: current.project }; } catch { return base; }
  });
  const [original, setOriginal] = useState(null);  // edit: the dataset as read, with what uses it
  const [template, setTemplate] = useState(null);  // new: the process the form was filled from
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (fresh) try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* storage unavailable */ } }, [draft]);
  useEffect(() => {
    serverRequest(`/api/brightway?folder=${encodeURIComponent(folder)}`).then(setProjects).catch((e) => setError(e.message));
  }, []);

  function copyFrom(node) {
    setError(null);
    serverRequest(datasetUrl(current, node.database, node.code)).then((read) => {
      setDraft((d) => ({ ...d, ...formOf(read, true) }));
      setTemplate({ name: read.process.name, database: read.database, warnings: read.warnings });
    }).catch((e) => setError(e.message));
  }
  useEffect(() => {
    if (edit) {
      serverRequest(datasetUrl(current, edit.database, edit.code)).then((read) => {
        if (read.locked) throw new Error(`${read.database} is locked: unlock it in Projects to change what it contains`);
        setOriginal(read);
        // a change staged before (this one, or an edit of the same dataset): its form, not what is in the project
        const before = initial?.form ? initial : (staged || []).find((c) => c.kind === "edit" && c.database === read.database && c.code === read.code);
        setDraft((d) => ({ ...d, ...(before?.form || formOf(read, false)), database: read.database, project: current.project }));
      }).catch((e) => setError(e.message));
    } else if (start) copyFrom(start);
  }, []);

  const usable = (projects?.projects || []).filter((p) => p.twofive);
  const project = usable.find((p) => p.name === current.project);
  const writable = (project?.databases || []).filter((d) => (d.processes || d.backend === "multifunctional") && !locked.includes(d.name));
  const set = (changes) => setDraft((d) => ({ ...d, ...changes }));
  const setProcess = (changes) => set({ process: { ...draft.process, ...changes } });
  const setProduct = (i, changes) => set({ products: draft.products.map((p, k) => (k === i ? { ...p, ...changes } : p)) });
  const [replacing, setReplacing] = useState(null);  // the exchange whose process or flow is being replaced
  const setExchange = (i, changes) => set({ exchanges: draft.exchanges.map((e, k) => (k === i ? { ...e, ...changes } : e)) });
  const several = draft.products.length > 1;
  const shares = draft.products.reduce((s, p) => s + (Number(p.allocation) || 0), 0);
  const target = draft.database === "__new__" ? draft.newDatabase.trim() : draft.database;
  const targetDb = (project?.databases || []).find((d) => d.name === draft.database);
  // What uses the dataset, apart from datasets staged for deletion; a product they use cannot be removed
  const users = (original?.used_by || []).filter((u) => !deleted?.has(`${u.database}/${u.code}`));
  const used = (p) => !!p.code && users.some((u) => u.uses[1] === p.code);
  const problems = [
    !project && "the project is not available",
    !target && "choose a database",
    locked.includes(target) && `${target} is locked`,
    edit && !original && "the dataset is not read yet",
    !draft.process.name.trim() && "name the process",
    draft.products.some((p) => !p.name.trim() || !Number(p.amount)) && "give each product a name and an amount",
    several && Math.abs(shares - 100) > 1e-6 && `the allocation percentages add up to ${shares}, not 100`,
    several && targetDb && targetDb.backend !== "multifunctional" && (edit
      ? `${targetDb.name} cannot hold co-products: copy this dataset into a new database instead`
      : `${targetDb.name} cannot hold co-products: write into a new database`),
    draft.exchanges.some((e) => e.amount === "" || Number.isNaN(Number(e.amount))) && "give each exchange an amount",
    draft.exchanges.some((e) => e.sd2 && !(Number(e.sd2) > 1)) && "SD² must be greater than 1",
  ].filter(Boolean);

  function stage() {
    setBusy(true);
    setError(null);
    onStage({ id: initial?.id, kind: edit ? "edit" : "create", title: `${edit ? "Edit" : "New"} ${draft.process.name.trim()}`,
      database: target, ...(edit && original ? { code: original.code } : {}),
      spec: specOf(draft, target, edit && original ? original.code : null), form: draft })
      .then(() => { if (fresh) try { localStorage.removeItem(DRAFT_KEY); } catch { /* storage unavailable */ } onClose(); })
      .catch((e) => { setBusy(false); setError(e.message); });
  }

  const footer = html`
    <div class="form-actions">
      <span class="muted small">${problems.length ? `To stage: ${problems.join(", ")}.` : ""}</span>
      <span class="spacer"></span>
      ${fresh && html`<button onClick=${() => { if (confirm("Clear this form?")) { setDraft({ ...emptyDraft(), project: current.project, database: draft.database }); setTemplate(null); } }}>Clear</button>`}
      <button class="primary" disabled=${problems.length > 0 || busy} onClick=${stage}
        title=${`Stage: nothing is written yet. Staged changes are made together by Apply, in project ${current.project}; the models of the databases they touch are then built again.`}>${edit || initial ? "Stage the change" : "Stage the new process"}</button>
    </div>`;
  // Esc closes the form, unless a picker or a field being edited inside takes it
  return html`
    <${Modal} title=${edit ? `Edit ${original ? original.process.name : "a dataset"}` : "New process"} className="dataset-dialog" onClose=${onClose}
      footer=${footer} escapes=${(e) => !e.target.closest?.(".node-picker, .editing")}>
      ${error && html`<div class="error">${error}</div>`}
      ${edit
        ? null
        : html`
          <section>
            <h3>Save into</h3>
            <div class="dataset-target">
              <label>Database
                <select value=${draft.database} onChange=${(e) => set({ database: e.target.value })} disabled=${!project}>
                  <option value="">Choose…</option>
                  ${writable.map((d) => html`<option value=${d.name}>${d.name}${d.backend === "multifunctional" ? "" : " (single-output only)"}</option>`)}
                  <option value="__new__">New database…</option>
                </select></label>
              ${draft.database === "__new__" && html`
                <label>Name of the new database <input value=${draft.newDatabase} placeholder="Name"
                  onInput=${(e) => set({ newDatabase: e.target.value })} /></label>`}
            </div>
            <p class="muted small">Inputs and emissions are searched in project ${current.project}, in all its databases.</p>
          </section>
          <section>
            <h3>Start from <span class="muted">an empty process, or a copy of a process of the project</span></h3>
            <div class="dataset-template">
              <${NodePicker} folder=${folder} project=${current.project} kind="process"
                placeholder="Search a process to copy, ecoinvent included…" onPick=${copyFrom} />
            </div>
            ${template && html`
              <p class="muted small">Filled from <b>${template.name}</b> (${template.database}); that process is not changed, a new one is written.</p>
              ${template.warnings.length > 0 && html`<ul class="dataset-warnings">${template.warnings.map((w) => html`<li>${w}</li>`)}</ul>`}`}
          </section>`}
      <section>
        <h3>Process</h3>
        <div class="dataset-process">
          <label class="grow">Name <input value=${draft.process.name} onInput=${(e) => setProcess({ name: e.target.value })}
            placeholder="Name" /></label>
          <label>Location <input class="short" value=${draft.process.location} onInput=${(e) => setProcess({ location: e.target.value })}
            placeholder="GLO, FR, RER…" /></label>
        </div>
        <label>Comment <textarea rows="2" value=${draft.process.comment} onInput=${(e) => setProcess({ comment: e.target.value })}
          placeholder="What the process covers, main assumptions"></textarea></label>
        <details>
          <summary>Documentation (${DOCUMENTATION_FIELDS.filter(([k]) => draft.process.documentation[k]).length} of ${DOCUMENTATION_FIELDS.length} filled)</summary>
          <div class="dataset-doc">
            ${DOCUMENTATION_FIELDS.map(([k, label]) => html`
              <label>${label} <textarea rows="2" value=${draft.process.documentation[k] || ""}
                onInput=${(e) => setProcess({ documentation: { ...draft.process.documentation, [k]: e.target.value } })}></textarea></label>`)}
          </div>
        </details>
      </section>
      <section>
        <h3>Products <span class="muted">${several ? `co-products, allocated with these percentages (sum: ${shares} %)` : "the reference product"}</span>
          <${Popover} text=${edit ? "Applying replaces the process in place: its products keep their identity, so what uses them stays linked. A product another process uses cannot be removed. A co-product can be added to a process with one product." : "The reference product, or co-products with allocation percentages."} label="About products" /></h3>
        <table class="dataset-table">
          <tr><th>Name</th><th class="num">Amount</th><th>Unit</th>${several && html`<th class="num">Allocation %</th>`}<th>Comment</th><th></th></tr>
          ${draft.products.map((p, i) => html`
            <tr key=${p.code || `new${i}`}>
              <td><input value=${p.name} onInput=${(e) => setProduct(i, { name: e.target.value })} placeholder=${i ? "Co-product" : "Product"} /></td>
              <td class="num"><input class="num" value=${p.amount} onInput=${(e) => setProduct(i, { amount: e.target.value })} /></td>
              <td><input list="bw-units" value=${p.unit} onInput=${(e) => setProduct(i, { unit: e.target.value })} /></td>
              ${several && html`<td class="num"><input class="num" value=${p.allocation} onInput=${(e) => setProduct(i, { allocation: e.target.value })} /></td>`}
              <td><input value=${p.comment} onInput=${(e) => setProduct(i, { comment: e.target.value })} /></td>
              <td>${several && html`<button class="link" disabled=${used(p)} aria-label="Remove"
                title=${used(p) ? "Another dataset uses this product: it cannot be removed" : "Remove this co-product"}
                onClick=${() => set({ products: draft.products.filter((_, k) => k !== i) })}>×</button>`}</td>
            </tr>`)}
        </table>
        <datalist id="bw-units">${BW_UNITS.map((u) => html`<option value=${u} />`)}</datalist>
        <button class="link" onClick=${() => set({ products: [...draft.products,
          { name: "", amount: "1", unit: draft.products[0].unit, allocation: "0", comment: "" }] })}>+ Co-product</button>
      </section>
      ${DATASET_SECTIONS.map(([section, title, kind, placeholder]) => {
        const rows = draft.exchanges.map((e, i) => [e, i]).filter(([e]) => e.section === section);
        return html`
          <section key=${section}>
            <h3>${title} ${rows.length > 0 && html`<span class="muted">${rows.length}</span>`}</h3>
            ${rows.length > 0 && html`
              <table class="dataset-table">
                <tr><th>${kind === "process" ? "Process" : "Flow"}</th><th class="num">Amount</th><th>Unit</th>
                  <th class="num" title="Lognormal uncertainty: squared geometric standard deviation, as in SimaPro (empty: none)">SD²</th><th>Comment</th><th></th></tr>
                ${rows.map(([e, i]) => html`
                  <tr key=${e.id || `n${i}`}>
                    <td class=${`node ${replacing === i ? "picking" : ""}`} title=${`${e.node.name} | ${nodeLabel(e.node)} | ${e.node.database}`}>
                      ${replacing === i
                        ? html`<${NodePicker} folder=${folder} project=${current.project} kind=${kind}
                            placeholder=${`Replace ${e.node.name} by…`}
                            onPick=${(node) => { setExchange(i, { node }); setReplacing(null); }} />
                          <button class="link" onClick=${() => setReplacing(null)}>cancel</button>`
                        : html`${e.node.name} <span class="loc-chip">${nodeLabel(e.node)}</span>
                          <button class="link replace" aria-label="Replace" onClick=${() => setReplacing(i)}
                            title=${`Link this exchange to another ${kind === "process" ? "process" : "flow"}: its amount, comment and uncertainty stay`}>replace</button>`}</td>
                    <td class="num"><input class="num" value=${e.amount} onInput=${(ev) => setExchange(i, { amount: ev.target.value })} /></td>
                    <td class="muted">${unit(e.node.unit || "")}</td>
                    <td class="num"><input class="num short" value=${e.sd2 || ""} placeholder="—" onInput=${(ev) => setExchange(i, { sd2: ev.target.value })} /></td>
                    <td><input value=${e.comment || ""} onInput=${(ev) => setExchange(i, { comment: ev.target.value })} placeholder="Source, assumption…" /></td>
                    <td><button class="link" aria-label="Remove" onClick=${() => set({ exchanges: draft.exchanges.filter((_, k) => k !== i) })}>×</button></td>
                  </tr>`)}
              </table>`}
            <${NodePicker} folder=${folder} project=${current.project} kind=${kind} placeholder=${placeholder}
              onPick=${(node) => set({ exchanges: [...draft.exchanges, { section, node, amount: "", comment: "", sd2: "" }] })} />
          </section>`;
      })}
    <//>`;
}

// The right sidebar in edit mode: the focused process (edit, copy, delete), the staged changes, and
// "Apply", which makes them together (and builds the open database again if it is affected)
// A window with a panel on the right, as the buttons of VS Code and Obsidian: filled while the panel is shown
function SidebarIcon({ open, left }) {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3">
      <rect x="1.65" y="2.65" width="12.7" height="10.7" rx="1.6" /><path d=${left ? "M6 2.9v10.2" : "M10 2.9v10.2"} />
      ${open && html`<rect x=${left ? 2.3 : 10} y="3.3" width="3.7" height="9.4" fill="currentColor" stroke="none" />`}
    </svg>`;
}
// The icon of the keyboard shortcuts in the status bar
function PaletteIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 1.8a6.2 6.2 0 1 0 0 12.4c.9 0 1.4-.6 1.4-1.3 0-.9-.8-1.2-.8-2s.6-1.3 1.5-1.3h1.6a2.5 2.5 0 0 0 2.5-2.5C14.2 4.1 11.4 1.8 8 1.8Z" />
      <path d="M4.6 7.4h.01M6.4 4.6h.01M9.6 4.4h.01" stroke-width="2" />
    </svg>`;
}
function KeyboardIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
      <rect x="1.65" y="3.65" width="12.7" height="8.7" rx="1.6" /><path d="M4.5 6.5h.01M7 6.5h.01M9.5 6.5h.01M12 6.5h.01M4.5 9.5h7" />
    </svg>`;
}

// The source code of the app (status bar): a code glyph
function SourceIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5.2 4.4 1.8 8l3.4 3.6M10.8 4.4 14.2 8l-3.4 3.6M9.2 2.8 6.8 13.2" />
    </svg>`;
}
// The project caches and Brightway projects on disk (Projects dialog): a database cylinder
function StorageIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
      <ellipse cx="8" cy="3.6" rx="5.4" ry="1.9" /><path d="M2.6 3.6v8.8c0 1 2.4 1.9 5.4 1.9s5.4-.9 5.4-1.9V3.6M2.6 8c0 1 2.4 1.9 5.4 1.9s5.4-.9 5.4-1.9" />
    </svg>`;
}

// What the status bar says of the focused window, the object of the focused window, from its title:
// a process (``index``), a flow (``flow``) or a model (``model``, the index of its method). Processes and flows are
// named as the tab is, by the *Name display* (``tabTitleNames``), the grey part in brackets
function focusLabel(info, title) {
  if (!title) return null;
  if (title.model !== undefined) {
    const method = info.methods[title.model];
    return method ? `Model · ${methodTitle(method)}` : null;
  }
  const { main, qual } = tabTitleNames(title);
  return `${title.flow !== undefined ? "Flow" : "Process"} · ${main}${qual ? ` (${qual})` : ""}`;
}

// The focused window in the status bar: plain text, what the tab in focus shows (its window opens from its row of the
// Tabs panel). A field of the bar: its kind as the field's label (Process, Flow, Model), then its name
function FocusField({ info, title }) {
  const label = focusLabel(info, title);
  if (!label) return null;
  const [kind, ...name] = label.split(" · ");
  return html`<span class="status-field focus-field" title=${label}><span class="status-label">${kind}</span><span class="status-text">${name.join(" · ")}</span></span>`;
}

function EditSidebar({ origin, dataset, stagedChanges, affected, locked, outdated, onForm, stage, unstage, unstageAll, onApplied, onRebuild, onCollapse }) {
  const [job, setJob] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!job || job.status !== "running") return;
    const timer = setTimeout(() => serverRequest(`/api/jobs/${job.id}`).then((j) => {
      setJob(j);
      if ((j.status === "done" || j.ready) && j.key) { savePreference("mode", "view"); openDatabase(j.key); }  // back to the results
      else if (j.status !== "running") onApplied();  // made, not rebuilt: what is out of date now shows
    }).catch((e) => setJob({ ...job, status: "failed", error: e.message })), 700);
    return () => clearTimeout(timer);
  }, [job]);
  const id = (d) => `${d.database}/${d.code}`;
  const deleted = new Set(stagedChanges.filter((c) => c.kind === "delete").map(id));
  const staged = dataset && stagedChanges.find((c) => c.kind !== "create" && id(c) === id(dataset));
  const users = (dataset?.used_by || []).filter((u) => !deleted.has(id(u)));
  const isLocked = !!dataset && (dataset.locked || locked.includes(dataset.database));
  const attempt = (promise) => { setError(null); promise.catch((e) => setError(e.message)); };
  const apply = (rebuild) => {
    setError(null);
    setShowLog(false);
    serverRequest("/api/brightway/apply", { folder: origin.folder, project: origin.project, database: origin.database, rebuild })
      .then(setJob).catch((e) => setJob({ status: "failed", error: e.message, log: [] }));
  };
  const KIND = { create: "New", edit: "Edit", delete: "Delete" };
  const running = job?.status === "running";
  const hit = affected.includes(origin.database);

  return html`
    <div class="edit-sidebar">
      <h3 class="edit-title">Edit mode <span class="muted">· project ${origin.project}</span>
        <${Popover} text="Changes are staged here, then made together by Apply. Press e on a process to edit it. Impacts are those of the last build, greyed once stale." label="About edit mode" />
        <button class="collapse-side" onClick=${onCollapse} title="Hide the right sidebar (Ctrl/⌘ + →)" aria-label="Hide the right sidebar"><${SidebarIcon} open /></button></h3>
      ${error && html`<div class="error">${error}</div>`}
      ${outdated && html`
        <div class="edit-warning">
          <b>Rebuild required.</b> ${outdated}: the results shown may be wrong.
          <button class="primary" onClick=${onRebuild}>Rebuild and reopen</button>
        </div>`}
      <section>
        <h4>Focused process</h4>
        ${!dataset
          ? html`<p class="muted small">Select a process in the view to edit, copy or delete it.</p>`
          : html`
            <div class="edit-process">
              <div><b>${dataset.process.name}</b> <span class="loc-chip">${dataset.process.location}</span></div>
              <div class="muted small">${dataset.database}${isLocked ? " · 🔒 locked: unlock it in Projects to change it" : ""}
</div>
              ${staged && html`<div class="small">${KIND[staged.kind]} staged</div>`}
              <div class="edit-actions">
                <button disabled=${isLocked || staged?.kind === "delete"}
                  onClick=${() => onForm({ edit: { database: dataset.database, code: dataset.code }, initial: staged?.kind === "edit" ? staged : undefined })}>Edit</button>
                <button onClick=${() => onForm({ copyFrom: { database: dataset.database, code: dataset.code } })}
                  title="A new process that starts as a copy of this one">Copy as new</button>
                ${staged?.kind === "delete"
                  ? html`<button onClick=${() => attempt(unstage(staged.id))}>Undo delete</button>`
                  : html`<button disabled=${isLocked || users.length > 0}
                      title=${isLocked ? "Its database is locked" : users.length ? "Other datasets use it" : "Stage the deletion of this process and its products"}
                      onClick=${() => attempt(stage({ kind: "delete", title: `Delete ${dataset.process.name}`, database: dataset.database, code: dataset.code }))}>Delete</button>`}
              </div>
            </div>`}
        <button onClick=${() => onForm({})}>+ New process</button>
      </section>
      <section>
        <h4>Staged changes <span class="muted">${stagedChanges.length}</span></h4>
        ${stagedChanges.length === 0 && html`<p class="muted small">Nothing staged.</p>`}
        <ul class="staged-list">
          ${stagedChanges.map((c) => html`
            <li key=${c.id}>
              <div class="staged-title"><span class=${`staged-kind ${c.kind}`}>${KIND[c.kind]}</span> ${c.title.replace(/^(New|Edit|Delete) /, "")}${" "}
                <span class="muted small">${c.database}</span></div>
              <div class="edit-actions">
                ${c.kind !== "delete" && html`<button class="link" onClick=${() => onForm({ ...(c.kind === "edit" ? { edit: { database: c.database, code: c.code } } : {}), initial: c })}>Open</button>`}
                <button class="link" onClick=${() => attempt(unstage(c.id))}>Remove</button>
              </div>
            </li>`)}
        </ul>
        ${affected.length > 0 && html`<p class="muted small">Models to build again once these are applied: ${affected.join(", ")}.${hit ? "" : ` ${origin.database} is not one of them.`}</p>`}
      </section>
      <div class="edit-apply">
        ${job && html`
          <div class=${`load-job ${job.status}`}>
            <div class="load-job-head">
              ${running && html`<span class="spinner" aria-hidden="true"></span>`}
              <span>${job.status === "failed" ? html`<b>It failed.</b> ${job.error}` : job.message}</span>
              ${job.log?.length > 0 && html`<button class="link" onClick=${() => setShowLog(!showLog)}>${showLog ? "Hide details" : "Details"}</button>`}
            </div>
            ${showLog && html`<pre class="load-log">${job.log.slice(-40).join("\n")}</pre>`}
          </div>`}
        <div class="form-actions">
          <button disabled=${!stagedChanges.length || running} onClick=${() => { if (confirm(`Discard the ${stagedChanges.length} staged change${stagedChanges.length > 1 ? "s" : ""}?`)) attempt(unstageAll()); }}>Discard all</button>
          <span class="spacer"></span>
          <button disabled=${!stagedChanges.length || running} onClick=${() => apply(false)}
            title="Make the staged changes in the project. The models of the databases they affect are then out of date: build them again when you want to see the new results">Apply</button>
          <button class="primary" disabled=${!stagedChanges.length || running} onClick=${() => apply(true)}
            title=${`Make the staged changes in the project in one go, then build ${origin.database} again if they affect it (about a minute for ecoinvent) and show it`}>
            Apply ${stagedChanges.length || ""} and rebuild</button>
        </div>
      </div>
    </div>`;
}

// ---------------------------------------------------------------- tree
// Right-click on the headers of the tree or of a list (``ListView``): choose its columns (the name is always there)
// ``options``: the columns to choose from ({ id, label, hint, exchange? }: the tree's by default; a list gives its own);
// ``onReset``: an item that shows the columns of the start again
function ColumnMenu({ at, columns, onChange, onClose, onReset, options = COLUMNS }) {
  const toggle = (id) => onChange(options.map((c) => c.id).filter((x) => (x === id) !== columns.includes(x)));
  const items = [...options.flatMap((c, i) => [
    ...(c.exchange && !options[i - 1]?.exchange ? [{ separator: true }, { heading: "Exchange data" }] : []),
    { key: c.id, label: c.label, title: c.hint, checked: columns.includes(c.id), keep: true, run: () => toggle(c.id) },
  ]), ...(onReset ? [{ separator: true }, { key: "reset", label: "Default columns", title: "The columns this list shows at first", run: onReset }] : [])];
  return html`<${ContextMenu} at=${at} items=${items} label="Columns" onClose=${onClose} />`;
}

const GROUP_LOCKED = "Grouped by a rule (Rules panel): the group stays while the rule is active. Disable or remove the rule to ungroup.";

function Tree({ rows, rootImpact, shareBasis, selection, onToggle, onSelect, onUngroup, onRegroup, ungroupable, groupLocked, onMergeGroup, onUnpin, onPin, onMoveToOthers, onInfo, onUse, onUnmerge, onRevert, view, focus, renaming, onStartRename, onRename, onColumns }) {
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const [columnMenu, setColumnMenu] = useState(null);  // where the columns menu is open: { x, y }
  const shown = new Set(view.columns);
  const extra = COLUMNS.filter((c) => c.exchange && shown.has(c.id));
  const sections = new Map();  // row id -> the section of the last row seen below it
  const previous = { depth: 0 };  // the depth of the row before
  const span = 1 + COLUMNS.filter((c) => shown.has(c.id)).length;
  const colors = useMemo(() => groupColors(rows, view), [rows, view.groupColors, view.colorBy, paletteStamp]);
  const ctx = useContext(EditorContext);
  const editing = ctx.editing;
  const box = useRef(null);
  const scrolledTo = useRef(null);
  // Scroll once to a row found from elsewhere ("Go to in tree"), when it has been rendered
  useEffect(() => {
    const el = focus && focus !== scrolledTo.current && box.current?.querySelector(`[data-id="${CSS.escape(focus)}"]`);
    if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); scrolledTo.current = focus; }
  }, [focus, rows]);
  if (!rows.length) return html`<${EmptyState}>Choose a process to start.<//>`;
  return html`
    <div class="tree" ref=${box}>
      <table style=${{ minWidth: `${Math.max(460, 300 + COLUMNS.filter((c) => shown.has(c.id)).reduce((sum, c) => sum + c.width, 0))}px` }}>
        <colgroup><col />${COLUMNS.filter((c) => shown.has(c.id)).map((c) => html`<col key=${c.id} style=${{ width: `${c.width}px` }} />`)}</colgroup>
        <thead title="Right-click to choose the columns" onContextMenu=${(e) => { e.preventDefault(); setColumnMenu({ x: e.clientX, y: e.clientY }); }}><tr><th>Product</th>
          ${shown.has("amount") && html`<th class="num">Amount</th>`}${shown.has("impact") && html`<th class="num">Impact</th>`}
          ${shown.has("share") && html`<th title="Switched with the cut-off basis (total | parent)">Share of ${shareBasis === "parent" ? "parent" : "total"}</th>`}
          ${extra.map((c) => html`<th key=${c.id} title=${c.hint}>${c.label}</th>`)}</tr></thead>
        <tbody>
          ${rows.map((r) => {
            // Organise by: a heading where the section of the rows below a row changes
            // (again when the rows come back from the rows below a sibling)
            const section = r.depth > 0 ? sectionOf(r, view) : null;
            const returned = previous.depth > r.depth;
            previous.depth = r.depth;
            const heading = section && (sections.get(r.parent) !== section.key || returned) && (sections.set(r.parent, section.key), section.label);
            const share = shareOf(r, byId, rootImpact, shareBasis);
            const amount = rowAmount(r);
            const [product, name, location] = r.kind === "process" ? r.label.split(" | ") : [r.label];
            return html`
              <${Fragment} key=${r.id}>
              ${heading && html`<tr class="section"><td colspan=${span} style=${{ "--depth": r.depth }}><span style=${{ paddingLeft: `${r.depth * 16 + 18}px` }}>${heading}</span></td></tr>`}
              <tr data-id=${r.id} ...${dragProcess(r.kind === "process" || r.kind === "direct" ? r.meta?.index : null)} class="${r.kind} ${selection.has(r.id) ? "selected" : ""} ${focus === r.id ? "focus" : ""} ${colors.has(r.id) ? "in-group" : ""}"
                  style=${colors.has(r.id) ? { "--group-color": colors.get(r.id) } : null}
                  onClick=${(e) => onSelect(r, e.ctrlKey || e.metaKey || e.shiftKey)}
                  ...${dblUse(onUse && ((inTab) => onUse(r, inTab)))}
                  onContextMenu=${(e) => onInfo(r, e)}>
                <td style=${{ "--depth": r.depth }}>
                  ${colors.has(r.id) && colorModeOf(view) === "type" && flowTypeOf(r) && html`<span class="type-bar" title=${`${FLOW_TYPES[flowTypeOf(r)].label}: ${FLOW_TYPES[flowTypeOf(r)].hint}`}></span>`}
                  <div class="name" style=${{ paddingLeft: `${r.depth * 16}px` }}>
                    ${r.expandable
                      ? html`<button class="toggle" aria-label=${r.expanded ? "Collapse" : "Expand"}
                               onClick=${(e) => { e.stopPropagation(); onToggle(r); }}>${r.expanded ? "▾" : "▸"}</button>`
                      : html`<span class="toggle"></span>`}
                    ${(r.meta?.multifunctional || r.metas?.some((m) => m.multifunctional)) && html`
                      <span class="mf-badge" title="Co-product: allocated from a multi-output process (its inputs and emissions are a share of the dataset's)">M</span>`}
                    ${renaming === r.id
                      ? html`<${RenameInput} value=${rowNames(r, byId, view).main} renamed=${!!r.custom} onDone=${(name) => onRename(r, name)} />`
                      : html`<span class="label" title=${`${r.custom ? `${r.custom} — renamed from ${r.label}` : r.label}${r.kind === "process" || r.kind === "flow" ? `\n${rowHint(true, !!onUse)}` : ""}`}>
                          ${(() => {
                            const n = rowNames(r, byId, view);
                            return html`${n.main}${n.qual && html` <span class="loc">${n.qual}</span>`}`;
                          })()}
                        </span>`}
                    <span class=${`row-actions ${renaming === r.id ? "renaming" : ""}`}>
                      ${hasDetails(r) && html`
                        <button class="info-btn" title="Comment and uncertainty of the exchange; the process: right-click" aria-label="Details"
                          onClick=${(e) => { e.stopPropagation(); onInfo(r, e, true); }}>i</button>`}
                      ${labelKey(r) && !editing && html`
                        <button class="rename-btn" title="Rename in this view — the database is not changed" aria-label="Rename"
                          onClick=${(e) => { e.stopPropagation(); onStartRename(r); }}>✎</button>`}
                      ${r.kind === "group" && ungroupable(r) && html`
                        <button class="chip" onClick=${(e) => { e.stopPropagation(); onUngroup(r); }}>ungroup</button>`}
                      ${groupLocked(r) && html`
                        <button class="chip locked" aria-disabled="true" title=${GROUP_LOCKED} onClick=${(e) => e.stopPropagation()}>ungroup</button>`}
                      ${r.regroup && html`
                        <button class="chip" title="Put back in the group by product it was ungrouped from"
                          onClick=${(e) => { e.stopPropagation(); onRegroup(r.regroup); }}>regroup</button>`}
                      ${r.kind === "group" && r.products && !editing && html`
                        <button class="chip merge" title="Merge into one process whose inventory is the union of the members'"
                          onClick=${(e) => { e.stopPropagation(); onMergeGroup(r); }}>merge</button>`}
                      ${r.kind === "merged" && !editing && html`<button class="chip merge" title="Split back into the original processes"
                          onClick=${(e) => { e.stopPropagation(); onUnmerge(r); }}>merged ×</button>`}
                      ${r.pinned && html`
                        <button class="chip pin" title="Restored from others, shown despite the cut-off — click to move it back to others"
                          onClick=${(e) => { e.stopPropagation(); onUnpin(r); }}>restored ×</button>`}
                      ${r.replaced && html`
                        <button class="chip merge" title="Supplied by another process — back to the original"
                          onClick=${(e) => { e.stopPropagation(); onRevert(r); }}>replaced ×</button>`}
                      ${movable(r) && (inOthers(r)
                        ? html`<button class="chip pin" title="Restore: move it back from others to the main section, shown in the tree and the chart despite the cut-off"
                            onClick=${(e) => { e.stopPropagation(); onPin([r.id]); }}>restore</button>`
                        : html`<button class="to-others" title="Move to others (out of the tree and the chart)" aria-label="Move to others"
                            onClick=${(e) => { e.stopPropagation(); onMoveToOthers([r.id]); }}>×</button>`)}
                    </span>
                  </div>
                </td>
                ${shown.has("amount") && html`<td class="num" title=${amount}>${amount}</td>`}
                ${shown.has("impact") && html`<td class="num impact">${fmt(r.impacts[0])}</td>`}
                ${shown.has("share") && html`<td class="impact">
                  <div class="share">
                    <div class="track"><div class="fill ${share < 0 ? "neg" : ""}"
                      style=${{ width: `${Math.min(100, Math.abs(share) * 100)}%` }}></div></div>
                    <span>${pct(share)}</span>
                  </div>
                </td>`}
                ${extra.map((c) => html`<td key=${c.id} class="comment" title=${columnText(c, r)}>${columnText(c, r)}</td>`)}
              </tr>
              <//>`;
          })}
        </tbody>
      </table>
      ${columnMenu && html`<${ColumnMenu} at=${columnMenu} columns=${view.columns} onChange=${onColumns} onClose=${() => setColumnMenu(null)} />`}
    </div>`;
}

// ---------------------------------------------------------------- tree graph (nodes and edges)
const BOX = { w: 210, h: 58 };
const GAP = {
  horizontal: { depth: 70, slot: 14 }, // root on the left, inputs to the right
  vertical: { depth: 56, slot: 16 }, // root on top, inputs below
};

// Compact tidy tree: a parent is centred on its children, and a subtree is pushed along the
// slot axis only as far as needed not to meet a node of the subtrees before it *at the same
// depth* — so nodes at different depths share a slot (a row, in the horizontal display) and
// a depth holds one node per slot. Sets x, y and depth on each node reachable from ``root``
// through ``childrenOf``.
function tidyLayout(root, childrenOf, orientation) {
  const gap = GAP[orientation];
  const depthStep = (orientation === "horizontal" ? BOX.w : BOX.h) + gap.depth;
  const slotStep = (orientation === "horizontal" ? BOX.h : BOX.w) + gap.slot;
  // Slot of each node relative to its parent; returns the subtree's contour: the lowest and
  // highest slot at each depth below the node, relative to the node (index 0 is the node)
  function pack(node) {
    const kids = childrenOf(node);
    if (!kids.length) return { lo: [0], hi: [0] };
    const lo = [], hi = [], shifts = [];
    kids.forEach((kid, i) => {
      const c = pack(kid);
      let shift = 0;
      if (i) for (let d = 0; d < Math.min(c.lo.length, hi.length); d++) shift = Math.max(shift, hi[d] + 1 - c.lo[d]);
      shifts.push(shift);
      c.lo.forEach((v, d) => { if (d >= lo.length) lo.push(v + shift); });
      c.hi.forEach((v, d) => { if (d >= hi.length || v + shift > hi[d]) hi[d] = v + shift; });
    });
    const mid = shifts[shifts.length - 1] / 2;
    kids.forEach((kid, i) => { kid.rel = shifts[i] - mid; });
    return { lo: [0, ...lo.map((v) => v - mid)], hi: [0, ...hi.map((v) => v - mid)] };
  }
  pack(root);
  const placed = [];
  (function assign(node, depth, slot) {
    node.depth = depth;
    node.slot = slot;
    placed.push(node);
    for (const kid of childrenOf(node)) assign(kid, depth + 1, slot + kid.rel);
  })(root, 0, 0);
  const first = Math.min(...placed.map((n) => n.slot));
  for (const n of placed) {
    const slot = n.slot - first;
    [n.x, n.y] = orientation === "horizontal" ? [n.depth * depthStep, slot * slotStep] : [slot * slotStep, n.depth * depthStep];
  }
}

function graphSize(nodes) {
  return { width: Math.max(...nodes.map((n) => n.x)) + BOX.w, height: Math.max(...nodes.map((n) => n.y)) + BOX.h };
}

// One node per row, one edge per parent → child
function layoutTree(rows, orientation, share, ofTotal) {
  const nodes = rows.map((row) => ({ key: row.id, row, rows: [row], share: share(row) }));
  const byId = new Map(nodes.map((n) => [n.key, n]));
  const children = new Map();
  for (const n of nodes) {
    const parent = byId.get(n.row.parent);
    if (!parent) continue;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(n);
  }
  tidyLayout(nodes[0], (n) => children.get(n) || [], orientation);
  const edges = nodes.filter((n) => byId.has(n.row.parent))
    .map((n) => ({ key: n.key, from: byId.get(n.row.parent), to: n, rows: [n.row], share: ofTotal(n.row) }));
  return { nodes, edges, ...graphSize(nodes) };
}

// Key of the graph node a row belongs to: a process is one node wherever it is used;
// rows under it (direct emissions, flows, groups, others) are keyed by that node
function nodeKey(r, keys) {
  const parent = keys.get(r.parent) ?? "";
  if (r.kind === "process" && r.meta) return `p:${r.meta.index}`;
  if (r.kind === "flow" && r.flow) return `f:${parent}:${r.flow.index}`;
  if (r.kind === "merged") return `m:${parent}:${(r.products || []).join(",")}`;
  if (r.kind === "direct" || r.kind === "others") return `${r.kind}:${parent}`;
  return `${r.kind}:${parent}:${r.label}`;
}

// Impacts of some rows, without counting twice a row inside another one's supply
// chain (a loop: the outer row's cumulative impact already includes it)
function outerImpacts(rows, rowById) {
  const ids = new Set(rows.map((r) => r.id));
  const outer = rows.filter((r) => {
    for (let p = rowById.get(r.parent); p; p = rowById.get(p.parent)) if (ids.has(p.id)) return false;
    return true;
  });
  return outer[0].impacts.map((_, i) => outer.reduce((sum, r) => sum + r.impacts[i], 0));
}

// Supply chain graph: a process used in several places is one node with several edges
// into it, and a loop is an edge back to a node already shown (a cycle). Laid out as
// the tidy tree of a breadth-first spanning tree (each node at its shortest depth); the
// other edges are drawn on top. A node's amount sums its places, its impact counts
// loops once; its share follows the basis when it has one parent, else of the total.
function layoutGraph(rows, orientation, rootImpact, shareBasis) {
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const keys = new Map();
  const nodes = new Map();
  for (const r of rows) {
    const key = nodeKey(r, keys);
    keys.set(r.id, key);
    if (!nodes.has(key)) nodes.set(key, { key, rows: [], children: [], parents: new Set() });
    nodes.get(key).rows.push(r);
  }
  const links = new Map();
  for (const r of rows) {
    if (r.parent == null || !rowById.has(r.parent)) continue;
    const from = nodes.get(keys.get(r.parent)), to = nodes.get(keys.get(r.id));
    const key = `${from.key}→${to.key}`;
    if (!links.has(key)) {
      links.set(key, { key, from, to, rows: [] });
      from.children.push(to);
      to.parents.add(from);
    }
    links.get(key).rows.push(r);
  }
  for (const n of nodes.values()) {
    const impacts = outerImpacts(n.rows, rowById);
    const amount = n.rows.reduce((sum, r) => sum + r.amount, 0);
    n.row = { ...n.rows[0], impacts, amount, expanded: n.rows.some((r) => r.expanded) };
  }
  const total = (impact) => (rootImpact ? impact / rootImpact : 0);
  const root = nodes.get(keys.get(rows[0].id));
  for (const n of nodes.values()) {
    const [parent] = n.parents;
    const reference = shareBasis === "parent" && n !== root && n.parents.size === 1 ? parent.row.impacts[0] : rootImpact;
    n.share = reference ? n.row.impacts[0] / reference : 0;
  }
  // Breadth-first spanning tree from the root
  const tree = new Map([[root, []]]);
  for (const queue = [root]; queue.length;) {
    const n = queue.shift();
    for (const c of n.children) {
      if (tree.has(c)) continue;
      tree.set(c, []);
      tree.get(n).push(c);
      queue.push(c);
    }
  }
  tidyLayout(root, (n) => tree.get(n), orientation);
  const edges = [...links.values()].map((e) => ({
    ...e, share: total(outerImpacts(e.rows, rowById)[0]), back: e.to.depth <= e.from.depth,
  }));
  const shown = [...nodes.values()];
  return { nodes: shown, edges, ...graphSize(shown) };
}

// An edge to a node at the same depth or nearer the root (a loop) leaves the source
// box on its far side and comes round to the target's near side
function edgePath(from, to, orientation, back = false) {
  if (back) {
    if (orientation === "horizontal") {
      const x1 = from.x + BOX.w, y1 = from.y + BOX.h / 2, x2 = to.x, y2 = to.y + BOX.h / 2, d = BOX.h * 1.4;
      return `M${x1},${y1} C${x1 + 90},${y1 + d} ${x2 - 90},${y2 + d} ${x2},${y2}`;
    }
    const x1 = from.x + BOX.w / 2, y1 = from.y + BOX.h, x2 = to.x + BOX.w / 2, y2 = to.y, d = BOX.w * 0.7;
    return `M${x1},${y1} C${x1 + d},${y1 + 80} ${x2 + d},${y2 - 80} ${x2},${y2}`;
  }
  if (orientation === "horizontal") {
    const x1 = from.x + BOX.w, y1 = from.y + BOX.h / 2, x2 = to.x, y2 = to.y + BOX.h / 2, xm = (x1 + x2) / 2;
    return `M${x1},${y1} C${xm},${y1} ${xm},${y2} ${x2},${y2}`;
  }
  const x1 = from.x + BOX.w / 2, y1 = from.y + BOX.h, x2 = to.x + BOX.w / 2, y2 = to.y, ym = (y1 + y2) / 2;
  return `M${x1},${y1} C${x1},${ym} ${x2},${ym} ${x2},${y2}`;
}

const SANKEY = { height: 480, bar: 12, column: 300, gap: 6, label: 30 };

// Sankey: a column per depth, each row a bar whose height is its |impact| (``height`` px
// for the root), joined to its parent by a band of the same thickness. A subtree takes
// the height of its bar, of its children stacked, or of two label lines, whichever is
// largest; the bar is centred on it.
function layoutSankey(rows, rootImpact, share, ofTotal) {
  const scale = rootImpact ? SANKEY.height / Math.abs(rootImpact) : 0;
  const nodes = rows.map((row) => ({ key: row.id, row, rows: [row], share: share(row), w: SANKEY.bar,
    t: Math.max(1.5, Math.abs(row.impacts[0]) * scale) }));
  const byId = new Map(nodes.map((n) => [n.key, n]));
  const children = new Map(nodes.map((n) => [n, []]));
  for (const n of nodes) byId.has(n.row.parent) && children.get(byId.get(n.row.parent)).push(n);
  const stacked = (kids, size) => kids.reduce((sum, k) => sum + size(k), 0) + SANKEY.gap * Math.max(0, kids.length - 1);
  function measure(n) {
    const kids = children.get(n);
    kids.forEach(measure);
    n.h = Math.max(n.t, kids.reduce((sum, k) => sum + k.t, 0));
    n.span = Math.max(n.h, SANKEY.label, stacked(kids, (k) => k.span));
  }
  function place(n, top, depth) {
    [n.x, n.y, n.depth] = [depth * SANKEY.column, top + (n.span - n.h) / 2, depth];
    const kids = children.get(n);
    let y = top + (n.span - stacked(kids, (k) => k.span)) / 2;
    for (const k of kids) { place(k, y, depth + 1); y += k.span + SANKEY.gap; }
  }
  measure(nodes[0]);
  place(nodes[0], 0, 0);
  // Bands leave the parent's bar stacked in order, centred on it, and enter the child's bar centred
  const edges = [];
  for (const [from, kids] of children) {
    let y1 = from.y + (from.h - kids.reduce((sum, k) => sum + k.t, 0)) / 2;
    for (const to of kids) {
      edges.push({ key: to.key, from, to, rows: [to.row], share: ofTotal(to.row), y1, y2: to.y + (to.h - to.t) / 2, t: to.t });
      y1 += to.t;
    }
  }
  const width = Math.max(...nodes.map((n) => n.x)) + SANKEY.column;
  return { nodes, edges, width, height: nodes[0].span };
}

function bandPath({ from, to, y1, y2, t }) {
  const x1 = from.x + SANKEY.bar, x2 = to.x, xm = (x1 + x2) / 2;
  return `M${x1},${y1} C${xm},${y1} ${xm},${y2} ${x2},${y2} L${x2},${y2 + t} C${xm},${y2 + t} ${xm},${y1 + t} ${x1},${y1 + t} Z`;
}

// Tooltip of a box or a Sankey bar
function nodeTitle(r, s, places) {
  return `${r.label}\n${fmt(r.impacts[0])} (${pct(s)})${places.length > 1 ? `\nIn ${places.length} places in the tree: amounts summed, loops counted once` : ""}`
    + (r.kind === "process" || r.kind === "flow" ? `\n${rowHint(true, true)}` : "");
}

// The colour of a row (``colors``: see groupColors) is --mark, which the boxes, edges, bars and bands are drawn with; a
// group's colour also overrides --group, which its name is drawn with
const markStyle = (colors, r) => (colors.has(r.id)
  ? { "--mark": colors.get(r.id), ...(r.kind === "group" && { "--group": colors.get(r.id) }) } : null);
const coloredClass = (colors, r) => (colors.has(r.id) ? "colored" : "");

function sankeyMarks({ graph, byId, view, colors, selection, focus, onSelect, onToggle, onInfo, onUse }) {
  return html`
    ${graph.edges.map((e) => html`
      <path key=${`b-${e.key}`} class="band ${e.share < 0 ? "neg" : ""} ${e.to.row.kind} ${coloredClass(colors, e.to.row)}" d=${bandPath(e)} style=${markStyle(colors, e.to.row)}>
        <title>${rowNames(e.to.row, byId, view).main} → ${rowNames(e.from.row, byId, view).main}\n${fmt(e.to.row.impacts[0])} (${pct(e.share)} of the total)</title>
      </path>`)}
    ${graph.nodes.map(({ key, row: r, share: s, x, y, h }) => {
      const names = rowNames(r, byId, view);
      const detail = [names.qual && truncate(names.qual, 24), rowAmount(r), pct(s)].filter(Boolean).join(" · ");
      const cy = y + h / 2, lx = x + SANKEY.bar + 6;
      return html`
        <g key=${key} data-id=${r.id} class="snode ${r.kind} ${selection.has(r.id) ? "selected" : ""} ${focus === r.id ? "focus" : ""} ${r.impacts[0] < 0 ? "neg" : ""} ${coloredClass(colors, r)}"
           style=${markStyle(colors, r)}
           onClick=${(e) => onSelect(r, e.ctrlKey || e.metaKey || e.shiftKey)}
           ...${dblUse(onUse && ((inTab) => onUse(r, inTab)))}
           onContextMenu=${(e) => onInfo(r, e)}>
          <title>${nodeTitle(r, s, [r])}</title>
          <rect x=${x} y=${y} width=${SANKEY.bar} height=${h} />
          ${r.expandable && html`
            <text x=${lx} y=${cy - 2} class="caret" onClick=${(e) => { e.stopPropagation(); onToggle(r); }}>${r.expanded ? "▾" : "▸"}</text>`}
          <text x=${lx + 13} y=${cy - 2} class="name">${truncate(names.main, 34)}</text>
          <text x=${lx + 13} y=${cy + 11} class="detail">${detail}</text>
        </g>`;
    })}`;
}

function GraphDisplay({ rows, rootImpact, shareBasis, selection, onToggle, onSelect, onUngroup, onRegroup, ungroupable, groupLocked, onMergeGroup, onUnpin, onPin, onMoveToOthers, onInfo, onUse, onUnmerge, view, orientation: chosenOrientation, setOrientation, cycles: chosenCycles, setCycles, sankey, focus }) {
  const { editing } = useContext(EditorContext);
  // The Sankey is a tree drawn left to right
  const orientation = sankey ? "horizontal" : chosenOrientation;
  const cycles = chosenCycles && !sankey;
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const colors = useMemo(() => groupColors(rows, view), [rows, view.groupColors, view.colorBy, paletteStamp]);
  const container = useRef(null);
  const drag = useRef(null);
  const [transform, setTransform] = useState({ k: 1, x: 16, y: 16 });
  // Boxes show the share of the total or of the parent; edges always the share of the
  // total, so that the main supply paths stand out
  const graph = useMemo(() => {
    if (!rows.length) return { nodes: [], edges: [] };
    if (cycles) return layoutGraph(rows, orientation, rootImpact, shareBasis);
    const ofTotal = (r) => (rootImpact ? r.impacts[0] / rootImpact : 0);
    const share = (r) => shareOf(r, byId, rootImpact, shareBasis);
    return sankey ? layoutSankey(rows, rootImpact, share, ofTotal) : layoutTree(rows, orientation, share, ofTotal);
  }, [rows, orientation, cycles, sankey, rootImpact, shareBasis, byId]);
  const size = (n) => ({ w: n.w ?? BOX.w, h: n.h ?? BOX.h });
  const rootId = rows[0]?.id;

  // Whole tree in view; with ``readable``, never zoom out below 60 % and centre on the root instead
  function fit(readable = false) {
    const el = container.current;
    if (!el || !graph.nodes.length) return;
    const margin = 24;
    const whole = Math.min(1, (el.clientWidth - 2 * margin) / graph.width, (el.clientHeight - 2 * margin) / graph.height);
    const k = readable ? Math.max(whole, 0.6) : Math.max(whole, 0.1);
    const root = graph.nodes.find((n) => n.rows.some((r) => r.id === rootId));
    const { w, h } = size(root);
    setTransform(orientation === "horizontal"
      ? { k, x: margin, y: el.clientHeight / 2 - (root.y + h / 2) * k }
      : { k, x: el.clientWidth / 2 - (root.x + w / 2) * k, y: margin });
  }
  // Re-fit when the process, the orientation or the layout changes, not on every expand
  useEffect(() => fit(true), [rootId, orientation, cycles, sankey]);
  // Centre once on a node found from elsewhere ("Go to in tree"), when it has been laid out
  const centredOn = useRef(null);
  useEffect(() => {
    const node = focus && focus !== centredOn.current && graph.nodes.find((n) => n.rows.some((r) => r.id === focus));
    const el = container.current;
    if (!node || !el) return;
    centredOn.current = focus;
    const { w, h } = size(node);
    setTransform((t) => {
      const k = Math.max(t.k, 0.8);
      return { k, x: el.clientWidth / 2 - (node.x + w / 2) * k, y: el.clientHeight / 2 - (node.y + h / 2) * k };
    });
  }, [focus, graph]);

  function onWheel(e) {
    e.preventDefault();
    const rect = container.current.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    setTransform((t) => {
      const k = Math.min(2.5, Math.max(0.1, t.k * Math.exp(-e.deltaY * 0.0015)));
      return { k, x: mx - ((mx - t.x) * k) / t.k, y: my - ((my - t.y) * k) / t.k };
    });
  }
  function onPointerDown(e) {
    if (e.target.closest(".node, .snode, .graph-controls")) return;
    drag.current = { x: e.clientX, y: e.clientY, t: transform };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e) {
    const d = drag.current;
    if (d) setTransform({ ...d.t, x: d.t.x + e.clientX - d.x, y: d.t.y + e.clientY - d.y });
  }
  const onPointerUp = () => { drag.current = null; };

  if (!rows.length) return html`<${EmptyState}>Choose a process to start.<//>`;
  const edgeTitle = ({ from, to, rows: links, share: s, back }) =>
    `${rowNames(to.row, byId, view).main} → ${rowNames(from.row, byId, view).main}${back ? " (loop)" : ""}\n`
    + `${pct(s)} of the total${links.length > 1 ? ` · ${links.length} places in the tree` : ""}`;
  return html`
    <div class="graph" ref=${container} onWheel=${onWheel} onPointerDown=${onPointerDown}
         onPointerMove=${onPointerMove} onPointerUp=${onPointerUp}>
      <div class="graph-controls">
        ${!sankey && html`
          <button class=${cycles ? "primary" : ""} onClick=${() => setCycles(!cycles)}
            title="Show each process once: a process used in several places has several edges into it, and loops become cycles">Cycles</button>
          <button class=${orientation === "horizontal" ? "primary" : ""} onClick=${() => setOrientation("horizontal")}
            title="Root on the left">→</button>
          <button class=${orientation === "vertical" ? "primary" : ""} onClick=${() => setOrientation("vertical")}
            title="Root on top">↓</button>`}
        <button onClick=${() => fit(false)}>Fit</button>
        <button onClick=${() => setTransform((t) => ({ ...t, k: 1 }))}>100 %</button>
      </div>
      <svg width="100%" height="100%">
        <g transform=${`translate(${transform.x},${transform.y}) scale(${transform.k})`}>
          ${sankey ? sankeyMarks({ graph, byId, view, colors, selection, focus, onSelect, onToggle, onInfo, onUse }) : html`
          ${graph.edges.map((e) => html`
            <path key=${`e-${e.key}`} class="edge ${e.share < 0 ? "neg" : ""} ${e.back ? "back" : ""} ${coloredClass(colors, e.to.rows[0])}"
              style=${markStyle(colors, e.to.rows[0])}
              d=${edgePath(e.from, e.to, orientation, e.back)} stroke-width=${1 + 14 * Math.min(1, Math.abs(e.share))}>
              <title>${edgeTitle(e)}</title>
            </path>`)}
          ${graph.nodes.map(({ key, row: r, rows: places, share: s, x, y }) => {
            const location = r.kind === "process" ? r.label.split(" | ")[2] : null;
            const names = rowNames(r, byId, view);
            const title = names.main;
            const amountText = rowAmount(r);
            const qualifier = r.kind === "process" && view.naming === "full" ? location : names.qual;
            const subtitle = [places.length > 1 && `×${places.length}`, qualifier, r.kind === "merged" && "merged", r.kind === "group" && "group",
              r.kind === "direct" && "of the parent process", amountText].filter(Boolean).join(" · ");
            const toggleAt = orientation === "horizontal" ? [x + BOX.w, y + BOX.h / 2] : [x + BOX.w / 2, y + BOX.h];
            const barWidth = BOX.w - 20 - 52;
            // A node shown in several places expands at its first place, and collapses everywhere
            const toggle = () => onToggle(r.expanded ? places.filter((p) => p.expanded) : [places.find((p) => p.expandable)]);
            const first = places[0];
            return html`
              <g key=${key} data-id=${first.id} class="node ${r.kind} ${places.some((p) => selection.has(p.id)) ? "selected" : ""} ${places.some((p) => focus === p.id) ? "focus" : ""} ${coloredClass(colors, first)}"
                 style=${markStyle(colors, first)}
                 onClick=${(e) => onSelect(first, e.ctrlKey || e.metaKey || e.shiftKey)}
                 ...${dblUse(onUse && ((inTab) => onUse(first, inTab)))}
                 onContextMenu=${(e) => onInfo(first, e)}>
                <title>${nodeTitle(r, s, places)}</title>
                <rect x=${x} y=${y} width=${BOX.w} height=${BOX.h} rx="6" />
                ${colors.has(first.id) && html`<rect x=${x} y=${y} width="5" height=${BOX.h} rx="2" class="mark" />`}
                <text x=${x + 10} y=${y + 17} class="title">${truncate(title, 30)}</text>
                <text x=${x + 10} y=${y + 32} class="subtitle">${truncate(subtitle, 34)}</text>
                <rect x=${x + 10} y=${y + 41} width=${barWidth} height="7" rx="3.5" class="track" />
                <rect x=${x + 10} y=${y + 41} width=${barWidth * Math.min(1, Math.abs(s))} height="7" rx="3.5"
                      class="fill ${s < 0 ? "neg" : ""}" />
                <text x=${x + BOX.w - 10} y=${y + 48} class="share" text-anchor="end">${pct(s)}</text>
                ${r.kind === "group" && ungroupable(r) && html`
                  <text x=${x + BOX.w - 10} y=${y + 17} class="ungroup" text-anchor="end"
                        onClick=${(e) => { e.stopPropagation(); onUngroup(r); }}>ungroup</text>`}
                ${groupLocked(r) && html`
                  <text x=${x + BOX.w - 10} y=${y + 17} class="ungroup locked" text-anchor="end"><title>${GROUP_LOCKED}</title>ungroup</text>`}
                ${r.regroup && html`
                  <text x=${x + BOX.w - 10} y=${y + 17} class="ungroup" text-anchor="end"
                        onClick=${(e) => { e.stopPropagation(); onRegroup(r.regroup); }}>regroup</text>`}
                ${r.kind === "group" && r.products && !editing && html`
                  <text x=${x + BOX.w - (ungroupable(r) ? 62 : 10)} y=${y + 17} class="unmerge" text-anchor="end"
                        onClick=${(e) => { e.stopPropagation(); onMergeGroup(r); }}>merge</text>`}
                ${r.kind === "merged" && !editing && html`
                  <text x=${x + BOX.w - 10} y=${y + 17} class="unmerge" text-anchor="end"
                        onClick=${(e) => { e.stopPropagation(); onUnmerge(r); }}>unmerge</text>`}
                ${r.pinned && html`
                  <text x=${x + BOX.w - 10} y=${y + 17} class="unpin" text-anchor="end"
                        onClick=${(e) => { e.stopPropagation(); onUnpin(r); }}>restored ×</text>`}
                ${movable(r) && (inOthers(r)
                  ? html`
                    <g class="to-others pin" onClick=${(e) => { e.stopPropagation(); onPin([r.id]); }}>
                      <title>Restore: move it back from others to the main section, shown in the tree and the chart despite the cut-off</title>
                      <circle cx=${x + BOX.w} cy=${y} r="8" />
                      <text x=${x + BOX.w} y=${y + 4} text-anchor="middle">↑</text>
                    </g>`
                  : html`
                    <g class="to-others" onClick=${(e) => { e.stopPropagation(); onMoveToOthers([r.id]); }}>
                      <title>Move to others (out of the tree and the chart)</title>
                      <circle cx=${x + BOX.w} cy=${y} r="8" />
                      <text x=${x + BOX.w} y=${y + 4} text-anchor="middle">×</text>
                    </g>`)}
                ${r.expandable && html`
                  <g class="toggle" onClick=${(e) => { e.stopPropagation(); toggle(); }}>
                    <circle cx=${toggleAt[0]} cy=${toggleAt[1]} r="8" />
                    <text x=${toggleAt[0]} y=${toggleAt[1] + 4} text-anchor="middle">${r.expanded ? "−" : "+"}</text>
                  </g>`}
              </g>`;
          })}`}
        </g>
      </svg>
      <div class="graph-hint">Drag to pan · wheel to zoom · ${sankey ? "▸" : "±"} to expand · Ctrl/⌘-click to select · right-click: its window · double-click: use it (as Enter)${sankey ? " · band thickness ∝ impact" : ""}</div>
    </div>`;
}

// ---------------------------------------------------------------- members (others, merged, group rows)
// The **members** tool window of an others, group or merged row: opened like a process's window (right-click, (i),
// Space); a click on a member opens its own window in its place (← comes back). One window for the three kinds of rows,
// whose content differs: an others row lists what it holds (below the cut-off, or moved there by the user), with a
// tick that brings a member back into the tree and the chart (pins it); a merged or group row lists its members (its
// processes, or flows for a group of flows) with their own amounts and impacts, absolute and as a share of the row.
// ``onMember(member)``: a member's window. For an others row: ``rows`` (the tree's), ``cutoff``, ``cutoffBasis``,
// ``pinned`` / ``setPinned``, ``others`` / ``setOthers``, ``view``; for a merged or group row: ``methodInfo``,
// ``actions`` (Merge, Unmerge, Ungroup).
function MembersWindow({ target, win, row, rows = [], rootImpact, onMember, onClose, onBack, ...more }) {
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const { head, footer, help, list } = row.kind === "others" ? othersMembers(row, byId, rows, rootImpact, onMember, more)
    : rowMembers(row, rootImpact, onMember, more);
  return html`
    <${ToolWindow} target=${target} win=${win} label="Members" className="members-window" onClose=${onClose} onBack=${onBack}
      head=${head} footer=${footer}>
      <${Popover} text=${help} label="About the members" />
      ${list}
    <//>`;
}

// The members of an others row: the rows it holds, and the rows of the same parent restored from it (pinned)
function othersMembers(rest, byId, rows, rootImpact, onMember, { cutoff, cutoffBasis, pinned, setPinned, others, setOthers, view }) {
  const parent = byId.get(rest.parent);
  const shownPins = rows.filter((r) => r.parent === rest.parent && r.pinned);
  const items = [...shownPins, ...rest.members].sort((a, b) => Math.abs(b.impacts[0]) - Math.abs(a.impacts[0]));
  const nMoved = rest.members.filter((m) => m.moved).length;
  const nZero = rest.members.filter((m) => !m.moved && m.impacts[0] === 0).length;
  const nCut = rest.members.length - nMoved - nZero;
  const share = (r) => (rootImpact ? r.impacts[0] / rootImpact : 0);
  // Showing = not in others, and pinned in case it is below the cut-off
  function setShown(ids, on) {
    const nextPinned = new Set(pinned), nextOthers = new Set(others);
    ids.forEach((id) => {
      if (on) { nextOthers.delete(id); nextPinned.add(id); } else nextPinned.delete(id);
    });
    setPinned(nextPinned);
    setOthers(nextOthers);
  }
  const reasons = [nCut && `${nCut} ${cutoffReason(cutoff, cutoffBasis)}`,
    nZero && `${nZero} without impact for this method`, nMoved && `${nMoved} moved here by you`].filter(Boolean).join(", ");
  const things = rest.label.includes("flow") ? "flow" : "process";
  return {
    head: { name: html`Others${parent ? html` <span class="muted">under ${shortLabel(parent, byId)}</span>` : ""}`,
      subtitle: `${reasons} · ${fmt(rest.impacts[0])} (${pct(share(rest))})` },
    footer: html`
      <button onClick=${() => setShown(rest.members.map((m) => m.id), true)}>Show all</button>
      <button disabled=${!shownPins.length} onClick=${() => setShown(shownPins.map((m) => m.id), false)}>Hide restored</button>`,
    help: `Tick a ${things} to restore it in the tree and the chart; untick to put it back in others. Click one for its details.`,
    list: html`
      <div class="details-list others">
        <table>
          <tbody>
            ${items.map((r) => {
              const names = rowNames(r, byId, view);
              const amount = rowAmount(r);
              const shown = pinned.has(r.id) && !others.has(r.id);
              return html`
                <tr key=${r.id} class="member" onClick=${(e) => !e.target.closest("input") && onMember(r)}
                    onContextMenu=${(e) => { e.preventDefault(); onMember(r); }}>
                  <td><input type="checkbox" checked=${shown} aria-label="Restore: show in tree and chart" title="Restore: show in tree and chart"
                        onChange=${(e) => setShown([r.id], e.target.checked)} /></td>
                  <td class="name-cell" title=${r.label}>${names.main}${names.qual && html` <span class="loc">${names.qual}</span>`}</td>
                  <td class="reason">${r.moved ? "moved" : r.pinned ? "restored" : r.impacts[0] === 0 ? "no impact" : "cut-off"}</td>
                  <td class="num">${amount}</td>
                  <td class="num">${fmt(r.impacts[0])}</td>
                  <td class="num">${pct(share(r))}</td>
                </tr>`;
            })}
          </tbody>
        </table>
      </div>`,
  };
}

// The members of a merged or group row (processes, or flows for a group of flows): their amounts and impacts, and their
// shares of the row
function rowMembers(row, rootImpact, onMember, { methodInfo, actions }) {
  const parts = [...row.parts].sort((a, b) => Math.abs(b.impacts[0]) - Math.abs(a.impacts[0]));
  // Amounts only add up (and have a share) when every member delivers the same product
  const sameUnit = !!row.unit;
  const total = row.impacts[0];
  const amountOf = (p) => `${fmtAmount(Math.abs(p.amount))} ${unit(p.unit)}${p.waste ? " treated" : ""}`;
  const things = parts.some((p) => p.index === undefined) ? "flows" : "processes";
  const kind = row.kind === "merged" ? "Merged" : "Group";
  return {
    head: { name: html`${row.custom || row.label} <span class="loc-chip">${kind.toLowerCase()}</span>`,
      subtitle: `${parts.length} ${things} · ${fmt(total)} ${methodInfo.unit} (${pct(rootImpact ? total / rootImpact : 0)} of the total)` },
    footer: actions,
    help: `Each member's amount and impact, and its share of the ${kind.toLowerCase()} row.${sameUnit ? "" : ` The ${things} differ in kind: amounts do not add up.`} Click one for its details.`,
    list: html`
      <div class="details-list parts">
        <table>
          <thead><tr>
            <th>${things === "processes" ? "Process" : "Flow"}</th><th class="num">amount</th><th class="num pct">share</th>
            <th class="num">${methodInfo.unit}</th><th class="num pct">share</th>
          </tr></thead>
          <tbody>
            ${parts.map((p) => html`
              <tr key=${p.index ?? `f${p.flow}`} class="member" onClick=${() => onMember(p)}
                  onContextMenu=${(e) => { e.preventDefault(); onMember(p); }}
                  title=${p.flow !== undefined ? `${p.name} | ${p.location}` : `${p.reference_product} | ${p.name} | ${p.location}`}>
                <td class="name-cell">${p.name} <span class="loc">${p.location}</span></td>
                <td class="num">${amountOf(p)}</td>
                <td class="num pct">${sameUnit && row.amount ? pct(p.amount / row.amount) : "–"}</td>
                <td class="num">${fmt(p.impacts[0])}</td>
                <td class="num pct">${total ? pct(p.impacts[0] / total) : "–"}</td>
              </tr>`)}
          </tbody>
          <tfoot><tr>
            <td class="name-cell">${kind}</td>
            <td class="num">${sameUnit ? amountOf(row) : ""}</td><td class="num pct">${sameUnit ? "100%" : ""}</td>
            <td class="num">${fmt(total)}</td><td class="num pct">100%</td>
          </tr></tfoot>
        </table>
      </div>`,
  };
}

// ---------------------------------------------------------------- save / load menu
function ResetIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2.5 8a5.5 5.5 0 1 0 1.8-4.1" /><path d="M2.5 2.5v3h3" />
    </svg>`;
}
// A padlock, closed or ``open``
function LockIcon({ open }) {
  return html`
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="7" width="10" height="7" rx="1.5" /><path d=${open ? "M5.5 7V5a2.5 2.5 0 0 1 4.9-.7" : "M5.5 7V5a2.5 2.5 0 0 1 5 0v2"} />
    </svg>`;
}
function PlusIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
      <path d="M8 3v10M3 8h10" />
    </svg>`;
}
function RefreshIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M13.5 8a5.5 5.5 0 1 1-1.8-4.1" /><path d="M13.5 2.5v3h-3" />
    </svg>`;
}
function DownloadIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 2v8M4.8 7.2 8 10.4l3.2-3.2" /><path d="M2.5 11.5v2h11v-2" />
    </svg>`;
}
// The export menu of a chart or a list, one icon: the chart as a PNG (legend included) and the table as a CSV file.
// ``chart``: a ref to the chart drawn (``Chart``'s ``exportRef``), or a function that draws the image (its options to
// ``getDataURL``) and returns it, for a chart not on the page (the tree's); ``csv``: the function that saves the table
function ExportMenu({ chart, csv, name = "chart" }) {
  const image = (opts) => (typeof chart === "function" ? chart(opts) : chart?.current?.getDataURL(opts));
  const items = [
    ...(chart ? [{ key: "png", label: "Chart as PNG", title: "The chart as an image, with its legend", run: () => {
      const url = image({ type: "png", pixelRatio: 2, backgroundColor: cssVar("--panel") });
      if (!url) return;
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name}.png`;
      a.click();
    } }] : []),
    ...(csv ? [{ key: "csv", label: "Table as CSV", title: "The table as a file", run: csv }] : []),
  ];
  return html`<${MenuButton} label=${html`<${DownloadIcon} />`} className="icon-plain export-menu" title="Export" menuLabel="Export" items=${items} />`;
}
function DiskIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">
      <path d="M2.5 2.5h9l2 2v9h-11z" /><path d="M5 2.5v3.5h5V2.5" /><path d="M5 13.5v-4h6v4" />
    </svg>`;
}
function SaveMenu({ disabled, onSave, onLoad, onCopy, onDefaults, icon }) {
  const file = useRef(null);
  return html`
    <span class="split">
      <button disabled=${disabled} onClick=${onSave} aria-label="Save the view" title="Save the view: process, tree, settings, rules, methods">${icon ? html`<${DiskIcon} />` : "Save"}</button>
      <${MenuButton} className="split-arrow" label="▾" title="Load a view, copy it" menuLabel="View" items=${[
        { label: "Load view…", run: () => file.current.click() },
        { label: "Copy view as JSON", disabled, run: onCopy },
        ...(onDefaults ? [{ separator: true }, { label: "Default settings", run: onDefaults,
          title: "As at a first start: list, no cut-off, nothing grouped, direct emissions organised by compartment, full names, no colours, three columns; climate change as method, its family shown together, the default rules; the left sidebar closed, the sidebars' widths fitted to the window" }] : []),
      ]} />
      <input type="file" accept=".json,application/json" ref=${file} style="display:none" aria-label="View file"
             onChange=${(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) onLoad(f); }} />
    </span>`;
}

// ---------------------------------------------------------------- view bar (group by, organize, colours)
// The headers say what the buttons are for, so the buttons are one word
// The colours under Color by, at most this many (the Settings dialog lists them all)
const LEGEND_MAX = 14;
// ``legend``: the colours in use in the tree (colorLegend); ``onPick(key, colour)``: a colour picked; ``onColours``: the Settings dialog
function ViewBar({ view, setView, fields = [], legend = [], onPick = () => {}, onColours = () => {} }) {
  const set = (patch) => setView({ ...view, ...patch });
  const toggle = (key, label, title, on = !!view[key]) => html`
    <button class=${on ? "primary" : ""} onClick=${() => set({ [key]: !on })} aria-pressed=${on} title=${title}>${label}</button>`;
  // One grouping of the processes and one of the flows (the first would leave nothing to the next): choosing one replaces
  // the other, choosing it again switches it off
  const byProcesses = groupingOf(view).processes, byFlows = groupingOf(view).flows;
  const groupProcesses = (k) => set(processGrouping(byProcesses === k ? null : k));
  const groupFlows = (k) => set(flowGrouping(byFlows === k ? null : k));
  const organize = (key, k) => set({ [key]: view[key] === k ? "none" : k });
  const choice = (on, label, title, run) => html`
    <button class=${on ? "primary" : ""} onClick=${run} aria-pressed=${on} title=${title}>${label}</button>`;
  const item = (on, label, run, title) => ({ key: label, label: `${on ? "✓ " : "   "}${label}`, run, title });
  // The By… menus show what they apply
  const groupMore = [byProcesses && byProcesses !== "product" && fieldLabel(byProcesses, false), ["compartment", "subcompartment"].includes(byFlows) && FLOW_FIELD_LABELS[byFlows]].filter(Boolean);
  const organizeMore = [["location", "activity_type"].includes(view.organize) && ORGANIZE[view.organize].toLowerCase(),
    ["subcompartment", "type"].includes(view.organizeFlows) && `flows: ${ORGANIZE_FLOWS[view.organizeFlows].toLowerCase()}`].filter(Boolean);
  const moreLabel = (chosen) => (chosen.length ? `By ${chosen.join(", ")} ▾` : "By…");
  const colorMode = colorModeOf(view);
  const colorBy = (mode) => set(colorMode === mode ? { groupColors: false } : { colorBy: mode, groupColors: true });
  const colorMore = ["location", "activity_type", "compartment"].includes(colorMode) ? [COLOR_MODES[colorMode].toLowerCase()] : [];
  const shownLegend = legend.slice(0, LEGEND_MAX);
  return html`
    <div class="view-bar">
      <div class="view-group" role="group" aria-label="Organise by">
        <span class="view-group-label">Organise by</span>
        ${choice(view.organize === "type", ORGANIZE.type, ORGANIZE_HINTS.type, () => organize("organize", "type"))}
        ${choice(view.organizeFlows === "compartment", ORGANIZE_FLOWS.compartment, ORGANIZE_FLOWS_HINTS.compartment, () => organize("organizeFlows", "compartment"))}
        <${MenuButton} label=${moreLabel(organizeMore)} className=${organizeMore.length ? "primary" : ""}
          title="Headings in the list, without grouping: one choice for the processes and one for the direct emissions"
          items=${[
            ...["location", "activity_type"].map((k) => item(view.organize === k, ORGANIZE[k], () => organize("organize", k), ORGANIZE_HINTS[k])),
            ...["subcompartment", "type"].map((k) => item(view.organizeFlows === k, `${ORGANIZE_FLOWS[k]} (flows)`, () => organize("organizeFlows", k), ORGANIZE_FLOWS_HINTS[k])),
          ]} />
      </div>
      <div class="view-group" role="group" aria-label="Group by">
        <span class="view-group-label">Group by</span>
        ${toggle("groupByRules", "Rules", "By your rules (the Rules panel)", view.groupByRules !== false)}
        ${choice(byProcesses === "product", "Product", "Suppliers of one product", () => groupProcesses("product"))}
        ${choice(byFlows === "name", "Substance", "Flows of a substance", () => groupFlows("name"))}
        <${MenuButton} label=${moreLabel(groupMore)} className=${groupMore.length ? "primary" : ""}
          title="Group by another criterion: location, activity type, compartment… One for the processes and one for the flows: a second one would find nothing left to group"
          items=${[
            ...fields.map((f) => item(byProcesses === f, fieldLabel(f, false), () => groupProcesses(f))),
            ...["compartment", "subcompartment"].map((f) => item(byFlows === f, `${FLOW_FIELD_LABELS[f][0].toUpperCase()}${FLOW_FIELD_LABELS[f].slice(1)} (flows)`, () => groupFlows(f))),
          ]} />
      </div>
      <div class="view-group" role="group" aria-label="Color by">
        <span class="view-group-label">Color by</span>
        ${choice(colorMode === "group", COLOR_MODES.group, COLOR_HINTS.group, () => colorBy("group"))}
        ${choice(colorMode === "type", COLOR_MODES.type, COLOR_HINTS.type, () => colorBy("type"))}
        <${MenuButton} label=${moreLabel(colorMore)} className=${colorMore.length ? "primary" : ""}
          title="Colour by another criterion: location, activity type, compartment. One at a time"
          items=${["location", "activity_type", "compartment"].map((k) => item(colorMode === k, `${COLOR_MODES[k]}${k === "compartment" ? " (flows)" : ""}`, () => colorBy(k), COLOR_HINTS[k]))} />
      </div>
      ${colorMode !== "none" && html`
        <div class="color-legend" aria-label="Colours in use">
          ${shownLegend.map((c) => html`
            <label key=${c.key} title=${`${c.name}: click to change its colour`}>
              <input type="color" class="swatch" value=${colorHex(c.color)} onInput=${(e) => onPick(c.key, e.target.value)} aria-label=${`Colour of ${c.name}`} />${c.name}</label>`)}
          ${legend.length > LEGEND_MAX && html`<span class="muted">+${legend.length - LEGEND_MAX} more</span>`}
          ${legend.length === 0 && html`<span class="muted">${colorMode === "group" ? "No rule matches these rows." : "Nothing to colour in these rows."}</span>`}
          <button class="link" onClick=${onColours} title="The palette, and every colour picked">Colours…</button>
        </div>`}
      <div class="view-group" role="group" aria-label="Rows">
        <span class="view-group-label">Rows</span>
        ${toggle("hideOthers", "Hide others", "No others rows in the tree")}
        ${toggle("collapseSingletons", "Collapse singletons", "A process made of only one process (a market of one supplier…) shows as that process, down the chain")}
      </div>
    </div>`;
}

// ---------------------------------------------------------------- chart panel
// ---------------------------------------------------------------- exchange metadata (info window)
// Brightway's uncertainty type ids (stats_arrays)
const UNCERTAINTY_TYPES = ["undefined", "none", "lognormal", "normal", "uniform", "triangular", "Bernoulli",
  "discrete uniform", "Weibull", "gamma", "beta", "generalized extreme value", "Student's t"];
const PEDIGREE = [["reliability", "reliability"], ["completeness", "completeness"], ["temporal correlation", "time"],
  ["geographical correlation", "geography"], ["further technological correlation", "technology"]];

function uncertaintyText(e) {
  const type = e["uncertainty type"];
  if (type === undefined || type <= 1) return null;
  if (type === 2 && e.scale !== undefined) {
    const basic = e["scale without pedigree"];
    return `lognormal, σ = ${fmt(e.scale)} (GSD² = ${fmt(Math.exp(2 * e.scale))})${basic ? `; basic σ = ${fmt(basic)}` : ""}`;
  }
  if (type === 3 && e.scale !== undefined) return `normal, sd = ${fmt(e.scale)}`;
  const params = [["min", e.minimum], [type === 5 ? "mode" : "loc", type === 4 ? undefined : e.loc], ["max", e.maximum],
    ["scale", type === 5 ? undefined : e.scale], ["shape", e.shape]].filter(([, v]) => v !== undefined);
  return `${UNCERTAINTY_TYPES[type] ?? `type ${type}`}${params.length ? `: ${params.map(([k, v]) => `${k} ${fmt(v)}`).join(", ")}` : ""}`;
}

const hasExchangeMeta = (e) => e.comment || e.pedigree || e.formula || e["uncertainty type"] > 1;

function ExchangeMeta({ e }) {
  const uncertainty = uncertaintyText(e);
  return html`
    <div class="exchange-meta">
      ${e.comment && html`<p class="text">${e.comment.trim()}</p>`}
      <table class="kv">
        ${uncertainty && html`<tr><th>Uncertainty</th><td>${uncertainty}</td></tr>`}
        ${e.pedigree && html`<tr><th>Pedigree</th><td title="Data quality scores, 1 (best) to 5">
          ${PEDIGREE.map(([k, label]) => `${label} ${e.pedigree[k] ?? "–"}`).join(" · ")}</td></tr>`}
        ${e.formula && html`<tr><th>Formula</th><td class="mono">${e.formula}</td></tr>`}
        ${e["variable name"] && html`<tr><th>Variable</th><td class="mono">${e["variable name"]}</td></tr>`}
      </table>
    </div>`;
}

// A process in a list of a window (used by, alternatives: ``ListView``'s ``renderRow``): a row like those of the main
// list, which expands. ↑/↓ move between the rows (``windowKeys``), → expands it (or goes to its first child), ← collapses
// it (or goes to the row above it), Space, a right-click or its name opens its window, i or its (i) the exchange it
// stands for, Enter makes it the process.
// ``item``: { index, name, reference_product, location, … }; ``above``: the item it hangs from (the window's process
// for a top row); ``ancestors``: indexes above it (a process already there is a loop: shown, not expanded).
// ``panel``: { columns: the list's (the cells after the name: ``listCell(column, item, above, depth)``; those its list
// shows, ``ListColumnsContext``), label(item),
// chip?(item, depth), rowClass?(item, depth), load(item, above): Promise of { items, more } (its children, none: it does
// not expand), onOpen(item): right-click, Space, onExchange(item, above): the exchange it stands for (none: no (i)),
// onUse(item, inTab): double-click, Enter (it expands with its ▸ or →), empty }
function ProcessRow({ item, above, depth, ancestors, panel }) {
  const columns = useContext(ListColumnsContext) || panel.columns;  // the columns its list shows
  const [open, setOpen] = useState(false);
  const [kids, setKids] = useState(null);
  const loop = ancestors.includes(item.index);
  const expandable = !loop && !!panel.load;
  useEffect(() => {
    if (!open || kids || !expandable) return;
    panel.load(item, above).then(setKids).catch(() => setKids({ items: [], more: 0 }));
  }, [open]);
  const exchange = panel.onExchange && !(depth === 0 && !above);
  const keys = (e) => {
    const inTab = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter";  // Ctrl/⌘+Enter: in a new tab
    if ((e.ctrlKey || e.metaKey || e.altKey) && !inTab) return;
    const row = e.currentTarget;
    const used = () => { e.preventDefault(); e.stopPropagation(); };
    const rows = () => [...row.closest(".info-body").querySelectorAll("[data-nav]")];
    const go = (to) => { to?.focus({ preventScroll: true }); to?.scrollIntoView({ block: "nearest" }); };
    if (e.key === " ") { used(); panel.onOpen(item); }
    else if (e.key === "i") { used(); if (exchange) panel.onExchange(item, above); }
    else if (e.key === "Enter") { used(); panel.onUse(item, inTab); }
    else if (e.key === "ArrowRight" && expandable) {
      if (!open) { used(); setOpen(true); return; }
      const all = rows();
      const next = all[all.indexOf(row) + 1];
      if (next && Number(next.dataset.depth) > depth) { used(); go(next); }
    } else if (e.key === "ArrowLeft") {
      if (open) { used(); setOpen(false); }
      else if (depth > 0) {
        used();
        const all = rows();
        go(all.slice(0, all.indexOf(row)).reverse().find((r) => Number(r.dataset.depth) === depth - 1));
      }
    }
  };
  const span = columns.length;
  return html`<${Fragment}>
    <tr class=${`exchange ${panel.rowClass?.(item, depth) || ""}`} data-nav data-depth=${depth} tabindex="-1" ...${dragProcess(item.index)} onKeyDown=${keys}
        ...${dblUse(panel.onUse && ((inTab) => panel.onUse(item, inTab)))}
        onContextMenu=${(e) => { e.preventDefault(); e.stopPropagation(); panel.onOpen(item, e); }}>
      <${NameCell} depth=${depth} title=${`${item.reference_product ?? ""} | ${item.name} | ${item.location}`} content=${panel.label(item)}
        hint=${rowHint(true, !!panel.onUse)}
        chip=${html`<span class="loc-chip">${item.location}</span>${panel.chip?.(item, depth) || ""}`}
        toggle=${loop
          ? html`<span class="toggle muted" title="Already above this process: a loop">↺</span>`
          : expandable
            ? html`<button class="toggle" aria-label=${open ? "Collapse" : "Expand"} onClick=${(e) => { e.stopPropagation(); setOpen(!open); }}>${open ? "▾" : "▸"}</button>`
            : html`<span class="toggle"></span>`}
        onInfo=${exchange ? (e) => panel.onExchange(item, above, e) : null} />
      ${columns.slice(1).map((c) => listCell(c, item, above, depth))}
    </tr>
    ${open && !kids && html`<tr><td colspan=${span} class="muted">…</td></tr>`}
    ${open && kids && kids.items.length === 0 && html`<tr><td colspan=${span} class="muted">${panel.empty || "Nothing below it."}</td></tr>`}
    ${open && kids && kids.items.map((c, i) => html`
      <${ProcessRow} key=${`${c.index}-${i}`} item=${c} above=${item} depth=${depth + 1} ancestors=${[...ancestors, item.index]} panel=${panel} />`)}
    ${open && kids && kids.more > 0 && html`
      <tr class="more"><td colspan=${span} class="muted">+ ${kids.more} more</td></tr>`}
  <//>`;
}

// ---------------------------------------------------------------- activity info window (right click)
const DETAIL_SECTIONS = [
  ["comment", "Description"], ["product_information", "Product"],
  ["included_activities_start", "Starts with"], ["included_activities_end", "Ends with"],
];

// Esc or a click outside closes a window; Backspace (or ←) goes back to the previous one
// when a link inside it was followed. A pinned window ignores clicks outside, and answers to
// the keys only while the pointer or the focus is on it (several can be open).
function useWindowKeys(box, onClose, onBack, pinned = false) {
  const back = useRef(onBack), pin = useRef(pinned), close = useRef(onClose);
  back.current = onBack;
  pin.current = pinned;
  close.current = onClose;
  useEffect(() => {
    const mine = () => !pin.current || box.current?.matches(":hover, :focus-within");
    const onKey = (e) => {
      if (!mine()) return;
      if (e.key === "Escape") close.current();
      else if (e.key === "Backspace" && back.current && !e.target.closest?.("input, textarea, select, [contenteditable]")) {
        e.preventDefault();
        back.current();
      }
    };
    // A window not pinned closes on a press elsewhere on the page, not in another floating window
    const onDown = (e) => !pin.current && box.current && !box.current.contains(e.target) && !e.target.closest?.(".floating-window") && close.current();
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDown); };
  }, []);
}
const BackButton = ({ onBack }) => onBack && html`
  <button class="back" onClick=${onBack} title="Back" aria-label="Back">←</button>`;
// The pin of a window's header: filled while it is pinned, an outline when not
const PinIcon = ({ filled = true }) => html`<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"
  fill=${filled ? "currentColor" : "none"} stroke="currentColor" stroke-width=${filled ? 0 : 1.3} stroke-linejoin="round">
  <path d="M10 1.5L14.5 6l-1.3.6-2.6 2.6.3 3-1.1 1.1-2.9-2.9L3 14.5l-1-1 4.2-4.2-2.9-2.9 1.1-1.1 3 .3 2.6-2.6z" /></svg>`;
const PinButton = ({ pinned, onPin }) => html`
  <button class=${`pin ${pinned ? "active" : ""}`} onClick=${onPin} aria-pressed=${!!pinned} aria-label=${pinned ? "Unpin" : "Pin"}
    title=${pinned ? "Pinned: Esc or a click outside does not close it. Click to unpin" : "Pin: keep it open, to have several windows at once"}><${PinIcon} filled=${!!pinned} /></button>`;

// ---------------------------------------------------------------- windows
// One window for every kind (docs/glossary.md): an **object window** (process, flow, impact model, exchange) or a **tool
// window** (view options, members). A window is **floating** (``FloatingWindow``: over the page, dragged by its header,
// resized by its edges and corners, pinned to stay open beside others, closed) or **docked** (``DockedWindow``: in a
// pane, as a tab; object windows only). Both draw the same **window header** (``WindowHeader``) above their content and
// take the same props (``Window`` picks one by ``docked``), so a process, flow or impact model window is one component
// floating or docked. Dropped on a pane's tab bar, or on the edge of a pane, a floating window that can (``onDock``)
// opens as a tab there, or in a new pane on that side.
const WINDOW_MIN = { width: 300, height: 140 };
const DOCK_EDGE = 56;  // px from the edge of a pane where a dragged window docks
const RESIZE_EDGES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
let windowZ = 30;  // raised on each click, so that the window last used is on top

// The place a floating window (``windowBox``, its element) dropped at (x, y) would dock at: { pane, zone, left, top,
// width, height } (the last four: the part of the screen it would take, for the hint), or null
function dockAt(x, y, windowBox) {
  const under = document.elementsFromPoint(x, y).find((el) => !windowBox.contains(el));
  const tabs = under?.closest(".pane-tabs");
  const body = under?.closest(".pane-body");
  const r = (tabs || body)?.getBoundingClientRect();
  if (tabs) return { pane: tabs.dataset.pane, zone: "center", left: r.left, top: r.top, width: r.width, height: r.height };
  if (!body) return null;
  const zone = x - r.left < DOCK_EDGE ? "left" : r.right - x < DOCK_EDGE ? "right"
    : y - r.top < DOCK_EDGE ? "top" : r.bottom - y < DOCK_EDGE ? "bottom" : null;
  if (!zone) return null;
  const across = zone === "left" || zone === "right";
  return { pane: body.dataset.pane, zone,
    left: zone === "right" ? r.left + r.width / 2 : r.left, top: zone === "bottom" ? r.top + r.height / 2 : r.top,
    width: across ? r.width / 2 : r.width, height: across ? r.height : r.height / 2 };
}

// The reverse: a tab dropped where it would not dock again (see ``PaneView``) is undocked, a floating window of this
// size whose header is under the pointer, as if it were held by it (``grip``: the pointer's place in the window)
const UNDOCKED = { width: 640, height: 460, grip: { x: 48, y: 14 } };
// The rect of a tab undocked at (x, y), inside the page
function undockedRect(x, y) {
  const width = Math.min(UNDOCKED.width, window.innerWidth - 24), height = Math.min(UNDOCKED.height, window.innerHeight - 24);
  return { left: Math.max(12, Math.min(x - UNDOCKED.grip.x, window.innerWidth - width - 12)),
           top: Math.max(12, Math.min(y - UNDOCKED.grip.y, window.innerHeight - height - 12)), width, height };
}
// Where the dragged tab is: its hint (``.window-undock``, drawn by ``App``) follows the pointer without drawing the page again
let undockPoint = { x: 0, y: 0 };
const undockStyle = (r) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
function showUndock(x, y) {
  undockPoint = { x, y };
  const hint = document.querySelector(".window-undock");
  if (hint) Object.assign(hint.style, undockStyle(undockedRect(x, y)));
}

// The ⋯ menu at the top right of a window: ``items``: [{ label, run, title, disabled }]
// The icon of an options menu (three dots)
function GearIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <circle cx="3" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="13" cy="8" r="1.4" />
    </svg>`;
}
// ---------------------------------------------------------------- menus
// The one menu: a list of actions that opens from a button (``MenuButton``: ▾, ⋯) or at the pointer (``ContextMenu``: a
// right-click). Items: { label, run, title, hint, disabled, danger, checked, keep }, { separator: true }, { heading }.
// ``checked`` (true or false) draws a tick or none: a choice or a toggle; ``keep``: the menu stays open after it (toggles);
// ``hint``: a grey note at the right. ↑ ↓ Home End move through the items, Enter or Space runs one, Esc or a press
// elsewhere closes it (the focus goes back to where it was).
const MENU_EDGE = 8;  // px kept between a menu and the edge of the page
function MenuList({ items, anchor, align = "end", label, owner, onClose }) {
  const box = useRef(null);
  const back = useRef(document.activeElement);
  const [place, setPlace] = useState(null);
  const close = (refocus) => { onClose(); if (refocus) back.current?.focus?.({ preventScroll: true }); };
  // Under its anchor (a button: its right edge, the pointer: at it), above it when there is no room below, inside the page
  useLayoutEffect(() => {
    const { width: w, height: h } = box.current.getBoundingClientRect();
    const gap = anchor.bottom > anchor.top ? 4 : 0;
    let left = align === "end" ? anchor.right - w : anchor.left;
    if (left + w > window.innerWidth - MENU_EDGE) left = align === "end" ? window.innerWidth - MENU_EDGE - w : anchor.left - w;
    let top = anchor.bottom + gap;
    if (top + h > window.innerHeight - MENU_EDGE) top = anchor.top - gap - h >= MENU_EDGE ? anchor.top - gap - h : window.innerHeight - MENU_EDGE - h;
    setPlace({ left: Math.max(MENU_EDGE, left), top: Math.max(MENU_EDGE, top) });
  }, []);
  // The first item takes the focus once the menu shows (a hidden one cannot)
  useEffect(() => { if (place) box.current.querySelector("[role^=menuitem]:not(:disabled)")?.focus({ preventScroll: true }); }, [!!place]);
  // A press elsewhere closes it; Esc closes it wherever the focus is, and goes no further (not to the dialog or window under it)
  useEffect(() => {
    const away = (e) => !box.current?.contains(e.target) && !owner?.current?.contains(e.target) && close(false);
    const esc = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); } };
    document.addEventListener("mousedown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away, true); document.removeEventListener("keydown", esc, true); };
  }, []);
  const keys = (e) => {
    const all = [...box.current.querySelectorAll("[role^=menuitem]:not(:disabled)")];
    const at = all.indexOf(document.activeElement);
    const go = (i) => { e.preventDefault(); all[(i + all.length) % all.length]?.focus({ preventScroll: true }); };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at < 0 ? all.length - 1 : at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(all.length - 1);
    else if (e.key === "Tab") close(false);
    else return;
    e.stopPropagation();
  };
  const checks = items.some((it) => it.checked !== undefined);
  return html`
    <div class="menu" role="menu" aria-label=${label} ref=${box} onKeyDown=${keys} onMouseDown=${(e) => e.stopPropagation()}
      style=${place ? { left: `${place.left}px`, top: `${place.top}px` } : { left: 0, top: 0, visibility: "hidden" }}>
      ${items.map((it, i) => (it.separator ? html`<div key=${`s${i}`} class="menu-separator" role="separator"></div>`
        : it.heading ? html`<div key=${`h${i}`} class="menu-heading" role="presentation">${it.heading}</div>`
        : html`<button key=${it.key ?? (typeof it.label === "string" ? it.label : i)} role=${it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked=${it.checked === undefined ? undefined : String(!!it.checked)} class=${it.danger ? "danger" : ""} disabled=${it.disabled} title=${it.title}
            onClick=${() => { if (!it.keep) close(true); it.run(anchor); }}>
            ${checks && html`<span class="menu-check" aria-hidden="true">${it.checked ? "✓" : ""}</span>`}
            <span class="menu-label">${it.label}</span>${it.hint !== undefined && html`<span class="menu-hint">${it.hint}</span>`}
          </button>`))}
    </div>`;
}
// A button that opens a menu under it (↓ on the button opens it too). ``ariaLabel``: what a reader says of the button
// (its ``title`` by default)
function MenuButton({ items, label = "⋯", title = "Actions of this window", className = "menu-btn", disabled, ariaLabel, menuLabel }) {
  const [at, setAt] = useState(null);
  const box = useRef(null);
  const toggle = (e) => {
    if (at) { setAt(null); return; }
    const r = e.currentTarget.getBoundingClientRect();
    setAt({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  };
  return html`
    <span class="menu-button" ref=${box}>
      <button class=${className} disabled=${disabled} onClick=${toggle} aria-haspopup="menu" aria-label=${ariaLabel ?? title} aria-expanded=${!!at} title=${title}
        onKeyDown=${(e) => { if (e.key === "ArrowDown" && !at) { e.preventDefault(); e.stopPropagation(); toggle(e); } }}>${label}</button>
      ${at && html`<${MenuList} items=${items} anchor=${at} label=${menuLabel ?? ariaLabel ?? title} owner=${box} onClose=${() => setAt(null)} />`}
    </span>`;
}
// The menu at the pointer (a right-click): ``at`` { x, y }; an item's ``run`` is given ``at``
function ContextMenu({ at, items, label = "Actions", onClose }) {
  return html`<${MenuList} items=${items} anchor=${{ left: at.x, right: at.x, top: at.y, bottom: at.y }} align="start" label=${label} onClose=${onClose} />`;
}
// A right-click menu: ``open(e, items)``, and the ``element`` to draw
function useContextMenu() {
  const [menu, setMenu] = useState(null);
  const open = (e, items) => { e.preventDefault(); e.stopPropagation?.(); setMenu({ x: e.clientX, y: e.clientY, items }); };
  const element = menu && html`<${ContextMenu} at=${menu} items=${menu.items.map((it) => ({ ...it, run: () => it.run(menu) }))} onClose=${() => setMenu(null)} />`;
  return { open, element };
}
// A menu that chooses one value (a native list stays only inside forms): its button shows the value chosen, the menu
// ticks it. ``options``: { value, label, title, hint }; ``extra``: items after them (a separator, "Add…")
function MenuSelect({ value, options, onChange, label, title, className = "", placeholder = "Choose…", extra = [], display }) {
  const current = options.find((o) => o.value === value);
  const shown = display ?? current?.label ?? placeholder;
  return html`<${MenuButton} className=${`menu-select ${className}`} title=${title ?? label} ariaLabel=${`${label}: ${typeof shown === "string" ? shown : current?.value ?? ""}`}
    menuLabel=${label} label=${html`<span class="menu-select-value">${shown}</span><span class="menu-caret" aria-hidden="true">▾</span>`}
    items=${[...options.map((o) => ({ key: o.value, label: o.label, title: o.title, hint: o.hint, checked: o.value === value,
      run: () => { if (o.value !== value) onChange(o.value); } })), ...extra]} />`;
}

// The window header, the same on every window, floating or docked: its title lines (``head``: { mark: the kind mark
// (``FlowIcon``, ``ModelMark``; a process has none), name, nameClass?, subtitle, extra?: a line under them }) and its icons, each where it applies: ← (the window history,
// ``onBack``), ⋯ (``menu``: [{ label, run, title, disabled }]), the pin (``onPin``), × (``onClose``). A docked window has
// ⋯ only: it is not pinned, and the × of its tab closes it.
function WindowHeader({ head, menu = [], onBack, pinned, onPin, onClose, title }) {
  return html`
    <div class="window-header" title=${title}>
      <div class="window-title-lines">
        <div class=${`window-name ${head.nameClass || ""}`}>${head.mark}${head.name}</div>
        ${head.subtitle && html`<div class="window-subtitle muted">${head.subtitle}</div>`}
        ${head.extra}
      </div>
      <span class="window-header-icons">
        <${BackButton} onBack=${onBack} />
        ${menu.length > 0 && html`<${MenuButton} items=${menu} />`}
        ${onPin && html`<${PinButton} pinned=${pinned} onPin=${onPin} />`}
        ${onClose && html`<button onClick=${onClose} aria-label="Close" title="Close (Esc)">×</button>`}
      </span>
    </div>`;
}

// The props of every window, floating or docked: ``label`` (its kind, for screen readers), ``className`` (its kind's
// class: ``process-window``, ``flow-window``, ``model-window``, ``exchange-window``, ``members-window``,
// ``view-options-window``: its colour), ``head`` (see ``WindowHeader``), ``menu``, ``onKeyDown`` (``windowKeys``), the
// content as children. A floating window has more: ``target`` ({ x, y }: where it opens), ``win``: { rect, pinned,
// onPin, onRect } (kept by its tab, so that a window keeps its place and size when a link inside it opens another kind
// of window), ``width``, ``onClose``, ``onBack``, ``onDock(place)``: given when the window can dock (object windows).
function FloatingWindow({ target, win, label, className = "", head, width = 560, menu = [], onClose, onBack, onDock, onKeyDown, children }) {
  const box = useRef(null);
  useWindowKeys(box, onClose, onBack, win.pinned);
  // A window that opens takes the keyboard (arrows, Space, c: see windowKeys); a tab undocked by hand (``win.raise``,
  // pinned) also rises above the other windows
  useEffect(() => {
    if (win.raise && box.current) { box.current.style.zIndex = ++windowZ; win.onRaised?.(); }
    if (!win.pinned || win.raise) box.current?.focus({ preventScroll: true });
  }, []);
  const [live, setLive] = useState(null);  // the geometry while it is dragged or resized
  const [dock, setDock] = useState(null);  // where it would dock, while it is dragged over a pane
  const w = Math.min(width, window.innerWidth - 24);
  const rect = live || win.rect || {
    left: Math.max(12, Math.min(target.x + 8, window.innerWidth - w - 12)),
    top: Math.max(12, Math.min(target.y + 8, window.innerHeight - 320)), width: w, height: null,
  };
  const left = Math.max(80 - rect.width, Math.min(rect.left, window.innerWidth - 80));
  const top = Math.max(0, Math.min(rect.top, window.innerHeight - 40));

  // mode: "move" (by the header) or the edges being dragged ("e", "nw", …)
  function begin(e, mode) {
    e.preventDefault();
    const at = box.current.getBoundingClientRect();
    const from = { x: e.clientX, y: e.clientY, left: at.left, top: at.top, width: at.width, height: at.height };
    let last = null;
    const move = (ev) => {
      const dx = ev.clientX - from.x, dy = ev.clientY - from.y;
      const next = { left: from.left, top: from.top, width: from.width, height: rect.height };
      if (mode === "move") {
        next.left += dx;
        next.top += dy;
      } else {
        if (mode.includes("e")) next.width = Math.max(WINDOW_MIN.width, from.width + dx);
        if (mode.includes("w")) { next.width = Math.max(WINDOW_MIN.width, from.width - dx); next.left = from.left + from.width - next.width; }
        if (mode.includes("s")) next.height = Math.max(WINDOW_MIN.height, from.height + dy);
        if (mode.includes("n")) { next.height = Math.max(WINDOW_MIN.height, from.height - dy); next.top = from.top + from.height - next.height; }
      }
      last = next;
      setLive(next);
      if (mode === "move" && onDock) setDock(dockAt(ev.clientX, ev.clientY, box.current));
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const place = last && mode === "move" && onDock ? dockAt(ev.clientX, ev.clientY, box.current) : null;
      setLive(null);
      setDock(null);
      if (place) onDock(place);
      else if (last) win.onRect(last);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return html`
    <${Fragment}>
      <div class=${`window floating-window ${className} ${win.pinned ? "pinned" : ""} ${live ? "moving" : ""}`} ref=${box} role="dialog" aria-label=${label}
           tabindex="-1" onKeyDown=${onKeyDown}
           style=${{ left: `${left}px`, top: `${top}px`, width: `${rect.width}px`, height: rect.height ? `${rect.height}px` : undefined,
             maxHeight: `max(160px, calc(100vh - ${top + 12}px))` }}
           onPointerDownCapture=${() => { box.current.style.zIndex = ++windowZ; win.onFocus?.(); }}
           onPointerDown=${(e) => e.button === 0 && e.target.closest(".window-header") && !e.target.closest("button, a, input, select, textarea") && begin(e, "move")}>
        <${WindowHeader} head=${head} menu=${menu} onBack=${onBack} pinned=${win.pinned} onPin=${win.onPin} onClose=${onClose} title="Drag to move" />
        ${children}
        ${RESIZE_EDGES.map((edge) => html`<div key=${edge} class=${`window-resize ${edge}`} onPointerDown=${(e) => e.button === 0 && begin(e, edge)}></div>`)}
      </div>
      ${dock && html`<div class="window-dock" style=${{ left: `${dock.left}px`, top: `${dock.top}px`, width: `${dock.width}px`, height: `${dock.height}px` }}>
        <span>${dock.zone === "center" ? "Open as a tab here" : "Open in a new pane here"}</span></div>`}
    <//>`;
}

// A docked window: the same header and content as a floating one, filling its pane (a tab). It takes the keyboard
// when clicked (``onKeyDown``: ``windowKeys``); its frame while it is the focused window is the pane's (``PaneView``).
// The props of a floating window that a docked one has no use for (``target``, ``win``, ``onClose``, ``onBack``,
// ``onDock``, ``width``) are ignored.
function DockedWindow({ label, className = "", head, menu = [], onKeyDown, children }) {
  return html`
    <div class=${`window docked-window ${className}`} role="region" aria-label=${label} tabindex="-1" onKeyDown=${onKeyDown}>
      <${WindowHeader} head=${head} menu=${menu} />
      ${children}
    </div>`;
}

// A window, floating or ``docked``: what an object window draws itself in, so that it is one component in both forms
function Window({ docked, ...props }) {
  return docked ? h(DockedWindow, props) : h(FloatingWindow, props);
}

// Keys inside a window that has the focus (the main view's keys do not reach it): ←/→ switch
// panel, ↑/↓ move between the rows of the panel (``[data-nav]``, focusable; each row handles
// its own Space, c, Enter and ←/→ — see ``ProcessRow`` — and ←/→ reach here only when a row
// does not use them), or scroll a panel without rows; ↑ on the first row goes back to the
// panels' tabs (``toTabs``: a docked window, its active tab; else the window itself); Space or c with no row closes it.
function windowKeys({ tabs, shown, setTab, body, onClose, exchange, toTabs }) {
  return (e) => {
    const box = e.currentTarget;
    const inTab = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter";  // for the explorer's selected process
    if (((e.ctrlKey || e.metaKey || e.altKey) && !inTab) || e.target.closest("input, textarea, select, [contenteditable]")) return;
    // A button clicked last (a panel) would also react to Space
    if (e.target !== box && e.target.matches("button")) box.focus();
    const used = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const down = e.key === "ArrowDown";
      const rows = [...box.querySelectorAll(".info-body [data-nav]")];
      used();
      if (!rows.length) { body.current?.scrollBy(0, down ? 48 : -48); return; }
      const at = rows.indexOf(document.activeElement);
      if (at === 0 && !down) { if (toTabs) toTabs(); else box.focus({ preventScroll: true }); body.current?.scrollTo(0, 0); return; }
      const next = rows[at < 0 ? (down ? 0 : rows.length - 1) : at + (down ? 1 : -1)];
      next?.focus({ preventScroll: true });
      next?.scrollIntoView({ block: "nearest" });
    } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && tabs.length > 1) {
      used();
      const next = tabs[tabs.findIndex((t) => t.id === shown) + (e.key === "ArrowRight" ? 1 : -1)];
      if (next) { box.focus(); setTab(next.id); }
    } else if (e.key === " " || (exchange && e.key === "i")) {
      used();
      onClose();
    }
  };
}

// A tool window (view options, members): a floating window of settings or of a part of a row, not of an object, so it
// does not dock. Its content scrolls between ``tools`` (a line of buttons above it) and ``footer`` (its actions).
function ToolWindow({ target, win, label, className = "", head, tools, footer, onClose, onBack, width = 620, children }) {
  return html`
    <${FloatingWindow} target=${target} win=${win} label=${label} className=${`tool-window ${className}`} width=${width} onClose=${onClose} onBack=${onBack} head=${head}>
      ${tools && html`<div class="window-toolbar">${tools}</div>`}
      <div class="info-body">${children}</div>
      ${footer && html`<div class="info-actions">${footer}</div>`}
    <//>`;
}

// ---------------------------------------------------------------- flows
// Words (see docs/ui.md): a **flow** is the elementary flow itself, a node of the biosphere (no quantity: its factors,
// who emits it); an **exchange** is a flow in one dataset (an amount per unit of the process, comment, uncertainty);
// an **inventory flow** is a flow in a product system (B·s): a flow seen with a scope, the chip of the flow's panels.
// A flow target: { flow, flows?: several flows of one substance (compartment chips), labels?, activities?: the
// processes whose exchange it is, exchange?: i (the exchange only), tab?: the panel to open on, scope?: { index, name,
// location, amount }: the process (functional unit) of the tab it was opened from }

// The icon of a flow (a drop), in the colour of flows (--kind-flow: one colour for every flow, docs/ui.md); its type,
// resource (from nature) or emission (to nature), in its tooltip
function FlowIcon({ resource, size = 12 }) {
  const t = FLOW_TYPES[resource ? "resource" : "emission"];
  return html`<svg class="flow-icon" width=${size} height=${size} viewBox="0 0 12 12" aria-label=${t.label} role="img" >
    <title>${`Flow (${t.label.toLowerCase()})`}</title>
    <path d="M6 1 C6 1 2 5.6 2 7.8 A4 4 0 0 0 10 7.8 C10 5.6 6 1 6 1 Z" fill="currentColor" />
  </svg>`;
}

// The flow itself (``/api/flow``), asked again when the flow or the method changes
function useFlowInfo(index, method) {
  // The Brightway project the model was built from: the flow's metadata (CAS, synonyms…) of models built before
  // they were kept in the model
  const { origin } = useContext(EditorContext);
  const project = origin ? `&folder=${encodeURIComponent(origin.folder)}&project=${encodeURIComponent(origin.project)}` : "";
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (index == null) return;
    let live = true;
    setError(null);
    request(`/api/flow/${index}?method=${method}${project}`).then((i) => live && setInfo(i)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [index, method, project]);
  return { info: info?.index === index ? info : null, error };
}

const flowPanelsOf = (info) => (info ? [
  { id: "factors", label: "Factors", count: info.factors.length, icon: "factors" },
  { id: "emitters", label: info.resource ? "Taken by" : "Emitted by", count: info.emitters, icon: "emitters" },
  info.same_substance > 0 && { id: "same", label: "Same substance", count: info.same_substance, icon: "same" },
  { id: "metadata", label: "Information", icon: "information" },
].filter(Boolean) : []);

// The title of a flow: its icon, name and compartment (what the flow is, as the name: plain text) and, if it carries
// one, its location (a chip, as a process's); under it, its kind and unit
// (the ``head`` of its window header: see ``WindowHeader``)
function flowHead(info) {
  if (!info) return { name: "…" };
  const names = flowTitleNames(info);
  return {
    mark: html`<${FlowIcon} resource=${info.resource} size=${13} /> `, nameClass: "flow-title",
    name: html`${names.main}${names.qual && html`<span class="flow-compartment">, ${names.qual}</span>`}
      ${info.location && html` <span class="loc-chip" title="Location of the flow">${info.location}</span>`}`,
    subtitle: `Flow · ${info.resource ? "resource" : "emission"} · ${unit(info.unit)}`,
  };
}

// ---------------------------------------------------------------- lists
// The **list** (docs/glossary.md): one component for every list of the page, so that they look and work alike: the
// filter box above the table, at its left, with its conditions (``ListFilter``: on the columns, as in the search); a
// header that sorts (click; again: the other way) and chooses the columns shown (right-click: ``ColumnMenu``); rows of one height; numbers
// right-aligned with their unit in a column of its own; shares as gauges; sections; a mark column; the empty state, how
// many rows are shown and *Show all* under it. The gestures of a row (``dblUse``): a click selects it; its right-click (or
// Space) opens the window of what it is (``onOpen``); its double-click (or Enter) uses it in the tab, with Ctrl/⌘ in a
// new tab (``onUse(row, inTab)``); its (i) (or i) the exchange it stands for (``onInfo``), and only that. ↑/↓ move between
// the rows (in a window, ``windowKeys`` takes over at the ends of the list).
// ``columns``: { key, label, title?, kind?: "num" | "unit" | "share" | "text" | "chip" (no column of its own: drawn after
//   the name, as a location) | "actions" (buttons) (the first column is the name: its (i), ``chip(row)`` after it),
//   value(row, …), cell?(row, …): its content, format?: of a number, tip?(row): its title, width?: px, sort?: false,
//   name?: its name in words when its label is more (the column menu, the conditions), hidden?: hidden until chosen,
//   optional?: false, always shown }. ``columnsKey``: where the browser keeps the columns chosen (one per list). ``rows``, ``rowKey(row)``, ``rowClass?(row)``, ``rowProps?(row)``: more attributes of a
//   row (drop targets, a title); ``pinned?(row)``: rows kept on top whatever the order and filter (the current process
//   of *Alternatives*), ``match?(row)``: the text the filter box searches (by default the text columns), ``query`` /
//   ``setQuery``: the filter box's text, when its owner needs it too (a filter made by the server). ``filter``: show the
//   filter box (default: more than 8 rows), ``filterLabel``: its placeholder; ``empty``: the text of an empty list;
//   ``limit``: rows drawn before *Show all*; ``more``: a line under the list (e.g. *Show all n*: rows the server did not
//   send); ``foot``: rows of a table foot (a total), or ``foot(columns)`` of the columns shown. ``renderRow?(row)``: a row
//   of its own (``ProcessRow``: rows that expand, drawn with the columns shown: ``ListColumnsContext``); ``below?(row, selected)``: rows drawn under a row (what the row selected is made of, a form); ``tools``: beside the filter
//   box; ``drag?(row)``: what a row drags. ``selected`` / ``onSelect(row)``: the row selected (a
//   click), when its owner needs it; ``selectable``: false for a list whose rows are no objects (storage: no selection).
//   ``hint``: the tooltip line of the gestures, when they do something else than open and use (the impact models).
//   ``nameWidth``: the room of the name column, in the table's least width.
// **Sections** (``sections?(rows)``: [{ key, label, items, cells?: cells after the title ({ [column key]: a cell }, under
//   the columns shown), count?: what the header says
//   while folded, actions?: at the right of the header, lead?: a line before its rows (a form), more?: a line after
//   them, open?: kept open, className?, props?: more attributes of the header }], ``noun``: what a section counts): a header bar, the title then the chevron, the count
//   only while folded, the rows in a box joined to the bar. Its header is a stop of ↑/↓: → unfolds it (unfolded: goes to
//   its first row), ← folds it, Space or Enter toggles; ← on a row goes to its header. Folded or open: ``isFolded(key)``
//   / ``onFold(key)`` when the owner keeps it (in the browser), else kept here, ``foldedAtFirst?(key)`` at first. While
//   the filter box has text every section is open, but those folded during this filter.
// The **mark** (``mark``: { kind: "tick" | "cycle", state(row): "off" | "on" (a tick) | "ticked" | "main" (a cycle) |
//   null (no mark), step(row), setAll?(rows, on): a tick on each section header (and on the column's header) that ticks
//   all its rows (partly ticked: –), title?(row), label?(row) }): the box at the left of a row that chooses it; x steps
//   it (on a section header: ticks all its rows).
const LIST_WIDTHS = { num: 84, unit: 84, share: 104 };
function ShareGauge({ value }) {
  const v = Math.max(-1, Math.min(1, value || 0));
  return html`<span class="share-cell"><span class="share-gauge"><i class=${v < 0 ? "negative" : ""} style=${{ width: `${Math.abs(v) * 100}%` }}></i></span>
    <span class="share-pct">${pct(value || 0)}</span></span>`;
}
// A **mark**: a *tick* ("off", "on"; "some": the header of a section partly ticked, –) or a *cycle* ("off" → "ticked" ✓ →
// "main" ★ → "off": the impact models shown together and the main one, the compared tabs and the baseline)
const MARK_SIGNS = { off: "", on: "✓", some: "–", ticked: "✓", main: "★" };
function Mark({ kind = "tick", state = "off", title, label, onStep, disabled }) {
  return html`<button type="button" class=${`row-mark ${kind} ${state}`} disabled=${disabled} title=${title} aria-label=${label}
    aria-pressed=${kind === "tick" ? (state === "some" ? "mixed" : String(state === "on")) : undefined}
    onClick=${(e) => { e.stopPropagation(); onStep?.(e); }} onDblClick=${(e) => e.stopPropagation()}
    onMouseDown=${(e) => e.stopPropagation()}>${MARK_SIGNS[state] ?? ""}</button>`;
}
// The state of the tick of several rows: "on" when all are marked, "some", else "off"
const tickOf = (rows, state) => {
  const n = rows.filter((r) => (state(r) || "off") !== "off").length;
  return n === 0 ? "off" : n === rows.length ? "on" : "some";
};
// A cell after the name, by the kind of its column (shared with ``ProcessRow``)
function listCell(c, r, ...context) {
  const v = c.value(r, ...context);
  const content = c.cell ? c.cell(r, ...context)
    : c.kind === "num" ? (v == null || Number.isNaN(v) ? html`<span class="muted">–</span>` : (c.format || fmt)(v))
    : c.kind === "share" ? (v == null ? "" : html`<${ShareGauge} value=${v} />`)
    : v ?? "";
  const tip = c.tip ? c.tip(r, ...context) : !c.kind || c.kind === "unit" || c.kind === "text" ? (typeof v === "string" ? v : undefined) : undefined;
  return html`<td key=${c.key} class=${c.kind || "text"} title=${tip}>${content}</td>`;
}
// The name of a row: its (i) (the exchange it stands for), the name, a chip after it. The name is no link: a click
// selects the row, a right-click opens its window, a double-click uses it (``dblUse``), which ``hint`` tells in the tooltip
function NameCell({ content, chip, title, hint, depth = 0, toggle, onInfo, infoTitle = "The exchange: amount, comment, uncertainty, pedigree (i)" }) {
  return html`
    <td class="name" title=${[title, hint].filter(Boolean).join("\n") || undefined}>
      <span class="name-cell" style=${depth ? { paddingLeft: `${depth * 16}px` } : null}>
        ${toggle}
        ${onInfo && html`<button type="button" class="info-btn" title=${infoTitle} aria-label="The exchange"
          onClick=${(e) => { e.stopPropagation(); onInfo(e); }}>i</button>`}
        <span class="name-text">${content}</span>
        ${chip}
      </span></td>`;
}
// The columns of a list that can be hidden (right-click on the headers: ``ColumnMenu``): any but the first (the name),
// but those with no header (buttons) and those ``optional: false``
const choosable = (c, i) => i > 0 && c.optional !== false && c.kind !== "actions" && c.label !== "" && c.label != null;
// The first words of a header that holds more than words (a unit)
const wordsOf = (node) => (node == null || typeof node === "boolean" ? "" : typeof node === "string" || typeof node === "number" ? String(node).trim()
  : Array.isArray(node) ? node.map(wordsOf).find(Boolean) || "" : wordsOf(node.props?.children));
// The name of a column in words (the column menu, the fields of the conditions)
const columnName = (c) => c.name ?? (typeof c.label === "string" ? c.label : wordsOf(c.label) || c.key);
// The columns chosen in a list, kept in the browser under its ``columnsKey`` (none: while the list is drawn) as
// { shown: [keys], hidden: [keys] }: a column that comes and goes (those of a product system) keeps its choice, and one
// chosen in neither is shown unless it is ``hidden`` at first. An array is the columns shown, the others hidden (as the
// Exchanges panel kept them before, ``exchangeColumns``).
const NO_CHOICE = { shown: [], hidden: [] };
function readColumnChoice(key) {
  if (!key) return NO_CHOICE;
  try {
    const kept = JSON.parse(loadPreference(key, "null"));
    if (Array.isArray(kept)) return { shown: kept, hidden: null };
    if (Array.isArray(kept?.shown) && Array.isArray(kept?.hidden)) return kept;
  } catch { /* not kept, or not readable */ }
  return NO_CHOICE;
}
const columnShown = (choice, c) => (choice.shown.includes(c.key) ? true : choice.hidden === null || choice.hidden.includes(c.key) ? false : !c.hidden);
// The choice after the column menu: ``keys`` shown among ``options`` (the columns there now), the others kept
const chooseColumns = (choice, options, keys) => {
  const all = options.map((c) => c.key);
  const others = (list) => (list || []).filter((k) => !all.includes(k));
  return { shown: [...others(choice.shown), ...keys], hidden: [...others(choice.hidden), ...all.filter((k) => !keys.includes(k))] };
};
// The columns a list draws, after its choice: ``ProcessRow`` draws its cells with them
const ListColumnsContext = createContext(null);

// The **filter** of a list: conditions on its columns, those of the search (``QueryBuilder``, ``Condition``). The first is
// the filter box: at first on ``ANY_TEXT``, the words typed in all the text columns (``match``). Its button adds others,
// on a column: a text column (contains, is, is one of…), a number column (<, >, =…; a share in %), the unit (is, is not,
// is one of); the (i) of a column lists its values in the rows.
const ANY_TEXT = "*";
const UNIT_OPS = OPS.filter(([op]) => ["eq", "ne", "in"].includes(op));
const isNumberColumn = (c) => c?.kind === "num" || c?.kind === "share";
const listQuery = (text = "") => ({ combinator: "all", conditions: [newCondition(ANY_TEXT, "contains", text)] });
// The fields of the conditions of a list (``databaseSchema`` for the search's): its columns ``fields``
function listSchema(fields) {
  const byKey = new Map(fields.map((c) => [c.key, c]));
  const of = (f) => byKey.get(f);
  const next = fields.find(isNumberColumn) || fields[1] || fields[0];
  return {
    label: (f) => (f === ANY_TEXT ? "any text column" : of(f) ? columnName(of(f)) : f),
    ops: (f) => (f === ANY_TEXT ? [["contains", "contains"]] : isNumberColumn(of(f)) ? NUMBER_OPS : of(f)?.kind === "unit" ? UNIT_OPS : OPS),
    number: (f) => isNumberColumn(of(f)),
    short: (f) => of(f)?.kind === "unit",
    classes: () => false,
    help: (f) => !!of(f) && !isNumberColumn(of(f)),
    next: () => (next ? newCondition(next.key, isNumberColumn(next) ? "gt" : next.kind === "unit" ? "eq" : "contains") : newCondition(ANY_TEXT)),
    placeholder: (f) => (of(f)?.kind === "share" ? "%" : undefined),
  };
}
// The values of a column in the rows (the (i) of a condition, the suggestions of its box): { items: [{ value, count }], total }
function columnValues(rows, column, text, limit) {
  const counts = new Map();
  const t = text.trim().toLowerCase();
  if (column && !isNumberColumn(column)) for (const r of rows) {
    const v = column.value(r);
    if (v == null || v === "" || typeof v === "object") continue;
    const s = String(v);
    if (!t || s.toLowerCase().includes(t)) counts.set(s, (counts.get(s) || 0) + 1);
  }
  const items = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, n]) => ({ value, count: n }));
  return { items: items.slice(0, limit), total: items.length, named: false };
}
// A condition as a test of the rows; null: it has no value yet (or none that reads) and keeps every row. "=" and "≠" on a
// number are to the digits typed ("= 0.12": what shows as 0.12)
function listTest({ field, op, value }, column, textOf) {
  const typed = value.trim();
  if (!typed) return null;
  if (field === ANY_TEXT) {
    const words = typed.toLowerCase().split(/\s+/);
    return (r) => { const t = textOf(r).toLowerCase(); return words.every((w) => t.includes(w)); };
  }
  if (!column) return null;
  if (isNumberColumn(column)) {
    const x = Number(typed.replace(",", "."));
    if (Number.isNaN(x)) return null;
    const scale = column.kind === "share" ? 100 : 1;
    const decimals = /e/i.test(typed) ? null : (typed.split(/[.,]/)[1] || "").length;
    const same = (v) => (decimals === null ? Math.abs(v - x) <= Math.abs(x) * 1e-9 : Math.abs(v - x) < 0.5 * 10 ** -decimals);
    return (r) => {
      const raw = column.value(r);
      if (raw == null || Number.isNaN(raw)) return op === "ne";
      const v = raw * scale;
      return { lt: v < x, le: v <= x, gt: v > x, ge: v >= x, eq: same(v), ne: !same(v) }[op] ?? true;
    };
  }
  const t = typed.toLowerCase();
  const text = (r) => String(column.value(r) ?? "").toLowerCase();
  if (op === "regex") {
    let re;
    try { re = new RegExp(typed, "i"); } catch { return null; }
    return (r) => re.test(String(column.value(r) ?? ""));
  }
  if (op === "in") { const list = t.split(",").map((v) => v.trim()).filter(Boolean); return (r) => list.includes(text(r)); }
  if (op === "eq") return (r) => text(r) === t;
  if (op === "ne") return (r) => text(r) !== t;
  if (op === "startswith") return (r) => text(r).startsWith(t);
  const words = t.split(/\s+/);
  return (r) => { const s = text(r); return words.every((w) => s.includes(w)); };
}
const toggled = (set, k) => { const next = new Set(set); next.has(k) ? next.delete(k) : next.add(k); return next; };
function ListView({ columns: given, rows, rowKey, rowClass, rowProps, pinned, match, query, setQuery, filter, filterLabel = "Filter…",
  empty = "Nothing to list.", limit = null, more, foot, sections, noun = "row", renderRow, below, onOpen, onInfo, hasInfo = () => true,
  onUse, tools, drag, initial, className = "", columnsKey, mark, selected, onSelect, selectable = true,
  isFolded, onFold, foldedAtFirst, nameWidth = 180, hint: rowTip }) {
  const [sort, setSort] = useState(initial || { key: null, desc: false });
  // The columns shown (right-click on the headers: ``ColumnMenu``), kept under ``columnsKey``
  const [choice, setChoice] = useState(() => readColumnChoice(columnsKey));
  const [columnMenu, setColumnMenu] = useState(null);  // where the column menu is open: { x, y }
  const options = given.filter(choosable);
  const visible = given.filter((c, i) => !choosable(c, i) || columnShown(choice, c));
  const columns = visible.filter((c) => c.kind !== "chip");  // the table's columns; the chips go after the name
  const chips = visible.filter((c) => c.kind === "chip");
  const choose = (next) => { setChoice(next); if (columnsKey) savePreference(columnsKey, JSON.stringify(next)); };
  // The filter: the box is the first condition (``query``/``setQuery``: its words, when the owner needs them too: a
  // filter made by the server); the conditions under it (its button) narrow the rows here
  const [filters, setFilters] = useState(() => listQuery(query ?? ""));
  const [conditionsOpen, setConditionsOpen] = useState(false);
  const first = filters.conditions[0];
  const typed = first ? first.value : "";
  const wordsFor = (q) => (q.conditions[0]?.field === ANY_TEXT ? q.conditions[0].value : "");
  const update = (next) => {
    setFilters(next);
    if (setQuery && wordsFor(next) !== wordsFor(filters)) setQuery(wordsFor(next));
  };
  const setText = (value) => update(filters.conditions.length
    ? { ...filters, conditions: filters.conditions.map((c, i) => (i === 0 ? { ...c, value } : c)) }
    : listQuery(value));
  // the owner's words changed (not by this list): they are the box's
  useEffect(() => {
    if (query !== undefined && query !== wordsFor(filters)) {
      setFilters((q) => (q.conditions[0]?.field === ANY_TEXT
        ? { ...q, conditions: q.conditions.map((c, i) => (i === 0 ? { ...c, value: query } : c)) }
        : { ...q, conditions: [newCondition(ANY_TEXT, "contains", query), ...q.conditions] }));
    }
  }, [query]);
  const [all, setAll] = useState(false);
  const [flipped, setFlipped] = useState(new Set());  // the sections folded or unfolded by hand (from ``foldedAtFirst``)
  const [flippedInFilter, setFlippedInFilter] = useState(new Set());  // the sections folded during this filter
  const [ownSelected, setOwnSelected] = useState(null);
  const textOf = match || ((r) => visible.filter((c) => !c.kind || c.kind === "text" || c.kind === "chip").map((c) => String(c.value(r) ?? "")).join(" "));
  const fields = visible.filter((c, i) => i === 0 || (c.kind !== "actions" && c.label !== "" && c.label != null));
  const byKey = new Map(fields.map((c) => [c.key, c]));
  const tests = filters.conditions.map((c) => listTest(c, byKey.get(c.field), textOf)).filter(Boolean);
  const passes = (r) => (filters.combinator === "any" ? tests.some((t) => t(r)) : tests.every((t) => t(r)));
  const filtering = tests.length > 0;
  const filterStamp = JSON.stringify([filters.combinator, filters.conditions.map((c) => [c.field, c.op, c.value.trim().toLowerCase()])]);
  useEffect(() => setFlippedInFilter(new Set()), [filterStamp]);
  const extra = filters.conditions.slice(1).filter((c) => c.value.trim()).length + (first && first.field !== ANY_TEXT && first.value.trim() ? 1 : 0);
  // the values of a column, for the (i) and the suggestions of a condition (from the rows of now: ``latest``)
  const latest = useRef(null);
  latest.current = { rows, byKey };
  const source = useMemo(() => ({
    options: (field, text, n) => Promise.resolve(columnValues(latest.current.rows, latest.current.byKey.get(field), text, n)),
  }), []);
  const schema = listSchema(fields);
  const top = pinned ? rows.filter(pinned) : [];
  let shown = (pinned ? rows.filter((r) => !pinned(r)) : rows).filter(passes);
  const by = columns.find((c) => c.key === sort.key);
  if (by) {
    const cmp = (a, b) => {
      const x = by.value(a), y = by.value(b);
      return by.kind === "num" || by.kind === "share" ? (x ?? -Infinity) - (y ?? -Infinity) : String(x ?? "").localeCompare(String(y ?? ""));
    };
    shown = [...shown].sort((a, b) => (sort.desc ? -cmp(a, b) : cmp(a, b)));
  }
  const filtered = shown.length < rows.length - top.length;
  // Folded or open: while filtering, open but those folded during the filter; else the owner's, or here
  const groups = sections ? sections(shown) : null;
  const folded = (section) => !section.open && (filtering ? flippedInFilter.has(section.key)
    : isFolded ? isFolded(section.key) : !!foldedAtFirst?.(section.key) !== flipped.has(section.key));
  const fold = (section) => {
    if (section.open) return;
    if (filtering) setFlippedInFilter((s) => toggled(s, section.key));
    else if (onFold) onFold(section.key);
    else setFlipped((s) => toggled(s, section.key));
  };
  // the rows drawn: section headers and the rows of the unfolded sections, up to ``limit`` rows (*Show all*)
  const drawn = [];
  let count = 0;
  const full = () => !all && limit !== null && count >= limit;
  for (const section of groups || [{ key: "", items: shown }]) {
    if (full()) break;
    if (groups) drawn.push({ section });
    if (groups && folded(section)) continue;
    if (groups && section.lead) drawn.push({ lead: section });
    for (const r of section.items) {
      if (full()) break;
      drawn.push({ r });
      count++;
    }
    if (groups && section.more) drawn.push({ note: section });
  }
  const hidden = full() && shown.length > count;
  const click = (c) => c.sort !== false && setSort((s) => (s.key === c.key ? { key: c.key, desc: !s.desc } : { key: c.key, desc: c.kind === "num" || c.kind === "share" }));
  const [firstColumn, ...rest] = columns;
  const width = columns.length + (mark ? 1 : 0);
  // The row selected: a click (the owner's, or here)
  const chosenKey = selected !== undefined ? selected : ownSelected;
  const select = (r) => { if (!selectable) return; if (onSelect) onSelect(r); else setOwnSelected(rowKey(r)); };
  // The marks: of a row, of a section header (all its rows), of the column's header (all the rows shown)
  const stateOf = (r) => (mark ? mark.state(r) : null);
  const marked = (list) => list.filter((r) => stateOf(r) !== null);
  const tickAll = (list, label) => {
    const own = marked(list);
    if (!mark?.setAll || !own.length) return null;
    const state = tickOf(own, stateOf);
    return html`<${Mark} state=${state} label=${`All of ${label}`} title=${state === "on" ? `Untick all of ${label}` : `Tick all of ${label}`}
      onStep=${() => mark.setAll(own, state !== "on")} />`;
  };
  const rowMark = (r) => {
    const state = stateOf(r);
    return html`<td class="mark-cell">${state !== null && html`<${Mark} kind=${mark.kind} state=${state} title=${mark.title?.(r)} label=${mark.label?.(r)}
      onStep=${() => mark.step(r)} />`}</td>`;
  };
  // ↑/↓ between the rows of this list (and its headers); at its ends, in a window, ``windowKeys`` goes on (to the panel
  // bar, to the next list); elsewhere the keys stop here (they would else move the tree)
  const go = (to) => { to?.focus({ preventScroll: true }); to?.scrollIntoView({ block: "nearest" }); };
  const table = useRef(null);
  const arrows = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return false;
    const list = [...(table.current?.querySelectorAll("tbody [data-nav]") || [])];
    const at = list.indexOf(e.currentTarget);
    const next = list[at + (e.key === "ArrowDown" ? 1 : -1)];
    if (!next && e.currentTarget.closest(".info-body")) return false;
    e.preventDefault(); e.stopPropagation();
    go(next);
    return true;
  };
  const headerOf = (tr) => { let h = tr.previousElementSibling; while (h && !h.matches("tr.list-section")) h = h.previousElementSibling; return h; };
  const typing = (e) => e.target !== e.currentTarget && e.target.closest("input, textarea, select, [contenteditable]");
  const sectionKeys = (section) => (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e) || arrows(e)) return;
    const used = () => { e.preventDefault(); e.stopPropagation(); };
    const open = !folded(section);
    if (e.key === "ArrowRight") {
      used();
      if (!open) fold(section);
      else { const next = e.currentTarget.nextElementSibling; if (next?.matches("[data-nav]:not(.list-section)")) go(next); }
    } else if (e.key === "ArrowLeft") { used(); if (open) fold(section); }
    else if (e.key === " " || e.key === "Enter") { used(); fold(section); }
    else if (e.key === "x" && mark?.setAll) {
      used();
      const own = marked(section.items);
      if (own.length) mark.setAll(own, tickOf(own, stateOf) !== "on");
    }
  };
  const keys = (r) => (e) => {
    const inTab = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter";  // Ctrl/⌘+Enter: in a new tab
    if (((e.ctrlKey || e.metaKey || e.altKey) && !inTab) || typing(e)) return;
    if (arrows(e)) return;
    const used = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === " " && onOpen) { used(); onOpen(r, e); }
    else if (e.key === "i" && onInfo && hasInfo(r)) { used(); onInfo(r, e); }
    else if (e.key === "Enter" && onUse) { used(); onUse(r, inTab); }
    else if (e.key === "x" && mark && stateOf(r) !== null) { used(); mark.step(r); }
    else if (groups && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { used(); if (e.key === "ArrowLeft") go(headerOf(e.currentTarget)); }
  };
  const hint = rowTip ?? rowHint(!!onOpen, !!onUse);
  const chipsOf = (r) => html`${firstColumn.chip?.(r)}${chips.map((c) => html`<${Fragment} key=${c.key}>${c.cell ? c.cell(r) : c.value(r)}<//>`)}`;
  const plainRow = (r) => {
    const k = rowKey(r);
    const on = selectable && chosenKey !== null && chosenKey !== undefined && k === chosenKey;
    return html`<${Fragment} key=${k}>
      <tr data-nav tabindex="-1" class=${`exchange ${on ? "selected" : ""} ${rowClass?.(r) || ""}`} ...${drag?.(r) || {}} ...${rowProps?.(r) || {}}
        onKeyDown=${keys(r)} onClick=${() => select(r)}
        onContextMenu=${onOpen ? (e) => { e.preventDefault(); e.stopPropagation(); onOpen(r, e); } : undefined}
        ...${dblUse(onUse && ((inTab) => onUse(r, inTab)))}>
        ${mark && rowMark(r)}
        <${NameCell} content=${firstColumn.cell ? firstColumn.cell(r) : firstColumn.value(r)} chip=${chipsOf(r)} title=${firstColumn.tip?.(r)} hint=${hint}
          onInfo=${onInfo && hasInfo(r) ? (e) => onInfo(r, e) : null} />
        ${rest.map((c) => listCell(c, r))}
      </tr>
      ${below?.(r, on)}
    <//>`;
  };
  const row = (r) => (renderRow ? renderRow(r) : plainRow(r));
  // the cells of a section's header under the columns shown: { [column key]: a cell } (or the cells as they are)
  const sectionCells = (cells) => (!cells || Array.isArray(cells) || "props" in cells ? cells
    : rest.map((c) => (cells[c.key] ? html`<${Fragment} key=${c.key}>${cells[c.key]}<//>` : html`<td key=${c.key}></td>`)));
  const header = (section) => {
    const open = !folded(section);
    const n = section.items.length;
    return html`
      <tr key=${`s:${section.key}`} class=${`list-section ${section.className || ""}`} data-nav data-section=${section.key} tabindex="-1" aria-expanded=${open}
        ...${section.props || {}} onKeyDown=${sectionKeys(section)} onClick=${() => fold(section)}>
        ${mark && html`<td class="mark-cell">${tickAll(section.items, typeof section.label === "string" ? section.label : section.key)}</td>`}
        <td colspan=${section.cells ? 1 : columns.length}><span class="section-head">
          <span class="section-title">${section.label}</span><${Chevron} open=${open} />
          ${!open && html`<span class="muted section-count">${section.count ?? `${n} ${noun}${n === 1 ? "" : "s"}`}</span>`}
          ${section.actions && html`<span class="section-actions" onClick=${(e) => e.stopPropagation()} onKeyDown=${(e) => e.stopPropagation()}>${section.actions}</span>`}
        </span></td>
        ${sectionCells(section.cells)}
      </tr>`;
  };
  const showFilter = (filter ?? rows.length > 8) || (filter !== false && filters.conditions.length > 1);
  const clear = () => { update(listQuery()); setConditionsOpen(false); };
  // In the filter box: ↓ goes to the first row; Enter does not send the form the list is in; Esc empties it
  const filterKeys = (e) => {
    if (e.key === "Escape" && typed) { e.stopPropagation(); setText(""); }
    else if (e.key === "Enter") e.preventDefault();
    else if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); go(table.current?.querySelector("tbody [data-nav]")); }
  };
  // Its button: shows the conditions (the first time, with one on a column), or hides them (they still filter)
  const toggleConditions = () => {
    if (!conditionsOpen && filters.conditions.length < 2) update({ ...filters, conditions: [...(filters.conditions.length ? filters.conditions : listQuery().conditions), schema.next()] });
    setConditionsOpen(!conditionsOpen);
  };
  const headerTitle = (c) => `${c.title ? `${c.title}. ` : ""}${c.sort === false ? "" : "Click: sort. "}${options.length ? "Right-click: choose the columns." : ""}`.trim();
  const headerMenu = (e) => { if (!options.length) return; e.preventDefault(); setColumnMenu({ x: e.clientX, y: e.clientY }); };
  const chosen = options.filter((c) => columnShown(choice, c)).map((c) => c.key);
  return html`
    <div class=${`list-view ${className}`}>
      ${(showFilter || tools) && html`<div class="list-tools">
        ${showFilter && html`<span class="list-filter-box">
          <input class="list-filter" type="search" placeholder=${filterLabel} value=${typed} aria-label="Filter the list"
            onInput=${(e) => setText(e.target.value)} onKeyDown=${filterKeys} />
          <button type="button" class=${`list-conditions-toggle ${conditionsOpen ? "on" : ""}`} aria-expanded=${conditionsOpen}
            title=${`Conditions on the columns (a column, an operator, a value), as in the search${extra && !conditionsOpen ? `: ${extra} in use` : ""}`}
            onClick=${toggleConditions}>${conditionsOpen ? "Conditions ▴" : extra ? `Conditions · ${extra}` : "+ condition"}</button></span>`}
        ${tools}</div>`}
      ${showFilter && conditionsOpen && html`<div class="list-conditions"
          onKeyDown=${(e) => { if (e.key === "Enter" && e.target.matches("input")) e.preventDefault(); }}>
        <${QueryBuilder} query=${filters} setQuery=${update} fields=${[ANY_TEXT, ...fields.map((c) => c.key)]} schema=${schema} source=${source} /></div>`}
      ${rows.length === 0 && !groups?.length ? (empty && html`<p class="list-empty">${empty}</p>`) : html`
        <div class="list-body">
        <table ref=${table} class=${`plist ${groups ? "sectioned" : ""} ${mark ? "marked" : ""}`}
          style=${{ minWidth: `${rest.reduce((n, c) => n + (c.width ?? LIST_WIDTHS[c.kind] ?? 110), 0) + nameWidth + (mark ? 26 : 0)}px` }}>
          <colgroup>${mark && html`<col class="mark-cell" style=${{ width: "26px" }} />`}<col />${rest.map((c) => html`<col key=${c.key} style=${{ width: `${c.width ?? LIST_WIDTHS[c.kind] ?? 110}px` }} />`)}</colgroup>
          <thead onContextMenu=${headerMenu}>
            <tr>${mark && html`<th class="mark-cell">${!groups && tickAll(shown, "the rows shown")}</th>`}${columns.map((c) => html`
              <th key=${c.key} class=${`${c === firstColumn ? "name" : c.kind || "text"} ${sort.key === c.key ? "sorted" : ""}`}
                title=${headerTitle(c) || undefined} onClick=${() => click(c)}>
                ${c.label}${sort.key === c.key ? (sort.desc ? " ↓" : " ↑") : ""}</th>`)}</tr>
          </thead>
          <${ListColumnsContext.Provider} value=${columns}>
          <tbody>
            ${top.map(row)}
            ${drawn.map(({ section, lead, note, r }) => (section ? header(section)
              : lead ? html`<tr key=${`l:${lead.key}`} class="section-lead"><td colspan=${width}>${lead.lead}</td></tr>`
              : note ? html`<tr key=${`m:${note.key}`} class="more"><td colspan=${width}>${note.more}</td></tr>` : row(r)))}
          </tbody>
          <//>
          ${foot && html`<tfoot>${typeof foot === "function" ? foot(columns) : foot}</tfoot>`}
        </table>
        ${shown.length === 0 && rows.length > 0 && html`<p class="list-empty">No ${noun} matching the filter · <button type="button" class="link" onClick=${clear}>clear it</button></p>`}
        ${shown.length > 0 && filtered && html`<p class="list-note">${shown.length} of ${rows.length - top.length} shown · <button type="button" class="link" onClick=${clear}>clear the filter</button></p>`}
        ${hidden && html`<p class="list-note"><button type="button" class="link" onClick=${() => setAll(true)}>Show all ${shown.length}</button></p>`}
        </div>`}
      ${more && html`<p class="list-note">${more}</p>`}
      ${columnMenu && html`<${PagePortal}>
        <${ColumnMenu} at=${columnMenu} columns=${chosen} options=${options.map((c) => ({ id: c.key, label: columnName(c), hint: c.title }))}
          onChange=${(keys) => choose(chooseColumns(choice, options, keys))} onClose=${() => setColumnMenu(null)}
          onReset=${choice.shown.length || choice.hidden?.length !== 0 ? () => choose(NO_CHOICE) : null} />
      <//>`}
    </div>`;
}

// The panels of a flow (window and tab): ``shown`` is the panel; ``onActivity(index, e)``: a process opened (its window),
// ``onExchange(flow, activity)``: its exchange of this flow (the (i) of an emitter); ``onFlow(index)``: another flow of
// the same substance; ``onModel(method, e)``: the impact model window of a method that characterises it (the cycle process →
// flow → model → flow…)
function FlowPanels({ info, shown, method, methods, scope, scoped, onActivity, onExchange, onFlow, onModel, body }) {
  const use = useContext(TabUseContext);  // a double-click (Enter) on a row
  const [all, setAll] = useState(false);
  const root = scoped && scope ? `&root=${scope.index}&amount=${scope.amount ?? 1}` : "";
  const index = info.index;
  const emitters = useGet(`/api/flow/${index}/emitters?limit=${all ? 2000 : 50}${root}`, shown === "emitters");
  const same = useGet(`/api/flow/${index}/same-substance?method=${method}`, shown === "same");
  useEffect(() => setAll(false), [index]);
  const u = unit(info.unit);
  const error = emitters.error || same.error;
  const d = info.description || {};
  const parts = info.name_parts || { substance: info.name, qualifiers: [] };
  const inChain = scoped && scope;
  return html`
    <div class="info-body" ref=${body}>
      ${error && html`<div class="error">${error}</div>`}
      ${shown === "factors" && html`
        <section>
          <${ListView} key=${`factors-${index}`} columnsKey="flowFactorColumns" noun="model" empty="No method of this model characterises this flow."
            rows=${info.factors.map((f) => ({ ...f, label: methodTitle(methods[f.method]), unit: `${methods[f.method].unit} / ${u}` }))}
            rowKey=${(f) => f.method} rowClass=${(f) => (f.method === method ? "current" : "")}
            onOpen=${onModel ? (f, e) => onModel(f.method, e) : null} onUse=${use && ((f, inTab) => use.model(f.method, inTab))}
            columns=${[
              { key: "method", label: "Model", title: "The impact categories of the methods of this database that characterise the flow: open one for all its flows",
                value: (f) => f.label, tip: (f) => `${methods[f.method].name.join(" | ")} [${methods[f.method].unit}]: its impact model window` },
              { key: "cf", label: "Factor", kind: "num", value: (f) => f.cf },
              { key: "unit", label: "Unit", kind: "unit", width: 150, value: (f) => f.unit },
            ]} />
        </section>`}
      ${shown === "emitters" && html`
        <section>
          ${!emitters.data ? html`<${EmptyState} busy>Reading the exchanges…<//>` : html`
            <${ListView} key=${`emitters-${index}`} columnsKey="emittersColumns" noun="process" empty="No process of the database has an exchange of this flow."
              rows=${emitters.data.emitters} rowKey=${(p) => p.index} drag=${(p) => dragProcess(p.index)}
              onOpen=${(p, e) => onActivity(p.index, e)} onInfo=${onExchange ? (p, e) => onExchange(index, p, e) : null}
              onUse=${use && ((p, inTab) => use.process(p.index, inTab))}
              columns=${[
                { key: "name", label: "Process", value: (p) => p.name, chip: (p) => html`<span class="loc-chip">${p.location}</span>`,
                  tip: (p) => `${p.reference_product} | ${p.name} | ${p.location}` },
                { key: "per_unit", label: "Per unit", kind: "num", format: fmtAmount, title: "Amount per unit of the process's product, as in its dataset", value: (p) => p.per_unit },
                { key: "unit", label: "Unit", kind: "unit", value: (p) => `${u}/${unit(p.unit)}` },
                ...(inChain ? [
                  { key: "amount", label: "In chain", kind: "num", format: fmtAmount, title: `In the product system of ${scope.name} (B·s)`, value: (p) => p.amount || null },
                  { key: "chain_unit", label: "Unit", kind: "unit", value: (p) => (p.amount ? u : "") },
                  { key: "share", label: "Share", kind: "share", title: "Share of the amount in the product system", value: (p) => p.share || null },
                ] : []),
              ]}
              more=${emitters.data.count > emitters.data.emitters.length && !all
                && html`<button class="link" onClick=${() => setAll(true)}>Show all ${emitters.data.count}</button>`} />`}
        </section>`}
      ${shown === "same" && html`
        <section>
          ${!same.data ? html`<${EmptyState} busy>…<//>` : html`
            <p class="muted">${info.name} in each compartment of the model, with its factor in ${methodLabel(methods[method])}: a factor in one
              and none in another often means a method that does not cover a compartment.</p>
            <${ListView} key=${`same-${index}`} columnsKey="sameSubstanceColumns" noun="flow" rows=${same.data.flows} rowKey=${(f) => f.flow} rowClass=${(f) => (f.current ? "current" : "")}
              onOpen=${(f, e) => !f.current && onFlow(f.flow, e)} onUse=${use && ((f, inTab) => use.flow({ flow: f.flow }, inTab))}
              columns=${[
                { key: "compartment", label: "Compartment", value: (f) => f.compartment || "–",
                  chip: (f) => (f.current ? html`<span class="muted">this flow</span>` : "") },
                { key: "emitters", label: "Processes", kind: "num", format: String, title: "Processes with an exchange of it", value: (f) => f.emitters },
                { key: "cf", label: "Factor", kind: "num", value: (f) => (f.cfs[0] === 0 ? null : f.cfs[0]),
                  cell: (f) => (f.cfs[0] === 0 ? html`<span class="muted">none</span>` : fmt(f.cfs[0])) },
                { key: "unit", label: "Unit", kind: "unit", width: 150, value: (f) => (f.cfs[0] === 0 ? "" : `${methods[method].unit} / ${u}`) },
              ]} />`}
        </section>`}
      ${shown === "metadata" && html`
        <section>
          <table class="kv">
            <tr><th>Name</th><td>${info.name}</td></tr>
            <tr><th>Substance</th><td>${parts.substance}${parts.qualifiers.length > 0 && html` <span class="muted">· ${parts.qualifiers.join(", ")}</span>`}
              <span class="muted" title="Read from the structure of the name: the substance, then its qualifiers"> (from the name)</span></td></tr>
            ${d.cas && html`<tr><th>CAS number</th><td class="mono">${d.cas}</td></tr>`}
            ${d.formula && html`<tr><th>Formula</th><td class="mono">${d.formula}</td></tr>`}
            ${d.synonyms && html`<tr><th>Synonyms</th><td>${d.synonyms.join("; ")}</td></tr>`}
            <tr><th>Compartment</th><td>${info.compartment || "–"}</td></tr>
            <tr><th>Subcompartment</th><td>${info.subcompartment || "–"}</td></tr>
            <tr><th>Location</th><td>${info.location || html`<span class="muted">none (the flow carries no location)</span>`}</td></tr>
            <tr><th>Unit</th><td>${info.unit}</td></tr>
            <tr><th>Type</th><td>${info.resource ? "Resource (from nature)" : "Emission (to nature)"}</td></tr>
            ${d.comment && html`<tr><th>Comment</th><td>${d.comment}</td></tr>`}
            ${info.id && html`<tr><th>Database id</th><td class="mono">${info.id}</td></tr>`}
          </table>
          ${!d.cas && !d.synonyms && html`<p class="text muted">No CAS number or synonym: the biosphere record has none, or the model was
            built before they were kept and is not opened from its Brightway project (rebuild it, or open it from <i>Projects</i>).</p>`}
        </section>`}
    </div>`;
}

// The flow window (Space on a flow; no exchange data: that is i), floating or ``docked`` (a flow tab, ``FlowTab``,
// which keeps its flow and panel: ``current`` / ``setCurrent``, ``panel`` / ``setPanel``). ``target.flows``: several
// flows of one substance (compartment chips). Floating, it docks: *Open in new tab*, Ctrl/⌘+Enter, or dragged by its
// header to a tab bar or the edge of a pane (``onOpenTab``). Its panels open: a process (``onOpen(index, e)``), an
// exchange (``onExchange(target, e)``), an impact model (``onModel(method, e)``), another flow of the same substance
// (``onFlow(index, e)``; by default it replaces this one, in place). ``onInfo(info)``: the flow, once read.
function FlowWindow({ target, win, docked, current: keptFlow, setCurrent: setKeptFlow, panel, setPanel, onInfo, method, methods, chartMethods, scope,
  onClose, onOpen, onExchange, onModel, onFlow, onOpenTab, onBack }) {
  const [ownFlow, setOwnFlow] = useState(target.flow);
  const [ownPanel, setOwnPanel] = useState(target.tab || null);
  const [current, setCurrent] = setKeptFlow ? [keptFlow, setKeptFlow] : [ownFlow, setOwnFlow];
  const [tab, setTab] = setPanel ? [panel, setPanel] : [ownPanel, setOwnPanel];
  const scoped = !!scope;  // opened from a process tab: its panels are in that product system
  useEffect(() => { setOwnFlow(target.flow); setOwnPanel(target.tab || null); }, [target.flow, target.x, target.y]);
  const { info, error } = useFlowInfo(current, method);
  useEffect(() => { if (info) onInfo?.(info); }, [info]);
  const tabs = flowPanelsOf(info);
  const shown = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id;
  const body = useRef(null);
  const asTab = !docked && info && onOpenTab ? (place) => {
    onOpenTab({ flow: current, name: info.name, place: info.place, unit: info.unit, resource: info.resource, scope: scoped ? scope : null }, place);
    onClose();
  } : null;
  // Docked: ↑ on the first row goes back to the active panel of its panel bar, and nothing closes it
  const keys = windowKeys({ tabs, shown, setTab, body, onClose: docked ? () => {} : onClose,
    toTabs: docked ? () => body.current?.closest(".window")?.querySelector(".panel-bar button.active")?.focus() : undefined });
  return html`
    <${Window} docked=${docked} target=${target} win=${win} label="Flow" className="flow-window" width=${720} onClose=${onClose} onBack=${onBack}
      onDock=${asTab}
      menu=${asTab ? [{ label: "Open in new tab", title: "Open the flow in a new tab (or drag the window by its header to a tab bar or the edge of a pane)", run: () => asTab() }] : []}
      onKeyDown=${(e) => {
        // Ctrl/⌘+Enter: the flow in a new tab
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && asTab) { e.preventDefault(); e.stopPropagation(); asTab(); return; }
        keys(e);
      }}
      head=${{ ...flowHead(info), extra: target.flows?.length > 1 && html`
        <div class="flow-compartments" role="group" aria-label="Compartment">${target.flows.map((f, i) => html`
          <button class=${`chip ${f === current ? "active" : ""}`} onClick=${() => setCurrent(f)}>${target.labels?.[i] || `flow ${i + 1}`}</button>`)}</div>` }}>
      ${error && html`<div class="error">${error}</div>`}
      ${info && html`
        <${PanelBar} panels=${tabs} current=${shown} setCurrent=${setTab} label="Panels of the flow" />
        <${FlowPanels} info=${info} shown=${shown} method=${method} methods=${methods} chartMethods=${chartMethods} scope=${scope} scoped=${scoped}
          onActivity=${onOpen} onFlow=${onFlow || setCurrent} onModel=${onModel} body=${body}
          onExchange=${(f, p, e) => onExchange({ flow: f, activities: [p.index], exchange: true }, e)} />`}
    <//>`;
}

// ---------------------------------------------------------------- impact model window (EF roadmap, phase 4)
// Words: an LCIA **method** (EF v3.1) groups **models**, its impact categories (climate change…); in the code a model is
// a ``method`` (an index of ``info.methods``) and its window ``ModelWindow``.
// The icon of a model seen from its flows (a ranked list): its window, and the button that opens it
function ModelIcon() {
  return html`<svg class="category-icon" width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
    <rect x="1" y="2" width="14" height="2.4" rx="1" /><rect x="1" y="6.8" width="10" height="2.4" rx="1" /><rect x="1" y="11.6" width="5.5" height="2.4" rx="1" /></svg>`;
}
const CATEGORY_LIMIT = 300;  // rows drawn before "Show all"
// The other methods, for *Compare with*: those of the same category name first (the same impact in another family or
// version), then the others by family
function compareChoices(methods, method) {
  const category = methodPath(methods[method]).category.toLowerCase();
  const same = [], families = new Map();
  methods.forEach((m, i) => {
    if (i === method) return;
    if (category && methodPath(m).category.toLowerCase() === category) same.push(i);
    else families.set(familyKey(m), [...(families.get(familyKey(m)) || []), i]);
  });
  return { same, families: [...families] };
}

// How the rows of the impact model window can be arranged: each flow keeps its row; sections gather the flows of a substance,
// a compartment or a location under a header, in the order of their first (largest) flow; *no location* last
const CATEGORY_ORGANIZE = [
  ["", "Factor", "One list, the largest relative factor first"],
  ["name", "Substance", "A section per substance: its flows in each compartment"],
  ["top", "Compartment", "A section per compartment (air, water, soil, natural resource…)"],
  ["sub", "Subcompartment", "A section per compartment and subcompartment"],
  ["location", "Location", "A section per location of the flows (regionalised flows, as LC-IMPACT or IMPACT World+ make); the flows without one under \"no location\", last"],
];
function organizeFlows(items, by) {
  if (!by) return null;
  const key = (it) => (by === "name" ? `${it.name}\u0000${it.unit}` : by === "top" ? it.top || "" : by === "location" ? it.location || ""
    : `${it.top || ""}\u0000${it.sub || ""}`);
  const label = (it) => (by === "name" ? it.name : by === "top" ? it.top || "(unspecified)" : by === "location" ? it.location || "no location"
    : [it.top, it.sub || "unspecified"].filter(Boolean).join(" · "));
  const sections = new Map();
  for (const it of items) {
    const k = key(it);
    if (!sections.has(k)) sections.set(k, { key: k, label: label(it), unit: it.unit, items: [] });
    sections.get(k).items.push(it);
  }
  const list = [...sections.values()];
  return by === "location" ? [...list.filter((s) => s.key), ...list.filter((s) => !s.key)] : list;
}

// The factors of the method(s) of the impact model window on flows that are not in the model (dropped by the calculation,
// recorded when the model is built): folded under the table, each with what the model has under that name
function UnlinkedFlows({ unlinked, both, a, b, open, setOpen, words }) {
  const sides = [["a", a], ...(both && unlinked.b ? [["b", b]] : [])];
  const rows = sides.flatMap(([k, m]) => unlinked[k].items.map((it) => ({ ...it, side: k, m })))
    .filter((it) => words.every((w) => `${it.name} ${it.compartment}`.toLowerCase().includes(w)));
  const count = (k) => unlinked[k].count;
  const summary = sides.map(([k]) => `${both ? `${k === "a" ? "ref." : "comp."} ` : ""}${count(k)}`).join(" · ");
  const match = (it) => (it.match_kind === "same" ? html`<span title="A flow of the model has the same name and compartments (another biosphere version?)">same flow</span>`
    : it.match_kind === "name" ? html`<span title=${`A flow of the model has the same name: ${it.match.name} (${it.match.compartment})`}>same name · <span class="muted">${it.match.compartment}</span></span>`
    : html`<span class="muted">–</span>`);
  return html`
    <${Fold} className="model-unlinked" title="Unlinked flows" shown=${open} setShown=${setOpen} count=${summary}
      tip="Factors of the impact model on flows that no process of the database exchanges: the calculation drops them">
        <${ListView} columnsKey="unlinkedColumns" noun="factor" filter=${false} rows=${rows} rowKey=${(it) => `${it.side}:${it.name}:${it.compartment}`}
          empty="No factor on a flow outside the model."
          columns=${[
            { key: "name", label: "Flow", value: (it) => `${it.name} ${it.compartment}`,
              cell: (it) => html`${both && html`<span class=${`role-tag ${it.side === "a" ? "ref" : "comp"}`}>${it.side === "a" ? "ref." : "comp."}</span> `}${it.name} <span class="muted">${it.compartment}</span>` },
            { key: "cf", label: "Factor", kind: "num", value: (it) => it.cf },
            { key: "unit", label: "Unit", kind: "unit", width: 150, value: (it) => `${it.m.unit} / ${unit(it.unit)}` },
            { key: "match", label: "In the model", width: 170, title: "What the model has under that name", value: (it) => it.match_kind || "", cell: match },
          ]} />
        ${sides.some(([k]) => count(k) > unlinked[k].items.length) && html`<p class="note">The largest ${unlinked.a.items.length} of each method.</p>`}
    <//>`;
}

// The **impact model window**: a model (an impact category of an LCIA method, e.g. the climate change of EF v3.1) seen from its
// elementary flows, in the whole database: the flows of the model that it characterises, their factor, the factor
// relative to the largest one of the same unit and how many processes emit them directly. *Organize by* arranges them in
// sections (substance, compartment, location). *Compare with* lines it up with another method (the factors of both,
// their ratio, the flows only one of them characterises). A flow's right-click (Space): its window (``onFlow(target,
// event)``); its double-click (Enter): its flow tab (``TabUseContext``). Drawn in its window (``ModelWindow``, floating
// or docked in a model tab): ``frame({ head, menu, body, state, children })`` draws the window around it (``body``: the ref of the scrolling list, for the keys; ``state``:
// { method, compare, organize }, what a tab keeps). ``initial``: { compare, organize } it starts with; ``onState``: they
// changed. Not in the product system of the process of the tab, for now: a pinned window would follow the focus of the tab.
function ModelView({ info, method, initial = {}, onState, onFlow, frame }) {
  const use = useContext(TabUseContext);  // a double-click (Enter) on a flow
  const methods = info.methods;
  const [compare, setCompare] = useState(initial.compare ?? null);
  const [organize, setOrganize] = useState(initial.organize || "");
  const [filter, setFilter] = useState("");
  const [outside, setOutside] = useState(false);  // the factors on flows not in the model, unfolded
  const opened = useRef(method);
  useEffect(() => { if (opened.current !== method) { opened.current = method; setCompare(initial.compare ?? null); } }, [method]);
  useEffect(() => { onState?.({ compare, organize }); }, [compare, organize]);
  const { data, error } = useRequest("/api/category", { method, ...(compare !== null ? { compare } : {}) });
  const body = useRef(null);
  const both = !!data && data.compare !== null && data.compare !== undefined;
  const a = methods[method], b = both ? methods[data.compare] : null;
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const items = data ? data.items : [];
  // Organize by location: models built before the flows kept their location cannot (the option is hidden)
  const located = !!data?.locations;
  const by = organize === "location" && !located ? "" : organize;
  // its window shows its factor in this model, not in the method of the tab
  const flowTarget = (it) => ({ flow: it.flows[0], flows: it.flows, labels: it.compartments, method });
  const choices = useMemo(() => compareChoices(methods, method), [methods, method]);
  const shownItems = items.filter((it) => words.every((w) => `${it.name} ${it.compartment} ${it.location || ""}`.toLowerCase().includes(w)));
  const csv = () => downloadCsv(`model-${methodLabel(a).replace(/[^\w-]+/g, "_")}.csv`,
    ["name", "compartment", ...(located ? ["location"] : []), "unit", both ? "factor_ref" : "factor", ...(both ? ["factor_comp", "ratio_comp_ref"] : ["relative"]), "emitters"],
    shownItems.map((it) => [it.name, it.compartment, ...(located ? [it.location ?? ""] : []), it.unit, it.a.max, ...(both ? [it.b.max, it.ratio ?? ""] : [it.a.rel]), it.emitters]),
    [`# ${both ? `ref.: ${methodTitle(a)} (${a.unit}); comp.: ${methodTitle(b)} (${b.unit})` : `${methodTitle(a)} (${a.unit})`}`, "# whole database"]);
  // in a section, the row says what the header does not
  const flowLabel = (it) => (by === "name" ? html`${it.compartment}`
    : by === "top" ? html`${it.name} <span class="muted">${it.sub || ""}</span>`
    : by === "sub" ? html`${it.name}`
    : html`${it.name} <span class="muted">${it.compartment}</span>`);
  const range = (list, k) => {
    const v = list.map((it) => it[k].max).filter((x) => x);
    if (!v.length) return "–";
    const lo = Math.min(...v), hi = Math.max(...v);
    return lo === hi ? fmt(hi) : `${fmt(lo)} … ${fmt(hi)}`;
  };
  // ref.: the method of the window (its title); comp.: the one chosen in *Compare with*. Each name shows once, where it
  // was chosen; their units show beside them and under the factor columns, flagged when they differ
  const picked = compare !== null ? methods[compare] : null;
  const otherUnit = !!picked && picked.unit !== a.unit;
  const unitHead = (m, differs = false) => html`<span class=${`col-unit ${differs ? "differs" : ""}`}>${m.unit}</span>`;
  const columns = [
    { key: "flow", label: by === "name" ? "Substance / compartment" : by ? "Section / flow" : "Flow", value: (it) => `${it.name} ${it.compartment}`,
      cell: flowLabel, chip: (it) => (it.location && by !== "location" ? html`<span class="loc-chip" title="Location of the flow">${it.location}</span>` : "") },
    ...(both ? [
      { key: "ref", label: html`ref.${unitHead(a)}`, kind: "num", title: `${methodTitle(a)} (${a.unit})`, value: (it) => (it.only === "b" ? null : it.a.max) },
      { key: "comp", label: html`comp.${unitHead(b, b.unit !== a.unit)}`, kind: "num", title: `${methodTitle(b)} (${b.unit})`, value: (it) => (it.only === "a" ? null : it.b.max) },
      { key: "ratio", label: html`comp. / ref.${b.unit !== a.unit && html`<span class="col-unit differs">${b.unit} / ${a.unit}</span>`}`, kind: "num",
        title: "The factor of comp. over that of ref.", value: (it) => (it.only ? null : it.ratio),
        cell: (it) => (it.only ? html`<span class=${`chip only only-${it.only}`}>only ${it.only === "a" ? "ref." : "comp."}</span>` : it.ratio !== null ? fmt(it.ratio) : "") },
      { key: "unit", label: "Per", kind: "unit", width: 80, title: "The factors are per unit of the flow", value: (it) => `/ ${unit(it.unit)}` },
    ] : [
      { key: "factor", label: "Factor", kind: "num", title: `${methodTitle(a)} (${a.unit})`, value: (it) => it.a.max },
      { key: "unit", label: "Unit", kind: "unit", width: 150, value: (it) => `${a.unit} / ${unit(it.unit)}` },
      { key: "rel", label: "Relative", kind: "share", title: "Relative to the largest factor of the same unit", value: (it) => it.a.rel },
    ]),
    { key: "emitters", label: "Emitters", kind: "num", format: String, width: 76, title: "Processes emitting it directly, in the whole database", value: (it) => it.emitters },
  ];
  // a substance's header: the range of its factors under the factor columns
  const sectionCells = (s) => (by !== "name" ? null : both
    ? { ref: html`<td class="num">${range(s.items, "a")}</td>`, comp: html`<td class="num">${range(s.items, "b")}</td>`, unit: html`<td class="unit">/ ${unit(s.unit)}</td>` }
    : { factor: html`<td class="num">${range(s.items, "a")}</td>`, unit: html`<td class="unit">${a.unit} / ${unit(s.unit)}</td>` });
  const head = {
    mark: html`<span class="kind-mark model" title="Impact model: one indicator of an impact method, seen from its elementary flows"><${ModelIcon} /></span>`,
    name: html`${methodLabel(a)}${picked && html` <span class="role-tag ref" title="The reference: the impact model of this window">ref.</span>`}`,
    subtitle: `Model · ${familyKey(a)} · ${a.unit}` };
  return frame({ head, body, state: { method, compare, organize },
    menu: [{ label: "Export CSV", run: csv, title: "The rows of the table (all of them, filtered)" }],
    children: html`
      <div class="model-controls">
        <div class="view-group" role="group" aria-label="Organize by">
          <span class="view-group-label">Organize by</span>
          <span class="segmented">
            ${CATEGORY_ORGANIZE.filter(([k]) => k !== "location" || located).map(([k, label, hint]) => html`
              <button class=${by === k ? "primary" : ""} aria-pressed=${by === k} title=${hint} onClick=${() => setOrganize(k)}>${label}</button>`)}
          </span>
          ${data && !located && html`<span class="muted hint-rebuild" title="This model was built before the flows kept their location: build it again for Organize by location">Location: rebuild to see locations</span>`}
        </div>
        <label class="view-group compare-with">
          ${picked && html`<span class="role-tag comp" title="The method compared with the reference">comp.</span>`}
          <span class="view-group-label">Compare with</span>
          <select value=${compare ?? ""} onChange=${(e) => setCompare(e.target.value === "" ? null : Number(e.target.value))} aria-label="Compare with another method">
            <option value="">—</option>
            ${choices.same.length > 0 && html`<optgroup label=${`Same category: ${methodPath(a).category}`}>
              ${choices.same.map((i) => html`<option value=${i}>${methods[i].name.join(" | ")}</option>`)}</optgroup>`}
            ${choices.families.map(([family, list]) => html`<optgroup label=${family}>
              ${list.map((i) => html`<option value=${i}>${methodPath(methods[i]).rest.slice(1).join(" | ") || family}</option>`)}</optgroup>`)}
          </select>
          ${picked && html`<span class=${`model-unit ${otherUnit ? "differs" : ""}`}
            title=${otherUnit ? `Not the unit of the reference (${a.unit}): comp. / ref. mixes units` : "Its unit, the same as the reference's"}>${picked.unit}</span>`}
        </label>
        <${Popover} label="About this table" text=${`The flows of this model that the method characterises, in the whole database. Relative: the factor over the largest of the method among the flows of the same unit. Emitters: the processes emitting (or taking) the flow directly. ${both ? "ref.: the impact model of this window; comp.: the one it is compared with; comp. / ref.: the ratio of their factors (in their units). " : ""}Factors of the method on flows that are not in the model are under the table${data && !data.unlinked ? " once the model is rebuilt (it did not record them)" : ""}. A right-click on a flow (or Space) opens its window, a double-click (or Enter) its flow tab.`} />
      </div>
      ${error && html`<div class="error">${error}</div>`}
      <div class="info-body" ref=${body}>
        ${!data && !error && html`<${EmptyState} busy>Reading the factors…<//>`}
        ${data && html`
          <${ListView} key=${`${method}-${both ? data.compare : ""}-${by}`} columnsKey="modelColumns" noun="flow" filter rows=${items} columns=${columns} limit=${CATEGORY_LIMIT}
            rowKey=${(it) => it.flows[0]} rowClass=${(it) => `${by ? "in-section" : ""} ${it.only ? `only-${it.only}` : ""}`}
            match=${(it) => `${it.name} ${it.compartment} ${it.location || ""}`} query=${filter} setQuery=${setFilter}
            sections=${by ? (rows) => organizeFlows(rows, by).map((s) => ({ ...s, cells: sectionCells(s) })) : null}
            empty="No flow of the model has a factor in this method." onOpen=${(it, e) => onFlow(flowTarget(it), e)}
            onUse=${use && ((it, inTab) => use.flow({ flow: it.flows[0] }, inTab))} />
          ${data.unlinked && html`<${UnlinkedFlows} unlinked=${data.unlinked} both=${both} a=${a} b=${b} open=${outside} setOpen=${setOutside} words=${words} />`}`}
      </div>` });
}

// The **impact model window** (``ModelView`` in a window), floating (the Methods panel: the list icon of a model, or its
// right-click; a model of the flow window's *Factors*) or ``docked`` (a model tab, ``ModelTab``, which keeps its state:
// ``initial``, ``onState``). ``target.category``: the model (``compare``, ``organize``: how it starts). Floating,
// ``onOpenTab(root, place)``: it docks (*Open in new tab*, Ctrl/⌘+Enter, or dragged by its header to a tab bar or the
// edge of a pane), ``root``: { model: { method, compare, organize } }. ``onFlow(target, e)``: a flow of its list.
function ModelWindow({ target, win, docked, info, initial, onState, onClose, onBack, onFlow, onOpenTab }) {
  return html`<${ModelView} info=${info} method=${target.category} initial=${initial || { compare: target.compare, organize: target.organize }}
    onState=${onState} onFlow=${onFlow}
    frame=${({ head, menu, body, state, children }) => {
      const asTab = !docked && onOpenTab ? (place) => { onOpenTab({ model: state }, place); onClose(); } : null;
      const keys = windowKeys({ tabs: [], shown: null, setTab: () => {}, body, onClose: docked ? () => {} : onClose });
      return html`
        <${Window} docked=${docked} target=${target} win=${win} label="Impact model" className="model-window" width=${780} onClose=${onClose} onBack=${onBack}
          onDock=${asTab}
          menu=${[...(asTab ? [{ label: "Open in new tab", title: "Open the impact model in a new tab (or drag the window by its header to a tab bar or the edge of a pane)", run: () => asTab() }] : []), ...menu]}
          onKeyDown=${(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && asTab) { e.preventDefault(); e.stopPropagation(); asTab(); return; }
            keys(e);
          }}
          head=${head}>${children}<//>`;
    }} />`;
}

// i on a flow: its exchange in the dataset of the process emitting it (amount, comment, uncertainty, pedigree,
// formula), one per process (a merged or grouped emitter) and per flow (a substance over several compartments)
const NO_ROWS = new Map();
// An exchange in a floating window of the workspace: of a flow in datasets (``FlowExchangeWindow``), or the input of a
// process in a tree (``ProcessWindow`` with ``target.exchange``, and what the tree gave it: ``target.context``)
function ExchangeWindow({ target, info, method, float }) {
  const common = { target, win: float.win, onClose: float.onClose, onBack: float.onBack };
  if (target.flow !== undefined) return html`<${FlowExchangeWindow} ...${common} method=${method} methods=${info.methods}
      onOpen=${(index) => float.follow({ index, row: null })} onFlow=${float.follow} />`;
  return html`<${ProcessWindow} ...${common} model=${info} method=${method} methodInfo=${info.methods[method]}
      rootImpact=${target.context?.rootImpact ?? 0} onFollow=${float.follow} onOpenTab=${float.openTab} onUseAsRoot=${float.useInTab} />`;
}

function FlowExchangeWindow({ target, win, method, methods, onClose, onOpen, onFlow, onBack }) {
  const flowIds = target.flows?.length ? target.flows : [target.flow];
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const body = useRef(null);
  const activities = (target.activities || []).join(",");
  useEffect(() => {
    let live = true;
    setFound(null);
    Promise.all(flowIds.map((f) => request(`/api/flow/${f}?method=${method}&activities=${activities}`)))
      .then((list) => live && setFound(list)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [flowIds.join(","), activities, method]);
  const first = found?.[0];
  const sections = (found || []).flatMap((f) => f.exchanges.filter((x) => x.amount !== 0 || x.exchanges.length).map((x) => ({ flow: f, ...x })));
  const single = sections.length === 1 ? sections[0] : null;
  return html`
    <${FloatingWindow} target=${target} win=${win} label="Exchange" className="flow-window exchange-window" onClose=${onClose} onBack=${onBack}
      onKeyDown=${windowKeys({ tabs: [], shown: null, setTab: () => {}, body, onClose, exchange: true })}
      head=${{ nameClass: "flow-title", mark: first && html`<${FlowIcon} resource=${first.resource} size=${13} /> `,
        name: single ? html`Exchange of <a href="#" title="The flow (Space)" onClick=${(e) => { e.preventDefault(); onFlow({ flow: single.flow.index }); }}>${single.flow.name}</a>
            in ${single.activity.name} <span class="loc-chip">${single.activity.location}</span>`
          : first ? html`Exchanges of <a href="#" title="The flow (Space)" onClick=${(e) => { e.preventDefault(); onFlow({ flow: first.index, flows: target.flows, labels: target.labels }); }}>${first.name}</a>` : "…",
        subtitle: first && `Exchange · ${single ? single.flow.place || "no compartment" : `${sections.length} exchanges`} · ${unit(first.unit)}` }}>
      ${error && html`<div class="error">${error}</div>`}
      <div class="info-body" ref=${body}>
        ${found && sections.length === 0 && html`<p class="text muted">No exchange of this flow in these datasets.</p>`}
        ${sections.map(({ flow, activity, exchanges, amount }) => html`
          <section key=${`${flow.index}-${activity.index}`}>
            ${!single && html`<h4>${flow.place} in <a href="#" onClick=${(e) => { e.preventDefault(); onOpen(activity.index); }}>${activity.name}</a>
              <span class="loc-chip">${activity.location}</span></h4>`}
            <table class="kv"><tr><th>Amount</th><td>${fmtAmount(exchanges[0]?.amount ?? amount)} ${unit(exchanges[0]?.unit || flow.unit)}
              <span class="muted">${exchanges[0] ? "as recorded in the dataset" : "per operation of the process (matrix)"}</span></td></tr></table>
            ${exchanges.length === 0 ? html`<p class="text muted">${flow.exchanges_available
              ? "No comment or uncertainty recorded for this exchange."
              : flow.exchanges_pending ? "Reading the exchanges of the database (comments, uncertainty)… open it again in a moment."
              : "This model has no exchange metadata — rebuild it to see comments and uncertainty."}</p>`
              : exchanges.map((e) => (hasExchangeMeta(e) ? html`<${ExchangeMeta} e=${e} />` : html`<p class="text muted">No comment or uncertainty recorded for this exchange.</p>`))}
          </section>`)}
      </div>
    <//>`;
}

// The windows of a tab (process or flow): { key, target, history, pinned, rect }. At most one is not pinned: opening a
// window from outside replaces it, and a click outside or Esc closes it. Pinned ones stay open. ``history``: the targets
// visited by following links inside the window (back button / Backspace); opening a window from outside, or closing it,
// starts over. ``rect``: where it was dragged or resized to (null: at the click).
function useWindowStack() {
  const [floating, setFloating] = useState([]);
  const update = (key, change) => setFloating((ps) => ps.map((p) => (p.key === key ? { ...p, ...change(p) } : p)));
  const open = (target) => setFloating((ps) => [...ps.filter((p) => p.pinned), { key: newId("i"), target, history: [], pinned: false, rect: null }]);
  // Without a key: the window that is not pinned
  const close = (key) => setFloating((ps) => ps.filter((p) => (key ? p.key !== key : p.pinned)));
  const pin = (key) => setFloating((ps) => (ps.find((p) => p.key === key)?.pinned
    ? ps.filter((p) => p.pinned || p.key === key).map((p) => (p.key === key ? { ...p, pinned: false } : p))
    : ps.map((p) => (p.key === key ? { ...p, pinned: true } : p))));
  const follow = (key, next) => update(key, (p) => ({ history: [...p.history, p.target], target: { ...next, x: p.target.x, y: p.target.y } }));
  const back = (p) => (p.history.length ? () => update(p.key, (q) => ({ target: q.history[q.history.length - 1], history: q.history.slice(0, -1) })) : null);
  const win = (p) => ({ rect: p.rect, pinned: p.pinned, onPin: () => pin(p.key), onRect: (rect) => update(p.key, () => ({ rect })) });
  // Only the windows ``live(p)`` (the others are closed)
  const keep = (live) => setFloating((ps) => (ps.every(live) ? ps : ps.filter(live)));
  return { floating, update, open, close, pin, follow, back, win, keep };
}


// A flow as a tab: its flow window docked in the pane (no tree). Its state: { flow: { flow, name, place, unit, resource,
// scope, tab } }. It has floating windows of its own, as a process tab: a process, an exchange or a model opened from
// its panels (and the impact model window of the Methods panel while it has the focus), followed from one to the next
// in one history.
function FlowTab({ id, info: model, initial, visible, onSave, onTitle, onOpenTab, float }) {
  const picks = useContext(PicksContext);
  const windows = useContext(WindowsContext);
  // A link of the window: floating, it shows it in place (← comes back); docked, in a floating window
  const openLink = (target) => (float ? float.follow(target) : windows.open(target, id));
  const start = initial?.state?.flow || initial?.flow;
  const [current, setCurrent] = useState(start.flow);
  const [scope] = useState(start.scope || null);
  const scoped = !!start.scope;
  const [tab, setTab] = useState(start.tab || null);
  const [info, setInfo] = useState(null);  // the flow, as its window read it (``onInfo``)
  useEffect(() => {
    if (!info) return;
    const flow = { flow: current, name: info.name, place: info.place, unit: info.unit, resource: info.resource, scope: scoped ? scope : null, tab };
    onSave(id, { flow });
    onTitle(id, { name: info.name, location: info.place, flow: current, resource: info.resource });
  }, [info, scoped, tab]);
  // The Methods panel opens the impact model window of the tab in focus, the Tabs panel the window of the tab's object:
  // a flow tab answers both (the impact model window could not open while a flow tab had the focus)
  MODEL_WINDOW_OPENERS[id] = (category, x, y) => windows.open({ category, x, y }, id);
  WINDOW_OPENERS[id] = (x, y) => windows.open({ flow: current, x, y }, id);
  const at = (e) => ({ x: e?.clientX ?? window.innerWidth / 3, y: e?.clientY ?? 120 });
  const closeOthers = () => windows.closeUnpinned(float?.key);
  // A double-click (Enter) on a row: a flow becomes the flow of this window; a process or a model opens in a new tab
  const use = {
    process: (index) => activityOf(index, picks.method).then((found) => { closeOthers(); onOpenTab(id, found); }).catch(() => {}),
    flow: (target, inTab) => {
      closeOthers();
      if (inTab) onOpenTab(id, { ...target, scope: scoped ? scope : null });
      else if (target.flow !== current) setCurrent(target.flow);
    },
    model: (method) => { closeOthers(); onOpenTab(id, { model: { method } }); },
  };
  return html`
    <${TabUseContext.Provider} value=${use}>
    <div class="tab-view" style=${{ display: visible ? "" : "none" }}>
      <${FlowWindow} docked=${!float} target=${{ flow: start.flow, flows: start.flows, labels: start.labels, ...(float ? float.target : {}) }}
        win=${float?.win} onClose=${float?.onClose} onBack=${float?.onBack} onOpenTab=${float ? (root, place) => float.onDock(place) : undefined}
        current=${current} setCurrent=${setCurrent} panel=${tab} setPanel=${setTab} onInfo=${setInfo}
        method=${start.method ?? picks.method} methods=${model.methods} chartMethods=${picks.chartMethods} scope=${scope}
        onFlow=${(flow, e) => openLink({ flow, ...at(e) })}
        onOpen=${(index, e) => openLink({ index, row: null, ...at(e) })}
        onExchange=${(target, e) => openLink({ ...target, ...at(e) })}
        onModel=${(category, e) => openLink({ category, ...at(e) })} />
    </div>
    <//>`;
}

// The title of a model tab: { name, model } (a method no longer in the database: "Model")
const modelTitle = (info, method) => ({ name: info.methods[method] ? methodTitle(info.methods[method]) : "Model", model: method });

// A model as a tab: its impact model window docked in the pane. Its state: { model: { method, compare, organize } }
// (``method``: an index of ``info.methods``). It has floating windows of its own, as a flow tab: a flow opened from its
// rows opens its window there, then the flow's processes, models… in one history (and the impact model window of the
// Methods panel while it has the focus). Its title: { name, model: method } (the status bar shows "Model · ‹title›").
function ModelTab({ id, info: model, initial, visible, onSave, onTitle, onOpenTab, float }) {
  const picks = useContext(PicksContext);
  const windows = useContext(WindowsContext);
  const openLink = (target) => (float ? float.follow(target) : windows.open(target, id));
  const closeOthers = () => windows.closeUnpinned(float?.key);
  const start = initial?.state?.model || initial?.model;
  const [method, setMethod] = useState(start.method);
  const m = model.methods[method];
  const kept = useRef({ compare: start.compare ?? null, organize: start.organize || "" });
  const save = (shown = method) => onSave(id, { model: { method: shown, ...kept.current } });
  useEffect(() => { if (m) onTitle(id, modelTitle(model, method)); }, [m, picks.nameFormat]);
  // A double-click (Enter) on a row: a model becomes the model of this tab (its *Organize by* kept, no comparison);
  // a process or a flow opens in a new tab
  const use = {
    process: (index) => activityOf(index, picks.method).then((found) => { closeOthers(); onOpenTab(id, found); }).catch(() => {}),
    flow: (target) => { closeOthers(); onOpenTab(id, target); },
    model: (next, inTab) => {
      closeOthers();
      if (inTab) onOpenTab(id, { model: { method: next } });
      else if (next !== method) { kept.current = { ...kept.current, compare: null }; setMethod(next); save(next); }
    },
  };
  MODEL_WINDOW_OPENERS[id] = (category, x, y) => windows.open({ category, x, y }, id);
  const at = (e) => ({ x: e?.clientX ?? window.innerWidth / 3, y: e?.clientY ?? 120 });
  return html`
    <${TabUseContext.Provider} value=${use}>
    <div class="tab-view" style=${{ display: visible ? "" : "none" }}>
      ${!m ? html`<${EmptyState}>This model is not in this database.<//>` : html`
        <${ModelWindow} docked=${!float} target=${{ category: method, ...(float ? float.target : {}) }} info=${model} initial=${kept.current}
          win=${float?.win} onClose=${float?.onClose} onBack=${float?.onBack} onOpenTab=${float ? (root, place) => float.onDock(place) : undefined}
          onState=${(state) => { kept.current = state; save(); }}
          onFlow=${(target, e) => openLink({ ...target, ...at(e) })} />`}
    </div>
    <//>`;
}

// A GET of the server for a component, when ``enabled``: { data, error } (the last answer stays while the next comes)
function useGet(url, enabled = true) {
  const [state, setState] = useState({ data: null, error: null, url: null });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setState((s) => ({ ...s, error: null }));
    request(url).then((data) => live && setState({ data, error: null, url }), (e) => live && setState((s) => ({ ...s, error: e.message })));
    return () => { live = false; };
  }, [url, enabled]);
  return state.url === url ? state : { data: null, error: state.error };
}

// The processes in whose dataset a row (or a bundle's members) is an input: the nearest
// process or merged row above it, past group and others rows
function suppliedTo(row, rowsById) {
  let p = row && rowsById.get(row.parent);
  while (p && (p.kind === "group" || p.kind === "others")) p = rowsById.get(p.parent);
  return p?.kind === "process" && p.meta ? [p.meta] : p?.kind === "merged" ? p.metas || [] : [];
}

// The Exchanges panel of a process window: its exchanges as its dataset records them, in the sections of the process form
// (its products, then DATASET_SECTIONS, in that order) and as compact as the form's tables. The type of an input is read
// as the tree reads it (``flowTypeOf``): from a waste treatment, waste; a substitution or a negative input, an avoided
// product; waste and avoided products are shown positive, as in the form.
const EXCHANGE_SECTIONS = [["product", "Products"], ...DATASET_SECTIONS.map(([key, label]) => [key, label])];
function inputSection(e) {
  if (e.waste) return "waste";
  if (e.type === "substitution") return "avoided";
  if (e.type === "production" || e.type === "generic production") return "product";  // a co-product
  return e.amount < 0 ? "avoided" : "technosphere";
}
const oneLine = (text) => (text || "").replace(/\s+/g, " ").trim();
const pedigreeText = (e) => (e?.pedigree ? PEDIGREE.map(([k]) => e.pedigree[k] ?? "–").join(",") : "");
const pedigreeTip = (e) => (e?.pedigree ? PEDIGREE.map(([k, label]) => `${label} ${e.pedigree[k] ?? "–"}`).join(" · ") : undefined);
// ``onOpen(row, e)``: the window of its process or flow; ``onExchange(row, e)``: its exchange window; ``onUse(row, inTab)``:
// Enter (double-click) on a process or a flow (Ctrl/⌘: in a new tab). Its keys are those of the lists of the windows (``windowKeys``, and in a
// tab the docked window's). Nothing is edited here: Edit mode is the top bar's (the exchange window edits an amount).
// Its columns after the name are chosen as in every list (right-click on the headers), kept in the browser under
// ``exchangeColumns``: the location or compartment after the name (``place``), the amount, the unit, the comment; the
// uncertainty, the pedigree and the formula are hidden at first.
function ProcessExchanges({ index, info, exchanges, onOpen, onExchange, onUse }) {
  const positive = (section, amount) => (section === "waste" || section === "avoided" ? Math.abs(amount) : amount);
  // A process named by the *Name display* (``processNames``: by default its product, the location as the chip); its
  // tooltip gives the activity and the product
  const named = (m) => {
    const n = processNames(m);
    return { name: n.main, place: n.qual, full: [m.name, m.reference_product && m.reference_product !== m.name && `product: ${m.reference_product}`, m.location].filter(Boolean).join(" · ") };
  };
  const p = exchanges.production;
  const rows = [
    ...(p ? [{ key: "production", section: "product", kind: "process", own: true, index, ...named(info),
      amount: p.amount, unit: p.unit ?? info.unit, comment: p.comment, ex: p }] : []),
    ...exchanges.inputs.map((e, i) => ({ key: `p${i}`, section: inputSection(e), kind: "process", index: e.index, ...named(e),
      amount: e.amount, unit: e.unit, comment: e.comment, ex: e })),
    ...exchanges.flows.map((f, i) => {
      const n = flowTitleNames({ name: f.name, place: (f.categories || []).join(", ") });
      return { key: `f${i}`, section: fromNature(f.categories?.[0]) ? "resource" : "emission", kind: "flow", index: f.index,
        name: n.main, place: n.qual, full: [f.name, ...(f.categories || [])].join(" · "), amount: f.amount, unit: f.unit, comment: f.comment, ex: f };
    }),
  ].map((r) => ({ ...r, shown: positive(r.section, r.amount ?? 0) }));
  const sections = (shown) => EXCHANGE_SECTIONS.map(([key, label]) => ({ key, label, items: shown.filter((r) => r.section === key) }))
    .filter((s) => s.items.length);
  if (!exchanges.available) return html`<p class="muted">${exchanges.pending
    ? "Reading the exchanges of the database (comments, uncertainty)… they show here in a moment."
    : "This model has no exchanges recorded: build it again to see them."}</p>`;
  const columns = [
    { key: "name", label: "Exchange", title: "Its process or flow: right-click for its window, double-click to use it in the tab; (i): the exchange (comment, uncertainty, pedigree)",
      value: (r) => r.name, tip: (r) => r.full },
    { key: "place", label: "Location / compartment", kind: "chip", title: "After the name: the location of a process, the compartment of a flow",
      value: (r) => r.place || "", cell: (r) => (!r.place ? "" : r.kind === "flow" ? html` <span class="muted small">${r.place}</span>` : html` <span class="loc-chip">${r.place}</span>`) },
    { key: "amount", label: "Amount", kind: "num", format: fmtAmount, title: "As recorded in the dataset (waste and avoided products positive, as in the process form)", value: (r) => r.shown },
    { key: "unit", label: "Unit", kind: "unit", width: 60, value: (r) => unit(r.unit) },
    { key: "comment", label: "Comment", width: 220, title: "Comment on the exchange, on one line (hover it for all of it; i: the exchange window)",
      value: (r) => oneLine(r.comment), tip: (r) => r.comment?.trim() || undefined },
    { key: "uncertainty", label: "Uncertainty", width: 200, hidden: true, title: "Uncertainty distribution recorded on the exchange", value: (r) => uncertaintyText(r.ex) || "" },
    { key: "pedigree", label: "Pedigree", width: 90, hidden: true, title: "Pedigree scores of the exchange: reliability, completeness, time, geography, technology",
      value: (r) => pedigreeText(r.ex), tip: (r) => pedigreeTip(r.ex) },
    { key: "formula", label: "Formula", width: 140, hidden: true, title: "Formula of the amount, as recorded", value: (r) => r.ex?.formula || "" },
  ];
  return html`
    <${ListView} key=${`dataset-${index}`} noun="exchange" rows=${rows} rowKey=${(r) => r.key} sections=${sections}
      className="exchange-list" empty="The dataset records no exchange." match=${(r) => `${r.name} ${r.full} ${r.comment || ""}`}
      onOpen=${onOpen} onInfo=${onExchange} hasInfo=${(r) => !r.own} onUse=${onUse} columns=${columns} columnsKey="exchangeColumns" />`;
}

// Two windows of a process: the **process window** (Space, right-click: its tree, exchanges, impacts, users,
// alternatives, information) and the **exchange window** of a tree row (i, (i): the amount in this tree and the comment
// and uncertainty of the input, ``target.exchange``). ``onFollow(target)`` opens another in place. ``target.parents``:
// for a process opened from a members window (no row of its own), the processes it is an input of, for its exchange.
// ``docked``: the process window of a process tab (``TabTree``), the same panels with the tab's own: the tree (``tree``)
// is its first panel, *Explore*; ``active``: the tab is the one shown (a hidden tab loads nothing); ``treePanels``: what
// the tab's tree adds: { characterisation: the multi indicator chart and table under the totals, contribution(node,
// label): the Impacts panel, its first sub-panel *Multi indicator* the window's own (``node``), contributionTab: the
// sub-panel shown }; ``onDown``: ↓ on the panel bar while *Explore* is shown (into the tree).
function ProcessWindow({ target, win, model, method, methodInfo, rootImpact, rowsById = NO_ROWS, onClose, onUseAsRoot, onOpenTab, root, amount, onFollow, onGoTo, onBack, docked, active, tree, onDown, treePanels, onDock }) {
  // ``tree``: the window of a process with its tree (a tab, or a floating window of the workspace): the same panels
  // floating or docked; without it, an exchange (``target.exchange``)
  const full = !!tree;
  const idle = full && !active;
  const exchange = !!target.exchange;
  const use = useContext(TabUseContext);  // a double-click (Enter) on a flow or a model of its lists
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [users, setUsers] = useState(null);
  const [allUsers, setAllUsers] = useState(false);
  // Alternative suppliers: the other activities producing the same product, per unit
  const [alternatives, setAlternatives] = useState(null);
  // Open tab, back to the default on each right-click (following a link inside keeps it)
  const [tab, setTab] = useState(null);
  const body = useRef(null);
  useEffect(() => setTab(null), [target.x, target.y]);
  useEffect(() => {
    if (idle) return;
    setInfo(null);
    request(`/api/activity/${target.index}?method=${method}`).then(setInfo).catch((e) => setError(e.message));
  }, [target.index, method, idle]);
  useEffect(() => { setAllUsers(false); body.current?.scrollTo(0, 0); }, [target.index]);
  // Exchanges as in the dataset, and for a tree row, the parent's input of this product
  // (comment, uncertainty): ``link`` is [{ meta, inputs }], one per parent dataset using it
  // (several under a merged row), also when the row is in a group or an others row
  const [exchanges, setExchanges] = useState(null);
  const [link, setLink] = useState(null);
  // An exchange of a tree row: what its tree gave it (``target.context``: the processes it is an input of, its path, its name)
  const parentMetas = target.context?.parents || (target.row ? (target.row.kind === "process" ? suppliedTo(target.row, rowsById) : []) : target.parents || []);
  const parentKey = parentMetas.map((m) => m.index).join(",");
  useEffect(() => {
    setExchanges(null);
    if (exchange || idle) return;
    request(`/api/activity/${target.index}/exchanges?method=${method}`).then(setExchanges).catch(() => setExchanges(null));
  }, [target.index, method, exchange, idle, exchangesStamp]);
  useEffect(() => {
    setLink(null);
    if (!exchange || !parentMetas.length) return;
    let live = true;
    Promise.all(parentMetas.map((m) => request(`/api/activity/${m.index}/exchanges?method=${method}&product=${target.index}`)
      .then((r) => ({ meta: m, inputs: r.inputs }))))
      .then((links) => live && setLink(links.filter((l) => l.inputs.length)))
      .catch(() => live && setLink(null));
    return () => { live = false; };
  }, [target.index, parentKey, method, exchange]);
  useEffect(() => {
    setUsers(null);
    if (exchange || idle) return;
    const fu = root ? `&root=${root.index}&amount=${amount}` : "";
    request(`/api/activity/${target.index}/users?method=${method}&limit=${allUsers ? 1000 : 15}${fu}`)
      .then(setUsers).catch((e) => setError(e.message));
  }, [target.index, method, root, amount, allUsers, exchange, idle]);
  useEffect(() => {
    setAlternatives(null);
    if (target.direct || exchange || idle) return;
    request(`/api/activity/${target.index}/alternatives?method=${method}`)
      .then(setAlternatives).catch(() => setAlternatives(null));
  }, [target.index, method, exchange, idle]);
  // Edit mode: the dataset as the project holds it (what the fields stand for), and what can be changed in place
  const ctx = useContext(EditorContext);
  const [ds, setDs] = useState(null);
  useEffect(() => {
    setDs(null);
    if (!ctx.editing || !info) return;
    let live = true;
    serverRequest(datasetUrl(ctx.origin, info.database, info.code)).then((r) => live && setDs(r)).catch(() => { /* not a Brightway process */ });
    return () => { live = false; };
  }, [ctx.editing, info?.database, info?.code, ctx.staged]);
  const locked = !!info && (ctx.locked.includes(info.database) || !!ds?.locked);
  const stagedHere = !!ds && ctx.staged.some((c) => c.kind === "edit" && c.database === ds.database && c.code === ds.code);
  const own = (patch) => quickEdit(ctx, info.database, info.code, patch);
  const inDataset = (meta) => ({ locked: ctx.locked.includes(meta.database), change: (patch) => quickEdit(ctx, meta.database, meta.code, patch) });
  const row = target.row;
  const renamed = target.context ? target.context.renamed : target.direct ? rowsById.get(row?.parent)?.custom : row?.custom;  // a name given to its row (✎)
  const path = target.context?.path || [];
  if (!target.context) for (let r = row; r; r = rowsById.get(r.parent)) if (r.meta && r.kind === "process") path.unshift(r.meta.name);
  const d = info?.details || {};
  const production = exchanges?.production;
  const asMeta = (a) => ({ index: a.index, name: a.name, location: a.location });
  // Following a row replaces the panel, and the row that had the focus: the window takes it, to keep the keys
  // (``e``: the click, where a docked panel opens the window; a window keeps its place)
  const follow = (next, e) => {
    body.current?.closest(".floating-window")?.focus({ preventScroll: true });
    onFollow(e?.clientX !== undefined ? { ...next, x: e.clientX, y: e.clientY } : next);
  };
  const openActivity = (index, e) => follow({ index, row: null }, e);
  // The exchange of ``index``'s product in the dataset of ``user``
  const openExchange = (index, user, e) => follow({ index, row: null, parents: [asMeta(user)], exchange: true }, e);
  // Enter on a process: it becomes the process of the tab (Ctrl/⌘+Enter: of a new tab)
  const useAsRoot = (item, inTab) => request(`/api/activity/${item.index}?method=${method}`)
    .then((found) => { if (inTab || !onUseAsRoot) onOpenTab(found); else onUseAsRoot(found); onClose(); })
    .catch((e) => setError(e.message));
  // The panels of processes (exchanges, used by, alternatives) are lists like the main one: see ProcessRow
  const base = info && { index: target.index, name: info.name, location: info.location, unit: info.unit, database: info.database, code: info.code };
  const inputsOf = (item) => Promise.all([
    request(`/api/activity/${item.index}/exchanges?method=${method}`), request(`/api/activity/${item.index}?method=${method}`)])
    .then(([found, of]) => {
      const inputs = found.inputs.filter((e) => e.amount >= 0 && !["production", "substitution", "generic production"].includes(e.type));
      return { items: inputs.slice(0, 15).map((e) => ({ ...e, of: of.cumulative_per_unit })), more: Math.max(0, inputs.length - 15) };
    });
  const usersOf = (item) => request(`/api/activity/${item.index}/users?method=${method}&limit=15${root ? `&root=${root.index}&amount=${amount}` : ""}`)
    // Below a process, all its users, as on the first level (the server lists those of the tab's product system first,
    // largest flow first; *In chain* tells them apart): keeping only those would say "No process uses it." of a
    // process outside the chain, which its own window shows used
    .then((found) => ({ items: found.users, more: found.count - found.users.length }));
  // The lists of processes (used by, alternatives) are ListViews whose rows expand (ProcessRow), with the same columns
  // (the process of the tab itself has no users in its own product system, but for loops and solver noise)
  const inChain = !!root && root.index !== target.index;
  const usersPanel = {
    load: usersOf, empty: "No process uses it.", label: (u) => u.name,
    onOpen: (u, e) => openActivity(u.index, e), onExchange: (u, above, e) => openExchange(above.index, u, e), onUse: useAsRoot,
    columns: [
      { key: "name", label: "Process", value: (u) => `${u.name} ${u.location}` },
      { key: "per_unit", label: "Per unit", kind: "num", format: fmtAmount, title: `${unit(info?.unit)} ${users?.waste ? "of waste " : ""}per unit of the process's product`,
        value: (u) => Math.abs(u.per_unit) },
      { key: "unit", label: "Unit", kind: "unit", value: (u, above = base) => `${unit(above?.unit)}/${unit(u.unit)}` },
      ...(inChain ? [
        { key: "flow", label: "In chain", kind: "num", format: fmtAmount, title: `Amount it takes in the product system of ${root.name}`, value: (u) => (Math.abs(u.flow) > 1e-12 ? Math.abs(u.flow) : null) },
        { key: "chain_unit", label: "Unit", kind: "unit", width: 56, value: (u, above = base) => (Math.abs(u.flow) > 1e-12 ? unit(above?.unit) : "") },
        { key: "share", label: "Share", kind: "share", title: "Share of what the product system makes of it", value: (u) => u.share || null },
      ] : []),
    ],
  };
  // Edit mode, on the window of an input of a process: "use instead" links that exchange, in the dataset(s) of the
  // process(es) above, to an alternative (same amount): staged like any other change
  const replaceable = ctx.editing && !exchange && !target.direct && parentMetas.length > 0;
  async function useInstead(a) {
    try {
      const alt = await request(`/api/activity/${a.index}?method=${method}`);
      const node = { database: alt.database, code: alt.code, name: alt.name, reference_product: alt.reference_product,
        location: alt.location, unit: alt.unit, categories: [], type: "process" };
      for (const m of parentMetas) {
        const found = await request(`/api/activity/${m.index}/exchanges?product=${target.index}`);
        const e = found.inputs[0];
        if (!e) throw new Error(`This input is not in the dataset of ${m.name}`);
        // (a model built before the build recorded what exchanges link to: the product itself is what the dataset links to)
        await quickEdit(ctx, m.database, m.code, patchSupplier(e.input || [info.database, info.code], node));
      }
      onClose();
    } catch (err) { setError(err.message); }
  }
  const alternativesPanel = {
    load: inputsOf, empty: "No input from the technosphere.", label: (a) => a.name,
    chip: (a, depth) => (a.current && depth === 0 ? html` <span class="muted">current</span>` : ""), rowClass: (a, depth) => (a.current && depth === 0 ? "current" : ""),
    onOpen: (a, e) => openActivity(a.index, e), onExchange: (a, above, e) => openExchange(a.index, above, e), onUse: useAsRoot,
    columns: [
      { key: "name", label: `Processing ${alternatives?.product ?? info?.reference_product ?? "the product"}`, value: (a) => `${a.name} ${a.location}`,
        title: "The processes making the same product, in the same unit (below an expanded one: its inputs)" },
      { key: "per_unit", label: "Impact", kind: "num", title: `Cumulative impact per unit of ${alternatives?.product ?? "the product"} (below an expanded one: of each input)`,
        value: (a, above, depth) => (depth ? a.impact || null : a.per_unit) },
      { key: "unit", label: "Unit", kind: "unit", width: 130, value: (a, above, depth) => `${methodInfo.unit} / ${unit(depth ? above?.unit : a.unit ?? alternatives?.unit)}` },
      { key: "relative", label: "vs. current", kind: "num", title: "Its impact over the current supplier's (below an expanded one: the share of each input in it)",
        value: (a, above, depth) => (depth ? (a.impact && a.of ? a.impact / a.of : null) : a.relative),
        cell: (a, above, depth) => (depth ? html`<span class="muted">${a.impact && a.of ? `${pct(a.impact / a.of)} of it` : ""}</span>`
          : a.relative === null || a.relative === undefined ? "" : `${a.relative > 0 ? "+" : ""}${pct(a.relative)}`) },
      ...(replaceable ? [{ key: "use", label: "", width: 96, sort: false, value: () => "",
        cell: (a, above, depth) => (depth === 0 && !a.current ? html`<button class="chip" title="Link this input to that process instead (same amount): staged, applied with the other changes"
          onClick=${(e) => { e.stopPropagation(); useInstead(a); }}>use instead</button>` : "") }] : []),
    ],
  };
  // Characterisation: its total impacts per unit of its product (cumulative, G, and direct, U: nothing solved) in the
  // method of the tab and in the models shown together (the Methods panel)
  const [characterisation, setCharacterisation] = useState(null);
  const chartMethods = useContext(PicksContext)?.chartMethods || [];
  const totalMethods = [method, ...chartMethods.filter((k) => k !== method)].filter((k) => model.methods[k]);
  // The exchange window is its one panel; the activity's: Explore first (the tree of a tab; the explorer of a window: a
  // direct emissions row opens on its emissions), then its exchanges as the dataset records them, its impacts, what
  // makes its score (a tab's window only: the Impacts panel, of the tab's process and amount), users, alternatives,
  // information (what the process is, and its description)
  const tabs = (info || full) && !exchange ? [
    full && { id: "explore", label: "Explore", icon: "explore" },
    info && exchanges && { id: "exchanges", label: "Exchanges", count: exchanges.available ? (production ? 1 : 0) + exchanges.inputs.length + exchanges.flows.length : null, icon: "exchanges" },
    info && !treePanels?.contribution && { id: "characterisation", label: "Impacts", count: totalMethods.length, icon: "impacts" },
    treePanels?.contribution && { id: "contribution", label: "Impacts", icon: "impacts" },
    info && { id: "users", label: users?.waste ? "Treats" : "Used by", count: users?.count, icon: "users" },
    alternatives && !target.direct && { id: "alternatives", label: "Alternatives", count: alternatives.count, icon: "alternatives" },
    info && { id: "information", label: "Information", icon: "information" },
  ].filter(Boolean) : [];
  const shown = exchange ? "tree" : tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id;
  useEffect(() => { body.current?.scrollTo(0, 0); }, [shown]);
  // Docked (a tab): the keys of the windows in the rows of its panels (↑ on the first row: back to its active panel in
  // the panel bar); the tree has its own keys, and the panel bar ``tabKeys``
  const tabsBar = useRef(null);
  const dockedKeys = (e) => {
    if (!body.current?.contains(e.target)) return;
    windowKeys({ tabs, shown, setTab, body, onClose, toTabs: () => tabsBar.current?.querySelector("button.active")?.focus() })(e);
  };
  useEffect(() => {
    if (!(shown === "characterisation" || (shown === "contribution" && treePanels?.contributionTab === "characterisation")) || idle) return;
    let live = true;
    request(`/api/activity/${target.index}/characterisation?method=${method}`)
      .then((c) => live && setCharacterisation({ ...c, index: target.index })).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [shown, treePanels?.contributionTab, target.index, method, idle]);
  const characterised = characterisation?.index === target.index && characterisation.method === method ? characterisation : null;
  const totals = characterised && totalMethods.filter((k) => k < characterised.totals.cumulative.length)
    .map((k) => ({ method: k, cumulative: characterised.totals.cumulative[k] }));
  // Its total impacts in the methods (in a tab's window, the first sub-panel of Contribution; with, there, the multi
  // indicator chart and table of the tab's tree)
  const characterisationNode = info && html`
            <section>
              ${!characterised ? html`<${EmptyState} busy>Reading its impacts…<//>` : html`
                <${ListView} key=${`totals-${target.index}`} noun="model" rows=${totals} rowKey=${(t) => t.method} columnsKey="multiIndicatorColumns"
                  rowClass=${(t) => (t.method === method ? "current" : "")}
                  onOpen=${(t, e) => follow({ category: t.method }, e)} onUse=${use && ((t, inTab) => use.model(t.method, inTab))}
                  columns=${[
                    { key: "method", label: "Impact model", title: "The main model and the models shown together (Methods panel), per unit of the product: open one for its window",
                      value: (t) => `${methodLabel(model.methods[t.method])} [${model.methods[t.method].unit} / ${unit(info.unit)}]`,
                      tip: (t) => `${model.methods[t.method].name.join(" | ")} [${model.methods[t.method].unit}]: its impact model window`,
                      chip: (t) => (t.method === method ? html`<span class="muted">main</span>` : "") },
                    { key: "cumulative", label: "Total", kind: "num", title: "Per unit of the product, its whole product system included", value: (t) => t.cumulative },
                  ]} />`}
            </section>
            ${!idle && treePanels?.characterisation}`;
  return html`
    <${Window} docked=${docked} target=${target} win=${win} label=${exchange ? "Exchange" : "Process"}
      className=${exchange ? "process-window exchange-window" : "process-window"} onClose=${onClose} onBack=${onBack}
      onDock=${onDock !== undefined ? onDock : info && !exchange && !docked ? (place) => { onOpenTab(info, place); onClose(); } : null}
      menu=${info && !exchange ? [
        // (docked: the process of the tab, already in a tab)
        ...(onUseAsRoot && !docked ? [{ label: "Use in this tab", title: "Show this process in the tab in focus", run: () => { onUseAsRoot(info); onClose(); } }] : []),
        ...(docked ? [] : [{ label: "Open in new tab", title: "Open it in a new tab (or drag the window by its header to a tab bar or the edge of a pane)",
          run: () => { if (onDock) onDock(null); else { onOpenTab(info); onClose(); } } }]),
        ...(ctx.editing && ctx.origin ? [{ label: "Edit…", disabled: locked,
          title: locked ? "Its database is locked: unlock it in the Projects dialog" : "Open the form of this process: the change is staged, then applied with the others",
          run: () => { ctx.openForm({ edit: { database: info.database, code: info.code } }); onClose(); } }] : []),
      ] : []}
      onKeyDown=${full ? dockedKeys : windowKeys({ tabs, shown, setTab, body, onClose, exchange })}
      head=${{
        name: html`${target.direct ? "Direct emissions of " : ""}${renamed || (info ? processTitle(info) : "…")}${" "}
          ${info && html`<span class="loc-chip">${info.location}</span>`}
          ${stagedHere && html` <span class="chip staged" title="A change of this process is staged: the values below are those of the last build">changes staged</span>`}
          ${ctx.editing && locked && html` <span class="chip" title="Its database is locked">🔒 locked</span>`}`,
        subtitle: info && (exchange ? `Exchange · ${info.reference_product} · ${unit(info.unit)}` : `${info.activity_type} · ${info.reference_product} · ${unit(info.unit)}`),
        extra: info && renamed && html`<div class="window-subtitle muted">renamed in this view · ${info.name}</div>` }}>
      ${error && html`<div class="error">${error}</div>`}
      ${(info || docked) && html`
        ${!exchange && html`<${PanelBar} panels=${tabs} current=${shown} setCurrent=${setTab} barRef=${tabsBar} label="Panels of the process"
          onKeyDown=${full ? ((e) => {
            if (e.key !== "ArrowDown") return;
            // ↓: into the panel, on its first row (the tree: ``onDown``)
            e.preventDefault(); e.stopPropagation();
            if (shown === "explore") { onDown?.(); return; }
            const first = body.current?.querySelector("[data-nav]");
            if (first) { first.focus({ preventScroll: true }); first.scrollIntoView({ block: "nearest" }); } else body.current?.scrollBy(0, 48);
          }) : undefined} />`}
        ${full && html`<div class="docked-tree" style=${{ display: shown === "explore" ? "" : "none" }}>${tree}</div>`}
        <div class="info-body" ref=${body} style=${full && shown === "explore" ? { display: "none" } : null}>
          ${shown === "tree" && html`
            <section>
              <h4>${row ? "In this tree" : "Exchange"}</h4>
              <table class="kv">
                ${row?.kind === "process" && html`<tr><th>Amount</th><td>${rowAmount(row)}</td></tr>`}
                ${row && html`<tr><th>Impact</th><td>${fmt(row.impacts[0])} ${methodInfo.unit} (${pct(rootImpact ? row.impacts[0] / rootImpact : 0)} of the total)</td></tr>`}
                ${row && html`<tr><th>Path</th><td>${path.join(" → ")}</td></tr>`}
                ${link?.map(({ meta, inputs }) => inputs.map((e) => html`
                  <tr><th>Input</th><td><${Editable} value=${Math.abs(e.amount)} format=${fmtAmount} disabled=${inDataset(meta).locked || !e.input}
                    title=${e.input ? undefined : "Build this database again once, to edit amounts here"}
                    onCommit=${(t) => inDataset(meta).change(patchExchange(e.input, e.amount, t))} /> ${unit(e.unit)} in the dataset of ${meta.name}
                    <span class="loc-chip">${meta.location}</span>${e.type !== "technosphere" ? html` <span class="muted">(${e.type})</span>` : ""}</td></tr>`))}
              </table>
              ${link?.map(({ meta, inputs }) => inputs.filter(hasExchangeMeta).map((e) => html`
                ${link.length > 1 && html`<p class="muted">In the dataset of ${meta.name} <span class="loc-chip">${meta.location}</span></p>`}
                <${ExchangeMeta} e=${e} />`))}
              ${link && !link.some((l) => l.inputs.some(hasExchangeMeta)) && html`
                <p class="text muted">No comment or uncertainty recorded for this exchange.</p>`}
            </section>`}
          ${shown === "exchanges" && info && exchanges && html`
            <section>
              <${ProcessExchanges} index=${target.index} info=${info} exchanges=${exchanges}
                onOpen=${(r, e) => (r.kind === "flow" ? follow({ flow: r.index }, e) : openActivity(r.index, e))}
                onExchange=${(r, e) => (r.kind === "flow" ? follow({ flow: r.index, activities: [target.index], exchange: true }, e) : openExchange(r.index, base, e))}
                onUse=${(r, inTab) => (r.kind === "flow" ? use?.flow({ flow: r.index }, inTab) : useAsRoot(r, inTab))} />
            </section>`}
          ${shown === "characterisation" && characterisationNode}
          ${shown === "contribution" && !idle && treePanels?.contribution(characterisationNode, totalMethods.length)}
          ${shown === "users" && users && info && html`
            <section>
              <${ListView} key=${`users-${target.index}`} columnsKey="usedByColumns" noun="process" rows=${users.users} rowKey=${(u) => u.index} columns=${usersPanel.columns}
                empty=${users.waste ? "No process in the database generates this waste." : "No process in the database uses this product."}
                renderRow=${(u) => html`<${ProcessRow} key=${u.index} item=${u} above=${base} depth=${0} ancestors=${[target.index]} panel=${usersPanel} />`}
                more=${users.count > users.users.length && html`<button class="link" onClick=${() => setAllUsers(true)}>Show all ${users.count}</button>`} />
            </section>`}
          ${shown === "alternatives" && alternatives && html`
            <section>
              <${ListView} key=${`alternatives-${target.index}`} columnsKey="alternativesColumns" noun="process" columns=${alternativesPanel.columns}
                rows=${[{ ...alternatives.current, current: true, relative: null }, ...alternatives.alternatives]} rowKey=${(a) => a.index} pinned=${(a) => a.current}
                renderRow=${(a) => html`<${ProcessRow} key=${a.index} item=${a} above=${null} depth=${0} ancestors=${a.current ? [] : [target.index]} panel=${alternativesPanel} />`}
                more=${alternatives.count > alternatives.alternatives.length && `+ ${alternatives.count - alternatives.alternatives.length} more, not listed`} />
            </section>`}
          ${shown === "information" && info && html`
          <section>
            <table class="kv">
              <tr><th>Product</th><td>${info.reference_product ?? "–"}</td></tr>
              <tr><th>Unit</th><td title="The unit of its reference product and what it measures">${unitWithQuantity(info.unit)}</td></tr>
              <tr><th>Activity</th><td>${info.name}</td></tr>
              <tr><th>Location</th><td>${info.location ? `${info.location}${info.location_name ? ` · ${info.location_name}` : ""}` : "–"}</td></tr>
              ${info.activity_type && html`<tr><th>Activity type</th><td title="Market (a mix of the suppliers of a product), production, treatment…">${info.activity_type}</td></tr>`}
              ${info.multifunctional && html`<tr><th>Products</th><td>Multifunctional: it has more than one product</td></tr>`}
              ${(d.start_date || d.end_date) && html`<tr><th>Time period</th><td>${d.start_date ?? "?"} – ${d.end_date ?? "?"}</td></tr>`}
              ${info.isic && html`<tr><th>ISIC</th><td>${info.isic}</td></tr>`}
              ${info.cpc && html`<tr><th>CPC</th><td>${info.cpc}</td></tr>`}
              ${(d.classifications || []).filter(([system]) => !(info.isic && /isic/i.test(system)) && !(info.cpc && /cpc/i.test(system)))
                .map(([system, value]) => html`<tr><th>${system}</th><td>${value}</td></tr>`)}
              ${d.synonyms && html`<tr><th>Synonyms</th><td>${d.synonyms.join("; ")}</td></tr>`}
              ${d.authors && Object.entries(d.authors).map(([role, name]) => html`<tr><th>${role}</th><td>${name}</td></tr>`)}
              <tr><th>Database</th><td>${info.database}</td></tr>
              ${info.code && html`<tr><th>Code</th><td class="mono muted">${info.code}</td></tr>`}
              ${d.filename && html`<tr><th>File</th><td class="muted">${d.filename}</td></tr>`}
            </table>
          </section>
          ${ctx.editing && html`<section><h4>Description</h4><p class="text"><${Editable} multiline value=${d.comment || ""} display=${d.comment ? String(d.comment).trim() : "(none: double-click to add one)"}
            edit=${ds ? ds.process.comment : d.comment || ""} disabled=${locked} title="Double-click to change the description (Ctrl+Enter to stage it)"
            onCommit=${(t) => own((dr) => { dr.process.comment = t; })} /></p></section>`}
          ${DETAIL_SECTIONS.filter(([k]) => d[k] && !(ctx.editing && k === "comment")).map(([k, title]) => html`
            <section><h4>${title}</h4><p class="text">${String(d[k]).split("\n").filter((line) => line.trim() !== "None").join("\n").trim()}</p></section>`)}
          ${!ctx.editing && !DETAIL_SECTIONS.some(([k]) => d[k]) && html`
            <p class="muted">No description: the dataset has none, or the model is not opened from its Brightway project (open it from <i>Projects</i>).</p>`}
          ${production && (production.comment || production.properties || production["production volume"]) && html`
            <section>
              <h4>Reference product exchange</h4>
              <table class="kv">
                ${production["production volume"] !== undefined && html`
                  <tr><th>Production volume</th><td>${fmtAmount(production["production volume"])} ${unit(production.unit)} per year</td></tr>`}
                ${production.comment && html`<tr><th>Comment</th><td>${production.comment}</td></tr>`}
                ${Object.entries(production.properties || {}).map(([name, p]) => html`
                  <tr><th>${name}</th><td title=${p.comment || ""}>${typeof p.amount === "number" ? fmtAmount(p.amount) : p.amount} ${p.unit ?? ""}
                    ${p.comment && html`<span class="muted">· ${truncate(p.comment, 80)}</span>`}</td></tr>`)}
              </table>
            </section>`}`}
        </div>`}
    <//>`;
}

// ---------------------------------------------------------------- chart row naming
// Chart items come from the tree frontier; "group products" merges items of the same
// reference product. Each item gets a main name and grey qualifiers.
const RECIPE_TOKENS = {
  product: "reference_product", name: "name", location: "location", unit: "unit",
  type: "activity_type", isic: "isic", cpc: "cpc", database: "database",
};
// Elementary flows have their own tokens and recipe
const FLOW_RECIPE_TOKENS = { substance: "name", compartment: "compartment", subcompartment: "subcompartment" };
// Names: a main part (normal text) and a secondary part (grey), for processes and for elementary flows. The default:
// a process by its reference product, its location in grey; a flow by its substance, its compartments in grey
const DEFAULT_RECIPE = { main: "{product}", secondary: "{location}", flowMain: "{substance}", flowSecondary: "{compartment}, {subcompartment}" };

function joinValues(values, limit = 3) {
  const unique = [...new Set(values.filter(Boolean))];
  return unique.length <= limit ? unique.join(", ") : `${unique.slice(0, limit).join(", ")} +${unique.length - limit}`;
}
function applyRecipe(recipe, metas, limit = 3) {
  return recipe
    .replace(/\{(\w+)\}/g, (token, key) => (RECIPE_TOKENS[key] ? joinValues(metas.map((m) => m[RECIPE_TOKENS[key]]), limit) : token))
    .replace(/\(\s*\)/g, "").replace(/\s+/g, " ").trim();
}

function applyFlowRecipe(recipe, flow) {
  return recipe
    .replace(/\{(\w+)\}/g, (token, key) => (FLOW_RECIPE_TOKENS[key] ? flow[FLOW_RECIPE_TOKENS[key]] || "" : token))
    .replace(/\(\s*\)/g, "").replace(/\s+/g, " ").replace(/^[\s,·-]+|[\s,·-]+$/g, "").trim();
}
// Name of an elementary flow: full (substance, compartment in grey), short (substance
// only) or custom (flow recipe)
function flowNames(flow, naming, recipe) {
  if (naming === "short") return { main: flow.name, qual: "" };
  if (naming === "custom") {
    return { main: applyFlowRecipe(recipe.flowMain ?? DEFAULT_RECIPE.flowMain, flow) || flow.name,
      qual: applyFlowRecipe(recipe.flowSecondary ?? DEFAULT_RECIPE.flowSecondary, flow) };
  }
  return { main: flow.name, qual: compartmentOf(flow) };
}

// ---------------------------------------------------------------- name display of processes and flows
// How processes and flows are named everywhere (the tree, the Sankey, the charts, the windows, the tab titles, the
// Tabs panel and Compare mode): the *Name display* of the Tabs panel, one setting of the workspace kept in the
// picks, not per tab: ``{ recipe }``, a main part and a secondary part in grey for the processes (``main``,
// ``secondary``, with the tokens of RECIPE_TOKENS) and for the flows (``flowMain``, ``flowSecondary``, with those of
// FLOW_RECIPE_TOKENS). Its Default button sets DEFAULT_RECIPE.
const DEFAULT_NAMING = { recipe: { ...DEFAULT_RECIPE } };
// The formats it had before, as buttons: kept by name in a picks saved then ({ process, flow, recipe }), read as recipes
const PROCESS_NAMINGS = { product: { main: "{product}", secondary: "{location}" }, activity: { main: "{name}", secondary: "{location}" } };
const FLOW_NAMINGS = { full: { flowMain: "{substance}", flowSecondary: "{compartment}, {subcompartment}" }, short: { flowMain: "{substance}", flowSecondary: "" } };
// The full names of before (``view.naming`` "full"): the activity name, the location; the flow's compartments
const FULL_RECIPE = { ...PROCESS_NAMINGS.activity, ...FLOW_NAMINGS.full };
let nameDisplay = DEFAULT_NAMING;  // the picks's, set by App
// The recipe of a name display (one of a picks saved with the former buttons: their parts in place of its own)
function namingRecipe(n = nameDisplay) {
  return { ...DEFAULT_RECIPE, ...(n?.recipe || {}), ...(PROCESS_NAMINGS[n?.process] || {}), ...(FLOW_NAMINGS[n?.flow] || {}) };
}
const sameRecipe = (a, b) => Object.keys(DEFAULT_RECIPE).every((k) => (a[k] || "") === (b[k] || ""));
// ``view.naming`` and ``view.recipe`` as the readers of a view know them (the tree, the Sankey, the chart, the members
// windows): the full names of before for the recipe of activity names with full flows, else the recipe
const viewNaming = (n = nameDisplay) => {
  const recipe = namingRecipe(n);
  return { naming: sameRecipe(recipe, FULL_RECIPE) ? "full" : "custom", recipe };
};
// The name display kept in the picks, as a recipe. A picks saved with the former buttons ({ process, flow, recipe }: a
// preset, or "custom" for the recipe) takes their recipe. Before the picks, each tab had a *Names* option (a
// preference): Short named processes by their product and flows by their substance, Custom used its recipe; Full, the
// default then, takes the default
function namingOf(stored) {
  if (stored && typeof stored === "object") return { recipe: namingRecipe(stored) };
  const recipe = Object.fromEntries(Object.entries(RECIPE_PREFERENCES).map(([part, key]) => [part, loadPreference(key, DEFAULT_RECIPE[part])]));
  const old = loadPreference("naming", "full");
  if (old === "custom") return { recipe: { ...DEFAULT_RECIPE, ...recipe } };
  if (old === "short") return { recipe: { ...DEFAULT_RECIPE, ...FLOW_NAMINGS.short } };
  return { recipe: { ...DEFAULT_RECIPE } };
}
// A process (``meta``: name, reference_product, location… as the API gives them) named by the name display:
// { main, qual }. A process with no product (a tab saved before titles kept it) goes by its activity name.
function processNames(meta, n = nameDisplay) {
  const recipe = namingRecipe(n);
  return { main: applyRecipe(recipe.main, [meta]) || meta.name || "", qual: applyRecipe(recipe.secondary, [meta], 6) };
}
// The title of a process window (its window, its tab, its row of the Tabs panel)
const processTitle = (info) => processNames(info).main;
// A process of a list or a chart (the Impacts panel's), named by the name display: in one line, the grey part in
// brackets (a chart's axis), or as a cell, the grey part after it (``chip``: its class)
const processLabel = (m) => { const n = processNames(m); return n.qual ? `${n.main} (${n.qual})` : n.main; };
const processCell = (m, chip = "loc") => { const n = processNames(m); return html`${n.main}${chip === "loc-chip" ? " " : ""}${n.qual && html`<span class=${chip}>${n.qual}</span>`}`; };
// A flow ({ name, compartment, subcompartment } or { name, place: "air, urban air…" }) named by the name display: { main, qual }
function flowTitleNames(f, n = nameDisplay) {
  const split = f.subcompartment === undefined;
  const [compartment, ...sub] = String((split ? f.place ?? f.compartment : f.compartment) || "").split(", ");
  const flow = { name: f.name, compartment: split ? compartment : f.compartment, subcompartment: split ? sub.join(", ") : f.subcompartment };
  return flowNames(flow, "custom", namingRecipe(n));
}

function chartItems(rows, byId) {
  return frontier(rows)
    .map((r) => {
      const parent = byId.get(r.parent);
      const metas = r.meta ? [r.meta] : r.metas ? r.metas : r.emitters ? r.emitters : r.kind === "direct" && parent?.metas ? parent.metas : [];
      return { kind: r.kind, rows: [r], impacts: [...r.impacts], metas, parentMetas: parent?.meta ? [parent.meta] : parent?.metas || [] };
    })
    .sort((a, b) => Math.abs(b.impacts[0]) - Math.abs(a.impacts[0]));
}

function nameItem(item, naming, recipe, byId, withEmitter = true) {
  const names = baseNameItem(item, naming, recipe, byId, withEmitter);
  // A custom name replaces the main part; the grey qualifier still tells where it is
  if (item.rows.length !== 1) return names;
  const [row] = item.rows;
  if (row.custom) return { ...names, main: row.custom };
  // Direct emissions, and their flows, go by the name of their process
  const parent = row.kind === "direct" && byId.get(row.parent)?.custom;
  if (parent) return { ...names, main: naming === "full" ? `direct: ${parent}` : parent };
  if (row.emitters) {
    let p = byId.get(row.parent);
    while (p && p.kind !== "process" && p.kind !== "merged") p = byId.get(p.parent);
    if (p?.custom && row.kind === "others") return { ...names, main: `others under ${p.custom}, direct` };
    if (p?.custom) return { ...names, qual: [withEmitter && `direct: ${p.custom}`, row.kind === "flow" && flowNames(row.flow, naming, recipe).qual].filter(Boolean).join(" · ") };
  }
  return names;
}
// ``withEmitter``: a flow says whose direct emissions it is (the chart leaves it out unless its rows are split by type)
function baseNameItem(item, naming, recipe, byId, withEmitter = true) {
  const { kind, metas, parentMetas, rows } = item;
  const many = rows.length > 1;
  const pick = (field) => joinValues(metas.map((m) => m[field]));
  if (rows[0].emitters) {
    // Elementary flows (or a group or others row of them): the flow, then whose direct emissions
    const emitter = naming === "short" ? pick("reference_product")
      : naming === "custom" ? applyRecipe(recipe.main, metas) : `${pick("name")} (${pick("location")})`;
    // Others of flows: "others under <process>, direct"
    if (kind === "others") return { main: `others under ${emitter}, direct`, qual: "" };
    const flow = kind === "flow" && flowNames(rows[0].flow, naming, recipe);
    // the emitter first: labels that do not fit lose the end of the qualifier
    return { main: flow ? flow.main : rows[0].label, qual: [withEmitter && `direct: ${emitter}`, flow && flow.qual].filter(Boolean).join(" · ") };
  }
  if (kind === "group") return { main: rows[0].label, qual: many ? `${rows.length} groups` : "" };
  if (kind === "others") {
    if (many) return { main: "others", qual: `under ${rows.length} processes` };
    if (naming === "short") return { main: "others", qual: `under ${joinValues(parentMetas.map((m) => m.reference_product))}` };
    if (naming === "custom" && parentMetas.length) {
      return { main: `others under ${applyRecipe(recipe.main, parentMetas)}`, qual: applyRecipe(recipe.secondary, parentMetas, 6) };
    }
    return { main: shortLabel(rows[0], byId), qual: "" };
  }
  if (!metas.length) return { main: rows[0].label, qual: "" };
  const direct = kind === "direct";
  if (naming === "short") {
    return { main: pick("reference_product"), qual: [direct && "direct emissions", pick("location")].filter(Boolean).join(" · ") };
  }
  if (naming === "custom") {
    return { main: applyRecipe(recipe.main, metas), qual: [direct && "direct emissions", applyRecipe(recipe.secondary, metas, 6)].filter(Boolean).join(" · ") };
  }
  if (kind === "merged" && !many) return { main: rows[0].label, qual: "" };  // "steel (RER + RoW)"
  return { main: `${direct ? "direct: " : ""}${pick("name")} (${pick("location")})`, qual: "" };
}

// Name of a tree row (list and tree view), following the view's naming choice
function rowNames(r, byId, view) {
  const names = baseRowNames(r, byId, view);
  // Collapse singletons: the processes made of this one alone, above it
  const via = r.chain?.length ? `via ${r.chain.map((m) => m.name).join(" › ")}` : "";
  return { ...names, ...(r.custom ? { main: r.custom } : {}), ...(via ? { qual: [via, names.qual].filter(Boolean).join(" · ") } : {}) };
}
function baseRowNames(r, byId, view) {
  if (r.kind === "process" && view.naming === "full") {
    const [product, name, location] = r.label.split(" | ");
    return { main: name, qual: `${location} · ${product}` };
  }
  if (r.kind === "direct") return { main: "direct emissions", qual: "" };
  if (r.kind === "flow") return flowNames(r.flow, view.naming, view.recipe);
  if (r.kind === "others" || r.kind === "group") return { main: r.label, qual: "" };
  const parent = byId.get(r.parent);
  const metas = r.meta ? [r.meta] : r.metas || [];
  return nameItem({ kind: r.kind, rows: [r], metas, parentMetas: parent?.meta ? [parent.meta] : [] }, view.naming, view.recipe, byId);
}

// The colours of the bars of a chart, each with what it stands for: a rule of the Rules panel, or a type of exchange; the
// bars with no colour are "no rule"
function legendOf(items, colors, byId, view) {
  const mode = colorModeOf(view);
  if (mode === "none") return [];
  const keys = new Map();
  let plain = false;
  for (const p of items.slice().reverse()) {
    const [row] = p.rows;
    const colour = colors.get(row.id);
    if (!colour) { plain = true; continue; }
    let name;
    if (mode !== "group") name = colorKeyOf(row, mode)?.name;
    else { let r = row; while (r && !r.rule) r = byId.get(r.parent); name = r?.rule; }
    if (name && !keys.has(name)) keys.set(name, colour);
  }
  const out = [...keys].map(([name, color]) => ({ name, color }));
  if (out.length && plain) out.push({ name: mode === "group" ? "no rule" : "other", color: cssVar("--bar") });
  return out;
}

function nameItems(items, naming, recipe, byId, withEmitter = true) {
  const named = items.map((item) => ({ ...item, ...nameItem(item, naming, recipe, byId, withEmitter) }));
  // Rows that still read the same get the activity name, then a number, as qualifiers
  const text = (it) => `${it.main}|${it.qual}`;
  const count = (list) => list.reduce((m, it) => m.set(text(it), (m.get(text(it)) || 0) + 1), new Map());
  const qualify = (extra) => {
    const counts = count(named);
    for (const it of named) {
      const q = counts.get(text(it)) > 1 ? extra(it) : "";
      if (q) it.qual = [it.qual, q].filter(Boolean).join(" · ");
    }
  };
  if (naming !== "full") qualify((it) => (it.metas.length ? joinValues(it.metas.map((m) => m.name)) : ""));
  qualify((it) => {
    const parents = it.rows.map((r) => byId.get(r.kind === "direct" ? byId.get(r.parent)?.parent : r.parent)?.meta).filter(Boolean);
    return parents.length ? `under ${joinValues(parents.map((m) => `${m.name} (${m.location})`))}` : "";
  });
  const counts = count(named);
  const seen = new Map();
  for (const it of named) {
    if (counts.get(text(it)) > 1) {
      const n = (seen.get(text(it)) || 0) + 1;
      seen.set(text(it), n);
      it.qual = [it.qual, `#${n}`].filter(Boolean).join(" ");
    }
    it.label = it.qual ? `${it.main} (${it.qual})` : it.main;
  }
  return named;
}

const richSafe = (text) => String(text).replace(/[{}|]/g, " ");
const LABEL_WIDTH = 440;  // px available for chart row labels
// Shorten a two-tone label to fit: the grey qualifier first, then the main text
function fitLabel(main, qual, width) {
  const fits = (m, q) => textWidth(q ? `${m} ${q}` : m) <= width;
  let m = main, q = qual || "";
  while (q && !fits(m, q)) q = q.length > 2 ? `${q.slice(0, -2)}…` : "";
  while (!fits(m, q) && m.length > 4) m = `${m.slice(0, -2)}…`;
  return [m, q];
}
let measureContext = null;
function textWidth(text) {
  measureContext = measureContext || document.createElement("canvas").getContext("2d");
  measureContext.font = `12px ${cssVar("--font")}`;
  return measureContext.measureText(text).width;
}

// The recipe of the names: its main and grey parts for processes and for flows (``kinds``), the tokens inserted in the
// field last focused. The Name display (the Tabs panel) shows it, with its Default button.
function RecipeEditor({ recipe, setRecipe, example, kinds = ["process", "flow"] }) {
  const inputs = { main: useRef(null), secondary: useRef(null), flowMain: useRef(null), flowSecondary: useRef(null) };
  const [chosen, setTarget] = useState(kinds[0] === "flow" ? "flowMain" : "main");  // field receiving inserted tokens
  const target = kinds.includes(chosen.startsWith("flow") ? "flow" : "process") ? chosen : kinds[0] === "flow" ? "flowMain" : "main";
  function insert(token) {
    const el = inputs[target].current;
    const text = recipe[target] ?? DEFAULT_RECIPE[target];
    const at = el ? el.selectionStart : text.length;
    setRecipe({ ...recipe, [target]: `${text.slice(0, at)}{${token}}${text.slice(at)}` });
    setTimeout(() => { el?.focus(); el?.setSelectionRange(at + token.length + 2, at + token.length + 2); });
  }
  const field = (key, label) => html`
    <label class="recipe-field">${label}
      <input ref=${inputs[key]} value=${recipe[key] ?? DEFAULT_RECIPE[key]} class=${target === key ? "target" : ""} onFocus=${() => setTarget(key)}
             onInput=${(e) => setRecipe({ ...recipe, [key]: e.target.value })} aria-label=${`${label} name recipe`} />
    </label>`;
  return html`
    <div class="recipe">
      ${kinds.includes("process") && html`<div class="row">
        <span class="recipe-kind">Processes</span>
        ${field("main", "Main")}
        ${field("secondary", "Secondary (grey)")}
      </div>`}
      ${kinds.includes("flow") && html`<div class="row">
        <span class="recipe-kind">Flows</span>
        ${field("flowMain", "Main")}
        ${field("flowSecondary", "Secondary (grey)")}
      </div>`}
      <div class="row tokens">Insert in ${target.startsWith("flow") ? "flow" : "process"} ${target.endsWith("ain") ? "main" : "secondary"}:
        ${Object.keys(target.startsWith("flow") ? FLOW_RECIPE_TOKENS : RECIPE_TOKENS).map((t) => html`<button class="token" onClick=${() => insert(t)}>{${t}}</button>`)}
      </div>
      ${example && html`<p class="note">e.g. <span class="example-main">${example.main}</span>${example.qual && html` <span class="muted">${example.qual}</span>`}${" — when items are combined, their values are listed comma-separated"}</p>`}
    </div>`;
}

// ---------------------------------------------------------------- panels of a process window: charts and contributions
// What each panel shows, in a popover on its name (the Impacts panel's sub-panels, the left sidebar's tabs)
const PANEL_TIPS = {
  characterisation: "The process's total impacts in each model shown, per unit of its product, and the share of each row of the tree in them.",
  chart: "What each process of the product system adds by its own emissions, wherever it is in the tree.",
  flows: "Which substances drive the score, and which processes emit them.",
  missing: "The flows of the inventory that the main model has no factor for: what the score leaves out, and which another model characterises.",
  groups: "Group processes by your own criteria, beyond how individual flow or process contribute.",
  processes: "Your open tabs: compare, reorder, close. Drop a process here to open it.",
  methods: "The indicator of the tree and charts, and the ones to show together.",
  global: "The score split by your rules over the whole product system, to see what each rule weighs.",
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
  return html`
    <section class="multi-indicator">
      <h4>Multi indicator <span class="muted">· the tree's rows in the models shown together</span></h4>
      <div class="row">
        <button onClick=${onPickMethods} title="Tick the models in the Methods panel">${chartMethods.length} ${chartMethods.length === 1 ? "method" : "methods"} shown together</button>
        <span class="spacer" style="flex:1"></span>
        ${positions.length > 0 && segments.length > 0 && html`<${ExportMenu} chart=${chartRef} csv=${exportCsv} name="multi-indicator" />`}
      </div>
      ${!positions.length ? html`<${EmptyState}>Select methods to compare (tick them in the Methods panel).<//>`
        : !segments.length ? html`<${EmptyState}>The chart of the tree's rows, once a process is shown.<//>`
        : html`
          <${Chart} exportRef=${chartRef} option=${option} height=${Math.max(300, chartMethods.length * 28 + 120) + Math.max(0, option.grid.bottom - 40)} />
          <div class="multi-table-box">
            <table class="results multi-table">
              <thead><tr><th>Row</th>${positions.map((k) => html`<th class="num" key=${k} title=${`${methodLabel(info.methods[data.methods[k]])}: each row's share of the total`}>${truncate(title(k), 28)}</th>`)}</tr></thead>
              <tbody>${segments.map((s) => html`
                <tr key=${s.label}><td title=${s.label}>${s.name}</td>${positions.map((k) => html`<td class="num" key=${k} title=${`${fmt(s.impacts[k])} ${unitOf(k)}`}>${pct(share(s, k))}</td>`)}</tr>`)}
              </tbody>
              <tfoot><tr><th>Total</th>${positions.map((k) => html`<th class="num" key=${k}>${fmt(totals[k])} <span class="muted">${unitOf(k)}</span></th>`)}</tr></tfoot>
            </table>
          </div>`}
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
// The control: the type of the filter (a click on its name) and its value, in little room
function CutField({ cut, setCut, what }) {
  const m = LIST_CUTS[cut.mode];
  return html`<span class="cut-field" title=${`${m.hint} (${what})`}>
    <${MenuButton} label=${`${m.label} ▾`} className="cut-mode" title="Type of filter"
      items=${Object.entries(LIST_CUTS).map(([k, q]) => ({ key: k, label: `${cut.mode === k ? "✓ " : "   "}${q.label}`, title: q.hint, run: () => setCut({ mode: k, value: q.default }) }))} />
    <${NumberInput} class="cutoff" value=${cut.value} min=${1} max=${m.max} step=${m.step} onValue=${(v) => setCut({ ...cut, value: v })} aria-label=${`${m.label} ${what}`} />${m.unit && html`<span class="muted">${m.unit}</span>`}
  </span>`;
}

// A list of contributions, largest first, the rest in one *others* row, as a chart and as a list of the same rows
// (``ListView``), with its filter (``cut``) and its export: a click on a bar or a row chooses it in both (the others
// fade). ``items``: the rows the server listed, ``others`` ({ count, impact }) the rest, ``total`` the score the shares
// are of, ``what`` the rows in words; a row: ``name`` its first cell, ``columns`` ({ head, cell, csv }) more before the
// impact, ``below`` the rows opened under it when chosen; ``onOpen(row, event)``: its right-click (Space); ``rowProps``:
// more attributes of a row (what it drags, its title); ``controls``: more of the panel's buttons, before the filter
function ContributionList({ items, others, total, count, what, unitLabel, cut, setCut, keyOf, label, name, chosen, onChoose,
                            head, columns = [], rowProps, onOpen, below, csv, exportName, tableClass = "", controls }) {
  const chartRef = useRef(null);
  const box = useRef(null);
  useEffect(() => { box.current?.querySelector("tr.selected")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [chosen]);
  const share = (v) => pct(total ? v / total : 0);
  const bars = [...items.map((it) => [label(it), it.impact, it]),
    ...(others.count > 0 ? [[`others (${others.count} ${what})`, others.impact, null]] : [])];
  const option = useMemo(() => {
    const o = baseOption();
    o.yAxis = { ...o.yAxis, type: "category", data: bars.map(([n]) => n), inverse: true, triggerEvent: true,
      axisLabel: { ...o.yAxis.axisLabel, width: 240, overflow: "truncate" } };
    o.xAxis = { ...o.xAxis, type: "value", name: unitLabel };
    o.tooltip.valueFormatter = (v) => `${fmt(v)} ${unitLabel} (${share(v)})`;
    o.series = [{ type: "bar", cursor: "pointer", data: bars.map(([, v, it]) => ({ value: v,
        itemStyle: { color: cssVar(!it ? "--muted" : v < 0 ? "--bar-negative" : "--bar"), opacity: chosen != null && !(it && keyOf(it) === chosen) ? 0.35 : 1 } })),
      label: { show: true, position: "right", formatter: (d) => share(d.value), color: cssVar("--muted") } }];
    return o;
  }, [items, others, total, unitLabel, chosen, nameStamp]);
  const exportCsv = () => downloadCsv(`${exportName}.csv`, [...csv.header, ...columns.filter((c) => c.csv).map((c) => c.head), "impact", "share"], [
    ...items.map((it) => [...csv.cells(it), ...columns.filter((c) => c.csv).map((c) => c.csv(it)), it.impact, total ? it.impact / total : 0]),
    ...(others.count > 0 ? [[`${others.count} more`, ...csv.header.slice(1).map(() => ""), ...columns.filter((c) => c.csv).map(() => ""),
      others.impact, total ? others.impact / total : 0]] : [])], [unitLabel]);
  // the others row and the total, under the rows (they are no rows of the list: not filtered, not sorted), under the
  // columns the list shows
  const foot = (shown) => {
    const under = (cells, Cell = "td") => shown.slice(1).map((c) => html`<${Cell} key=${c.key} class=${cells[c.key] !== undefined ? "num" : undefined}>${cells[c.key] ?? ""}<//>`);
    return html`
      ${others.count > 0 && html`<tr class="muted"><td>+ ${others.count} more ${what}</td>${under({ impact: fmt(others.impact), share: share(others.impact) })}</tr>`}
      <tr><th>Total · ${count} ${what}</th>${under({ impact: fmt(total), share: "100%" }, "th")}</tr>`;
  };
  return html`
    <div class="row">${controls}<${CutField} cut=${cut} setCut=${setCut} what=${what} /><${ExportMenu} chart=${chartRef} csv=${exportCsv} name=${exportName} /></div>
    <${Chart} exportRef=${chartRef} option=${option} height=${Math.max(200, bars.length * 26 + 60)}
      onClick=${(e) => { const i = e.componentType === "yAxis" ? bars.findIndex(([n]) => n === e.value) : e.dataIndex; const it = bars[i]?.[2]; if (it) onChoose(it); }} />
    <div ref=${box}>
      <${ListView} columnsKey=${`contributionColumns.${what}`} className=${`contribution-list ${tableClass}`} noun=${what.replace(/s$/, "")} rows=${items} rowKey=${keyOf} foot=${foot}
        selected=${chosen ?? null} onSelect=${onChoose} below=${(it, on) => on && below?.(it)} rowProps=${rowProps} onOpen=${onOpen}
        hint="Click: what it is made of · Right-click or Space: its window" filterLabel=${`Filter the ${what}`}
        columns=${[
          { key: "name", label: head, value: label, cell: name },
          ...columns.map((c) => ({ key: c.head, label: c.head, kind: "num", value: (it) => (c.csv ? c.csv(it) : null), cell: c.cell })),
          { key: "impact", label: unitLabel, kind: "num", title: "Its impact", value: (it) => it.impact },
          { key: "share", label: "Share", kind: "share", title: "Of the score", value: (it) => (total ? it.impact / total : 0) },
        ]} />
    </div>`;
}

// What each process of the product system contributes by its own emissions (the direct contributions, wherever it is in the
// tree): /api/global/contributors with no group (everything is "other"). A click on a process opens the elementary flows
// its contribution is made of.
function ProcessContributions({ info, root, amount, method, onInfo }) {
  const [cut, setCut] = useState({ mode: "top", value: 20 });
  const [chosen, setChosen] = useState(null);  // the activity chosen
  useEffect(() => setChosen(null), [root.index, method]);
  const { data: found, error } = useRequest("/api/global/contributors",
    { root: root.index, amount, groups: {}, flow_groups: {}, order: [], rule: "direct", group: "other", method, cut: apiCut(cut) });
  // the flows of the process chosen: its contribution, reversed
  const inner = useRequest("/api/flows/of-process", chosen === null ? null : { root: root.index, amount, method, activity: chosen, cut: { mode: "top", value: 12 } });
  if (error) return html`<div class="error">${error}</div>`;
  if (!found) return html`<${EmptyState} busy>Computing…<//>`;
  const flowsOf = (c) => (inner.error ? html`<tr class="sub"><td colspan="3" class="error">${inner.error}</td></tr>`
    : !inner.data ? html`<tr class="sub"><td colspan="3"><${EmptyState} busy>Computing…<//></td></tr>`
    : html`${inner.data.flows.map((f) => html`
        <tr class="sub" key=${f.flow}><td>${(({ main, qual }) => html`${main} <span class="muted">${qual}</span>`)(flowTitleNames({ name: f.name, place: f.compartment }))}</td>
          <td class="num">${fmt(f.impact)}</td><td class="num muted" title="Of this process's contribution">${pct(inner.data.total ? f.impact / inner.data.total : 0)}</td></tr>`)}
        ${inner.data.others.count > 0 && html`<tr class="sub muted"><td>+ ${inner.data.others.count} more flows</td><td class="num">${fmt(inner.data.others.impact)}</td><td></td></tr>`}`);
  return html`
    <div class="panel">
      <${ContributionList} items=${found.contributors} others=${found.others} total=${found.total} count=${found.count} what="processes"
        unitLabel=${info.methods[method].unit} cut=${cut} setCut=${setCut} exportName="process-contributions" tableClass="direct-contributions"
        keyOf=${(c) => c.index} label=${processLabel} chosen=${chosen}
        onChoose=${(c) => setChosen(chosen === c.index ? null : c.index)}
        head=${html`Process <span class="muted">· direct contributions</span>`}
        name=${(c) => processCell(c, "loc-chip")}
        rowProps=${(c) => ({ ...dragProcess(c.index), title: `${c.reference_product ?? ""} | ${c.name} | ${c.location}: click for the flows it is made of, right-click for its details` })}
        onOpen=${onInfo && ((c, e) => { const [x, y] = pointOf(e); onInfo(c.index, x, y); })}
        below=${flowsOf} csv=${{ header: ["process", "location"], cells: (c) => [c.name, c.location] }} />
    </div>`;
}

// ---------------------------------------------------------------- grouping panel
const PRESETS = [
  { label: "Transport", rule: { name: "transport", predicate: { field: "name", op: "contains", value: "transport" } } },
  { label: "Electricity", rule: { name: "electricity", predicate: { field: "reference_product", op: "startswith", value: "electricity" } } },
  { label: "Heat & fuels", rule: { name: "heat & fuels", predicate: { any: [
    { field: "reference_product", op: "startswith", value: "heat" },
    { field: "reference_product", op: "regex", value: "^(diesel|petrol|natural gas|hard coal|light fuel oil|heavy fuel oil)" },
  ] } } },
  // ecoinvent 3 has no infrastructure flag: constructions (CPC section 5), equipment and
  // vehicles counted per unit (CPC section 4), and machinery and vehicles inventoried in kg
  { label: "Infrastructure", rule: { name: "infrastructure", predicate: { any: [
    { field: "cpc_section", op: "eq", value: "5" },
    { all: [{ field: "cpc_section", op: "eq", value: "4" }, { field: "unit", op: "eq", value: "unit" }] },
    { field: "reference_product", op: "regex",
      value: "^(tractor|harvester|forestry harvester|agricultural machinery|lorry|bus|locomotive|freight wagon|tram|aircraft|barge|transoceanic|ferry|passenger car|electric bicycle|electric scooter|light commercial vehicle|industrial machine)\\b" },
  ] } } },
  { label: "Waste treatment", rule: { name: "waste treatment", predicate: { field: "activity_type", op: "eq", value: "treatment" } } },
  // Agricultural inputs (ecoinvent CPC classes: 3461-3465 fertilisers, 3466 pesticides)
  { label: "Pesticides", rule: { name: "pesticides", predicate: { any: [
    { field: "cpc", op: "regex", value: "^3466" },
    { field: "reference_product", op: "regex", value: "^pesticide" },
  ] } } },
  { label: "Fertilisers", rule: { name: "fertilisers", predicate: { any: [
    { field: "cpc", op: "regex", value: "^346[1-5]" },
    { field: "reference_product", op: "startswith", value: "packaging, for fertiliser" },
  ] } } },
  // The machines, and the field operations that use them (tillage, sowing, harvesting, …)
  { label: "Agricultural machinery", rule: { name: "agricultural machinery", predicate: { field: "reference_product", op: "regex",
    value: "^(tractor, 4-wheel, agricultural|harvester|agricultural machinery|agricultural trailer|liquid manure tank trailer"
      + "|tillage|sowing|planting|potato planting|harvesting|combine harvesting|fertilising, by|application of plant protection product"
      + "|mowing|mulching|hoeing|haying|swath|baling|bale loading|chopping|fodder loading|potato haulm cutting|furrow"
      + "|field leveling|limestone and gypsum application|liquid manure spreading|solid manure loading and spreading"
      + "|sugarcane (loading|transfer)|transport, tractor and trailer|diesel, burned in agricultural machinery"
      + "|petrol, unleaded, burned in machinery)" } } },
];

const RULES_TIP = "Rules bundle rows into groups, in list order: the first rule that matches takes a process. Shared by all tabs. Numbers never change.";
const RULE_SET_TIP = "A named list of rules. The one in use is shared by all tabs.";

// A rule's query as the builder's conditions (null: it cannot be shown there, as a group made from selected rows)
function queryOf(predicate) {
  const condition = (c) => ({ id: ++conditionIds, field: c.field, op: c.op, value: Array.isArray(c.value) ? c.value.join(", ") : String(c.value ?? "") });
  if (predicate?.field) return { combinator: "all", conditions: [condition(predicate)] };
  const key = predicate?.all ? "all" : predicate?.any ? "any" : null;
  return key && predicate[key].length && predicate[key].every((c) => c.field) ? { combinator: key, conditions: predicate[key].map(condition) } : null;
}

// An eye, crossed out while the rule is switched off
function EyeIcon({ off }) {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true">
      <path d="M1.5 8s2.3-4.5 6.5-4.5S14.5 8 14.5 8 12.2 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="1.9" />
      ${off && html`<path d="M2.5 13.5l11-11" />`}
    </svg>`;
}

// A rule in words, whole (the list shows one line of it, this is its tooltip)
const ruleText = (r) => `${r.target === "flows" ? "flows: " : ""}${r.by ? `group by ${r.by === "name" && r.target === "flows" ? "substance" : r.by}` : `${r.name} ← ${describePredicate(r.predicate)}`}${r.owner ? `, emitted by processes ${describePredicate(r.owner)}` : ""}`
  + ` — ${r.scope === "*" ? "everywhere in the tree" : `under ${r.scope} (this tab only)`}${r.disabled ? ", disabled" : ""}`;
// The chevron after the title of a section's header: down while open, right while folded (drawn by the CSS)
function Chevron({ open }) {
  return html`<span class=${`chevron ${open ? "open" : ""}`} aria-hidden="true"></span>`;
}

// A **section** of a panel or a dialog (docs/glossary.md), as the sections of ``ListView``: a header bar, its title
// then the chevron (down: open), ``count`` only while folded, ``actions`` at the right of the bar, the open content in a
// box joined to the bar. → unfolds it, ← folds it (on its header). ``force`` keeps it open (a rule being edited). Open
// or folded is kept per ``id`` in the browser (``fold.<id>``), or by the owner: ``shown`` / ``setShown(open)``.
function Fold({ id, title, open = true, force = false, count, actions, innerRef, className = "", shown: given, setShown, tip, children }) {
  const [on, setOn] = useState(() => { const v = id ? loadPreference(`fold.${id}`, "") : ""; return v === "" ? open : v === "1"; });
  const shown = (given ?? on) || force;
  const set = (next) => {
    if (force) return;
    if (setShown) setShown(next);
    else { setOn(next); if (id) savePreference(`fold.${id}`, next ? "1" : "0"); }
  };
  const keys = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.key === "ArrowRight" && !shown) || (e.key === "ArrowLeft" && shown)) { e.preventDefault(); e.stopPropagation(); set(!shown); }
  };
  return html`
    <section class=${`fold ${shown ? "open" : ""} ${className}`} ref=${innerRef}>
      <h3 class="fold-head">
        <button type="button" class="fold-toggle" onClick=${() => set(!shown)} onKeyDown=${keys} aria-expanded=${shown} title=${tip || (shown ? "Fold" : "Unfold")}>
          ${title}<${Chevron} open=${shown} />${!shown && count != null && count !== "" && html`<span class="muted section-count">${count}</span>`}</button>
        ${actions && html`<span class="fold-actions">${actions}</span>`}
      </h3>
      ${shown && html`<div class="fold-body">${children}</div>`}
    </section>`;
}

// ``shared``: { set } when the rules are those of a rule set of the workspace
function GroupPanel({ info, rules, setRules, selectedRow, view, setView, shared, extras }) {
  const { editing } = useContext(EditorContext);
  const [editIndex, setEditIndex] = useState(null);  // the rule being changed in the form below, else null
  const [queryLocked, setQueryLocked] = useState(false);  // the rule edited has a query the builder cannot show
  const form = useRef(null);
  const [kind, setKind] = useState("named");
  const [target, setTarget] = useState("processes");  // what the new rule groups: processes or elementary flows
  const flows = target === "flows";
  const [name, setName] = useState("");
  const [by, setBy] = useState("location");
  const [query, setQuery] = useState(() => emptyQuery("name", "contains"));
  const [ownerQuery, setOwnerQuery] = useState(null);  // a flow rule on the emissions of some processes only: their query
  const [ownerLocked, setOwnerLocked] = useState(false);  // the rule edited has an owner query the builder cannot show: kept
  const [preview, setPreview] = useState(null);
  const predicate = useMemo(() => toPredicate(query), [query]);
  const ownerPredicate = useMemo(() => (ownerQuery ? toPredicate(ownerQuery) : null), [ownerQuery]);
  useEffect(() => {
    if (kind !== "named" || !predicate) { setPreview(null); return; }
    const timer = setTimeout(() => request("/api/search", { predicate, limit: 5, target: flows ? "flows" : undefined }).then(setPreview).catch(() => setPreview(null)), 250);
    return () => clearTimeout(timer);
  }, [predicate, kind, flows]);
  const chooseTarget = (next) => {
    setTarget(next);
    setQuery(emptyQuery("name", "contains"));
    setOwnerQuery(null);
    setBy(next === "flows" ? "compartment" : "location");
    setPreview(null);
  };
  // A rule is not in the set twice: a named rule that exists comes as a copy (a number after the name, so a colour of its
  // own), a group-by rule that exists is not added again
  const nameTaken = (n, except = null) => rules.some((r, j) => j !== except && (r.name === n || (r.by && r.by === n)));
  const uniqueName = (base, except = null) => { let n = base, k = 1; while (nameTaken(n, except)) n = `${base} ${++k}`; return n; };
  const add = (rule) => {
    if (rule.by && rules.some((r) => r.by === rule.by && (r.target || "processes") === (rule.target || "processes"))) return;
    setRules([...rules, { scope: "*", ...rule, ...(rule.by ? {} : { name: uniqueName(rule.name) }) }]);
  };
  function addCustom() {
    if (!predicate) return;
    add({ name: name.trim() || describePredicate(predicate), predicate, ...(flows ? { target: "flows" } : {}), ...(flows && ownerPredicate ? { owner: ownerPredicate } : {}) });
    setName("");
    setOwnerQuery(null);
  }
  // Change a rule: its form is the one of a new rule, filled in; the target, the kind and the scope stay as they were
  function startEdit(i) {
    const r = rules[i];
    setEditIndex(i);
    setTarget(r.target === "flows" ? "flows" : "processes");
    if (r.by) {
      setKind("by");
      setBy(r.by);
      setQueryLocked(false);
    } else {
      setKind("named");
      setName(r.name);
      const q = queryOf(r.predicate);
      setQueryLocked(!q);
      setQuery(q || emptyQuery("name", "contains"));
      const owner = r.owner ? queryOf(r.owner) : null;
      setOwnerLocked(!!r.owner && !owner);
      setOwnerQuery(owner);
    }
    setTimeout(() => form.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }
  function stopEdit() {
    setEditIndex(null);
    setQueryLocked(false);
    setOwnerQuery(null);
    setOwnerLocked(false);
    setName("");
    setQuery(emptyQuery("name", "contains"));
  }
  function saveEdit() {
    const r = rules[editIndex];
    const { owner: before, ...rest } = r;
    const owner = r.target === "flows" && !ownerLocked ? (ownerPredicate ?? undefined) : before;
    const next = r.by ? { ...r, by } : { ...rest, name: uniqueName(name.trim() || r.name, editIndex), ...(queryLocked || !predicate ? {} : { predicate }), ...(owner ? { owner } : {}) };
    setRules(rules.map((x, j) => (j === editIndex ? next : x)));
    stopEdit();
  }
  // Esc leaves the change of a rule
  useEffect(() => {
    if (editIndex === null) return;
    const key = (e) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".modal-backdrop")) stopEdit(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [editIndex]);
  // A rule's colour: picked here or in the Settings dialog (kept by the workspace), or the palette's
  const pickColor = (key, color) => extras?.pickColor?.(key, color);
  // Disabling keeps a rule (to switch it back on)
  const toggle = (i, key) => setRules(rules.map((r, j) => {
    if (j !== i) return r;
    const { [key]: on, ...rest } = r;
    return on ? rest : { ...rest, [key]: true };
  }));
  // Drag and drop reordering: the rule dragged and where it would land (before rule `at`)
  const [dragging, setDragging] = useState(null);
  const [dropAt, setDropAt] = useState(null);
  function onDragOver(e, i) {
    if (dragging === null) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    setDropAt(e.clientY < box.top + box.height / 2 ? i : i + 1);
  }
  function onDrop(e) {
    e.preventDefault();
    if (dragging !== null && dropAt !== null && dropAt !== dragging && dropAt !== dragging + 1) {
      const next = rules.filter((_, j) => j !== dragging);
      next.splice(dropAt > dragging ? dropAt - 1 : dropAt, 0, rules[dragging]);
      setRules(next);
    }
    setDragging(null);
    setDropAt(null);
  }

  return html`
    <div class="panel">
      ${extras?.attribution}
      <${Fold} id="active" title="Active rules" actions=${html`<${Popover} text=${RULES_TIP} label="How rules work" />
        ${rules.length > 1 && html`<button class="link" onClick=${() => { setRules([]); stopEdit(); }}>remove all</button>`}`}>
      ${rules.length > 0 && html`
        <${ListView} columnsKey="rulesColumns" className="rules-list" noun="rule" rows=${rules.map((r, i) => ({ r, i }))} rowKey=${({ i }) => i} nameWidth=${120}
          filterLabel="Filter the rules" match=${({ r }) => ruleText(r)}
          onOpen=${({ i }) => startEdit(i)} onUse=${({ i }) => (editIndex === i ? stopEdit() : startEdit(i))}
          hint="Right-click, Space, double-click or Enter: edit it · Drag: reorder (rules apply in list order)"
          rowClass=${({ r, i }) => [r.disabled && "disabled", dragging === i && "dragging", dropAt === i && "drop-before",
            dropAt === i + 1 && i === rules.length - 1 && "drop-after"].filter(Boolean).join(" ")}
          drag=${({ i }) => ({ draggable: rules.length > 1 ? "true" : "false",
            onDragStart: (e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); setDragging(i); },
            onDragOver: (e) => onDragOver(e, i), onDrop, onDragEnd: () => { setDragging(null); setDropAt(null); } })}
          columns=${[
            { key: "rule", label: "Rule", sort: false, value: ({ r }) => ruleText(r), tip: ({ r }) => ruleText(r),
              cell: ({ r }) => html`${rules.length > 1 && html`<span class="grip" aria-hidden="true">⠿</span>`}${r.target === "flows" && "flows: "}${r.by
                ? html`<b>group by ${r.by === "name" && r.target === "flows" ? "substance" : r.by}</b>` : html`<b>${r.name}</b> <small class="muted">← ${describePredicate(r.predicate)}</small>`}`,
              chip: ({ r }) => r.scope !== "*" && html`<span class="loc-chip" title=${`Under ${r.scope}: this tab only`}>this tab</span>` },
            { key: "actions", label: "", kind: "actions", sort: false, width: 112, value: () => "", cell: ({ r, i }) => html`
              ${!(r.target === "flows" && r.by) && colorModeOf(view) === "group" && html`
                <input type="color" class="swatch" value=${colorHex(colorOf(ruleKey(r)))} onClick=${(e) => e.stopPropagation()}
                  onInput=${(e) => pickColor(ruleKey(r), e.target.value)}
                  onContextMenu=${(e) => { e.preventDefault(); e.stopPropagation(); pickColor(ruleKey(r), null); }}
                  title="Colour of this rule's groups in the tree and the charts: click to change, right-click to reset" />`}
              <button class=${`icon-btn ${editIndex === i ? "primary" : ""}`} onClick=${(e) => { e.stopPropagation(); editIndex === i ? stopEdit() : startEdit(i); }}
                aria-label="Edit rule" title="Edit this rule (or right-click it); Esc leaves it">✎</button>
              <button class="icon-btn" onClick=${(e) => { e.stopPropagation(); toggle(i, "disabled"); }} aria-pressed=${!!r.disabled}
                aria-label=${r.disabled ? "Enable rule" : "Disable rule"}
                title=${r.disabled ? "Disabled: apply this rule again" : "Stop applying this rule, keeping it in the list"}><${EyeIcon} off=${!!r.disabled} /></button>
              <button class="icon-btn" onClick=${(e) => { e.stopPropagation(); setRules(rules.filter((_, j) => j !== i)); if (editIndex !== null) stopEdit(); }} aria-label="Remove rule" title="Remove this rule">×</button>` },
          ]} />`}
      <//>
      ${extras?.ruleSet}

      <${Fold} id="quick" title="Quick groups" open=${false}>
        <div class="row">${PRESETS.map((p) => {
          const key = ruleKey(p.rule);
          const used = colorModeOf(view) === "group" && rules.some((r) => !r.disabled && r.target !== "flows" && ruleKey(r) === key);
          const fill = used ? colorOf(key) : null;
          return html`<button style=${used ? { background: fill, borderColor: fill, color: textOn(fill) } : null}
            title=${used ? "In the active rules, in this colour" : undefined} onClick=${() => add(p.rule)}>${p.label}</button>`;
        })}</div>
      <//>

      <${Fold} id="new" title=${editIndex !== null ? "Edit rule" : "New rule"} open=${false} force=${editIndex !== null} innerRef=${form}>
      <div class="row">
        <span class="segmented" role="group" aria-label="What the rule groups">
          <button class=${!flows ? "primary" : ""} aria-pressed=${!flows} disabled=${editIndex !== null} title="Rule on processes" onClick=${() => chooseTarget("processes")}>Processes</button>
          <button class=${flows ? "primary" : ""} aria-pressed=${flows} disabled=${editIndex !== null} title="Rule on elementary flows" onClick=${() => chooseTarget("flows")}>Elementary flows</button>
        </span>
      </div>
      ${kind === "named" ? html`
        <div class="row"><input placeholder="Group name" value=${name} onInput=${(e) => setName(e.target.value)} aria-label="Group name" /></div>
        ${queryLocked
          ? html`<p class="note">This group was made from selected rows or a nested query: only its name can be changed here.</p>`
          : html`<${QueryBuilder} query=${query} setQuery=${setQuery} fields=${(flows ? info.rule_flow_query_fields || info.flow_query_fields : info.rule_query_fields || info.query_fields)} flows=${flows} />`}
        ${flows && ownerLocked && html`<p class="note">Its owning process query cannot be shown here: it is kept as it is.</p>`}
        ${flows && !queryLocked && !ownerLocked && (ownerQuery
          ? html`
            <div class="owner-query" role="group" aria-label="Owning process">
              <div class="row"><span class="view-group-label" title="Only the emissions of the processes that match">Of processes</span>
                <button onClick=${() => setOwnerQuery(null)} aria-label="Any process" title="Any process">×</button></div>
              <${QueryBuilder} query=${ownerQuery} setQuery=${setOwnerQuery} fields=${info.query_fields} flows=${false} />
            </div>`
          : html`<div class="row"><button onClick=${() => setOwnerQuery(emptyQuery("name", "contains"))} title="Only the emissions of some processes">+ Owning process</button></div>`)}
        ${preview && !queryLocked && html`<p class="note" title=${preview.results.slice(0, 3).map((r) => `${r.name} (${r.location})`).join("; ") + (preview.total > 3 ? "…" : "")}>${usesExchange(predicate)
          ? `Matches ${preview.total} ${flows ? "flows" : "processes"}, where their exchange matches. In the rule contribution (By rule, in a tab's Impacts panel) it takes what goes through the exchanges it matches.`
          : `Matches ${preview.total} ${flows ? "flows" : "processes"}`}</p>`}
      ` : html`
        <div class="row"><select value=${by} onChange=${(e) => setBy(e.target.value)} aria-label="Group by field">
          ${(flows ? info.flow_query_fields : info.group_by_fields).map((f) => html`<option value=${f}>${fieldLabel(f, flows)}</option>`)}
        </select></div>`}
      <div class="row">
        ${editIndex !== null
          ? html`<button class="primary" onClick=${saveEdit}>Save rule</button><button onClick=${stopEdit}>Cancel</button>`
          : html`<button class="primary" onClick=${addCustom}>Add rule</button>`}
      </div>
      <//>
    </div>`;
}

// ---------------------------------------------------------------- global grouping panel
// The right-click menu of a process listed in a contribution: go to it in the tree, its window, its exchange of the flow
function useProcessMenu(goTo, onInfo, onExchange) {
  const menu = useContextMenu();
  const open = (e, item) => menu.open(e, [
    { label: "Go to in tree", run: () => goTo(item) },
    { label: "Details…", run: (at) => onInfo(item.index, at.x, at.y) },
    ...(onExchange ? [{ label: "Exchange…", run: (at) => onExchange(item, at) }] : []),
  ]);
  return { open, element: menu.element };
}

// The key of a rule: its name, or the field of a group-by rule (its colour goes by it)
const ruleKey = (r) => r.by || r.name;
// The named rules as the analyses take them: groups of processes, groups of flows (renamed when the name is taken by a
// group of processes), the names of all of them in the order of the rules, and the rule of each group (``ruleOf``: the
// colour of a group is its rule's, whatever its name)
function namedGroups(rules) {
  // a rule on the exchange that brings a row in (avoided products, amounts…) takes the impacts that go through the
  // exchanges it matches
  const active = rules.filter((r) => r.predicate && !r.disabled);
  const groups = Object.fromEntries(active.filter((r) => r.target !== "flows").map((r) => [r.name, r.predicate]));
  const nameOf = (r) => (r.target === "flows" && r.name in groups ? `${r.name} (flows)` : r.name);
  const flowGroups = Object.fromEntries(active.filter((r) => r.target === "flows").map((r) => [nameOf(r), r.predicate]));
  // A flow rule can be on the emissions of some processes only: its predicate on the processes that emit
  const flowOwners = Object.fromEntries(active.filter((r) => r.target === "flows" && r.owner).map((r) => [nameOf(r), r.owner]));
  return { groups, flowGroups, flowOwners, order: active.map(nameOf), ruleOf: Object.fromEntries(active.map((r) => [nameOf(r), ruleKey(r)])) };
}

// The palette of the colours of the rules: a menu (``MenuSelect``), with the first colours of the one chosen. A colour picked on a rule makes
// the palette "Custom" (choosing a palette again clears the colours picked); "Add palette…" makes one of the user's own.
function PaletteSwitch({ palette, setPalette, palettes, addPalette, customized }) {
  const all = { ...RULE_PALETTES, ...Object.fromEntries(Object.entries(palettes).map(([n, colors]) => [n, { label: n, hint: "Your palette", colors }])) };
  const current = all[palette] || RULE_PALETTES.auto;
  const [adding, setAdding] = useState(null);  // the palette being made: { name, colors }
  const choose = (value) => {
    if (value === "__add__") { setAdding({ name: "", colors: PALETTE.slice(0, 5) }); return; }
    if (value !== "__custom__") setPalette(value);
  };
  const strip = (colors) => (colors || [0, 60, 120, 180, 240, 300].map((h) => `hsl(${h} 55% 52%)`)).slice(0, 8);
  return html`
    <div class="view-group" role="group" aria-label="Palette of the rules">
      <span class="view-group-label">Colours</span>
      <${MenuSelect} className="palette-menu" label="Palette of the rules" title=${customized ? "Colours picked on rules" : current.hint}
        value=${customized ? "__custom__" : palette} onChange=${choose}
        options=${[...(customized ? [{ value: "__custom__", label: "Custom", title: "Colours picked on rules" }] : []),
          ...Object.entries(all).map(([key, q]) => ({ value: key, label: q.label, title: q.hint }))]}
        extra=${[{ separator: true }, { label: "Add palette…", title: "A palette of your own colours", run: () => choose("__add__") }]} />
      <span class="palette-strip" aria-hidden="true">${strip(current.colors).map((c) => html`<i style=${{ background: c }}></i>`)}</span>
    </div>
    ${adding && html`
      <div class="view-group palette-form" role="group" aria-label="New palette">
        <input placeholder="Name" value=${adding.name} onInput=${(e) => setAdding({ ...adding, name: e.target.value })} aria-label="Name of the palette" />
        ${adding.colors.map((c, i) => html`<input type="color" class="swatch" key=${i} value=${colorHex(c)} aria-label=${`Colour ${i + 1}`}
          onInput=${(e) => setAdding({ ...adding, colors: adding.colors.map((x, j) => (j === i ? e.target.value : x)) })} />`)}
        <button onClick=${() => setAdding({ ...adding, colors: [...adding.colors, PALETTE[adding.colors.length % PALETTE.length]] })} title="One more colour" aria-label="One more colour">+</button>
        <button class="primary" disabled=${!adding.name.trim()} onClick=${() => { addPalette(adding.name.trim(), adding.colors); setAdding(null); }}>Add</button>
        <button onClick=${() => setAdding(null)}>Cancel</button>
      </div>`}`;
}

// The Rules panel keeps these next to its rules (the attribution, the rule set, the colours picked), made where the picks is known
const ruleExtras = (picks) => ({
  pickColor: picks.pickColor,
  attribution: html`<${AttributionSwitch} rule=${picks.attribution} setRule=${picks.setAttribution} />`,
  ruleSet: html`<div class="view-group rule-set-bar" role="group" aria-label="Rule set">
    <span class="view-group-label">Rule set</span><${SetMenu} picks=${picks} /><${Popover} text=${RULE_SET_TIP} label="What a rule set is" />
  </div>`,
});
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

function GlobalPanel({ info, root, amount, method, rules, view, rule, setRule, onLocate, onInfo }) {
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
  const menu = useProcessMenu(goTo, onInfo);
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

  return html`
    <div class="panel">
      <div class="view-group" role="group" aria-label="Attribution">
        <span class="view-group-label">Attribution rule</span>
        <b>${rule === "first_match" ? "First match" : "Direct"}</b>
        <${AttributionHelp} />
      </div>
      ${error && html`<div class="error">${error}</div>`}
      ${result && html`
        <${Chart} exportRef=${chartRef} option=${option} height=${Math.max(200, entries.length * 34 + 60)}
          onClick=${(e) => choose(e.componentType === "yAxis" ? e.value : e.name)} />
        <table class="results">
          <thead><tr><th>Group <span class="muted">· click to see its processes</span>
            <${ExportMenu} chart=${chartRef} csv=${exportGroups} name="rules-contributions" /></th>
            <th class="num">${unit}</th><th class="num">Share</th></tr></thead>
          <tbody>${entries.map(([n, v]) => html`
            <tr class="clickable ${n === group ? "selected" : ""}" onClick=${() => choose(n)}>
              <td>${n === group ? "▾" : "▸"} ${colorModeOf(view) === "group" && html`<span class="swatch" style=${{ background: colorOfGroup(n) }}></span>`}${n}${n in flowGroups && html` <span class="loc-chip">flows</span>`}</td>
              <td class="num">${fmt(v)}</td><td class="num">${pct(v / total)}</td>
            </tr>`)}
          </tbody>
        </table>`}
      ${group && html`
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
              : `Each process's own emissions${group === "other" && Object.keys(flowGroups).length ? ", without the flows of the flow groups" : ""}.`} Click for its window; right-click or double-click to go to it in the tree.`} />
            <div class="contributors-list">
              <table>
                <thead><tr><th>Process</th><th class="num">${unit}</th><th class="pct">of group</th><th class="pct">of total</th></tr></thead>
                <tbody>
                  ${contributors.contributors.map((c) => html`
                    <tr key=${c.index} ...${dragProcess(c.index)} title=${`${c.reference_product} | ${c.name} | ${c.location}`}
                        onClick=${(e) => e.detail < 2 && onInfo(c.index, e.clientX, e.clientY)}
                        onContextMenu=${(e) => menu.open(e, c)}
                        onDblClick=${() => goTo(c)}>
                      <td>${processCell(c)}</td>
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
        </div>`}
      ${menu.element}
    </div>`;
}

// ---------------------------------------------------------------- coverage of the flows by a method
// What a unit of elementary flows measures: the headings of the lists by unit
const QUANTITIES = {
  kilogram: "Mass", "kilo becquerel": "Radioactivity", "square meter": "Area", "square meter-year": "Land occupation",
  "cubic meter": "Volume", "standard cubic meter": "Volume", "cubic meter-year": "Volume × time", litre: "Volume",
  megajoule: "Energy", "kilowatt hour": "Energy", hectare: "Area", meter: "Length", "meter-year": "Length × time",
  "kilogram day": "Mass × time", hour: "Time", unit: "Items", kilometer: "Length", "ton kilometer": "Transport",
  "metric ton*km": "Transport", "person kilometer": "Transport", "vehicle kilometer": "Transport",
};
// A unit with what it measures, for the Information panel ("kg · mass", "m2·a · land occupation"): by its Brightway name
// (kilogram) or its short form (kg)
function unitWithQuantity(u) {
  if (!u) return "–";
  const full = QUANTITIES[u.toLowerCase()] ? u.toLowerCase() : Object.keys(UNITS).find((k) => UNITS[k] === u);
  const q = full && QUANTITIES[full];
  return q ? `${unit(u)} · ${q.toLowerCase()}` : unit(u);
}
const quantityLabel = (u) => {
  if (!u) return "No unit";
  const q = QUANTITIES[u.toLowerCase()];
  return q ? `${q} (${unit(u)})` : unit(u);
};

// A value that follows ``value`` once it has stopped changing for ``ms`` (what is typed in a search)
function useSettled(value, ms = 250) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

// A method to read the factors of another against (e.g. the one a new method replaces), among ``choices`` (the methods
// ticked in the Methods panel): kept by name, since positions move when a model is rebuilt, and shared by the
// Uncharacterised panels
function useReferenceMethod(info, choices) {
  const [name, setName] = useState(() => { try { return JSON.parse(loadPreference("coverageReference", "null")); } catch { return null; } });
  const k = name ? methodNamed(info, name) : -1;
  const choose = (i) => {
    const n = i >= 0 ? info.methods[i].name : null;
    setName(n);
    savePreference("coverageReference", JSON.stringify(n));
  };
  return [k >= 0 && choices.includes(k) ? k : null, choose];
}

// The model a coverage list is compared with: a menu of the impact models ticked in the Methods panel (but the main
// one), "none" first; the one chosen is ticked
function ReferenceMenu({ info, value, onChange, choices, exclude }) {
  const listed = [...choices].sort((x, y) => x - y).filter((i) => i !== exclude);
  const name = (i) => `${familyKey(info.methods[i])} · ${methodPath(info.methods[i]).rest.slice(1).join(" | ") || familyKey(info.methods[i])}`;
  return html`
    <span class="reference-menu" title=${listed.length ? "Its factors are shown next to the flows: a flow it characterises and the main model does not is likely a gap. The models ticked in the Methods panel."
      : "Tick impact models in the Methods panel to compare with them"}>
      <span class="view-group-label">Compare with</span>
      <${MenuButton} className="" title="Compare with another impact model" label=${html`${value == null ? "none" : truncate(name(value), 48)} ▾`}
        items=${[{ key: "none", label: `${value == null ? "✓ " : ""}None`, run: () => onChange(-1) },
          ...listed.map((i) => ({ key: `m${i}`, label: `${value === i ? "✓ " : ""}${name(i)}`, title: info.methods[i].name.join(" | "), run: () => onChange(i) }))]} />
    </span>`;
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
    match=${(it) => `${it.name} ${it.compartment}`} rowClass=${(it) => (reference != null && it.reference_cf ? "gap" : "")}
    empty=${query ? "No uncharacterised flow matches the filter." : "No flow."}
    onOpen=${onFlowInfo && ((it, e) => { const [x, y] = pointOf(e); onFlowInfo(target(it), { preventDefault() {}, clientX: x, clientY: y }); })}
    onUse=${use && ((it, inTab) => use.flow({ flow: it.flow }, inTab))}
    columns=${[
      { key: "name", label: "Flow", value: (it) => `${it.name} ${it.compartment}`, cell: (it) => html`${it.name} <span class="muted">${it.compartment}</span>`,
        tip: (it) => `${it.name} · ${it.compartment}` },
      { key: "amount", label: "Amount", kind: "num", format: fmtAmount, title: "Amount in the inventory of the process, its product system included", value: (it) => it.amount },
      { key: "unit", label: "Unit", kind: "unit", width: 60, value: (it) => unit(it.unit) },
      { key: "emitters", label: "Processes", kind: "num", format: String, width: 76, title: emittersHead, value: (it) => it.emitters },
      { key: "methods", label: "Models", kind: "num", format: String, width: 66, title: "Impact models of the database with a factor on it", value: (it) => it.methods },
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
          : html`<${CoverageList} groups=${data.units} reference=${ref} info=${info} onFlowInfo=${onFlowInfo} query=${text} setQuery=${setText} tools=${tools}
              emittersHead="Processes of the product system emitting it" />`}`}
    </div>`;
}

// ---------------------------------------------------------------- elementary flow contribution
// The whole inventory of the process, characterised: which substances make the
// score. Clicking a flow lists the processes emitting it.
function FlowContribution({ info, root, amount, method, onLocate, onInfo, onFlowInfo, rules, setRules }) {
  // The rows: by substance, by compartment, by subcompartment, alone or together; none: one row per flow
  const [grouped, setGrouped] = useState({ name: true, compartment: false, subcompartment: false });
  const keys = ["name", "compartment", "subcompartment"].filter((k) => grouped[k]);
  const by = keys.join("+") || "flow";
  const withName = keys.length === 0 || keys.includes("name");
  const things = !keys.length ? "flows" : withName ? "substances" : "groups";
  const [cut, setCut] = useState({ mode: "top", value: 25 });
  const [flow, setFlow] = useState(null);
  const contributorsBox = useRef(null);
  const { data: result, error } = useRequest("/api/flows", { root: root.index, amount, method, by: "flow", ...(keys.length ? { keys } : {}), cut: apiCut(cut) });
  useEffect(() => setFlow(null), [root, by]);
  const label = (it) => (withName && (!keys.length || keys.some((k) => k !== "name")) && it.compartment ? `${it.name} (${it.compartment})` : it.name);
  // Processes emitting the chosen flow (all its compartments, by substance)
  const { data: contributors, error: contributorsError } = useRequest("/api/flows/contributors",
    flow && { root: root.index, amount, method, flows: flow.flows, cut: { mode: "top", value: 50 } });
  useEffect(() => { contributorsBox.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [flow, !!contributors]);

  const goTo = (c) => onLocate(c.index);
  // Right-click a substance or flow: its window (factors, metadata); a process emitting
  // it: also its exchange of that flow (comment, uncertainty)
  const flowTarget = (it) => ({ flow: it.flows[0], flows: it.flows, labels: it.compartments || [it.compartment] });
  const menu = useProcessMenu(goTo, onInfo, (c, at) =>
    onFlowInfo({ flow: c.flow, activities: [c.index], exchange: true }, { preventDefault() {}, clientX: at.x, clientY: at.y }));
  const rowMenu = useContextMenu();
  const methodUnit = info.methods[method].unit;
  const total = result?.total || 0;
  const ofTotal = (v) => pct(total ? v / total : 0);
  const ofFlow = (v) => pct(contributors?.total ? v / contributors.total : 0);
  const keyOf = (it) => it.flows.join(",");
  const choose = (it) => setFlow(flow && keyOf(flow) === keyOf(it) ? null : it);

  return html`
    <div class="panel">
      ${error && html`<div class="error">${error}</div>`}
      ${result && html`
        <${ContributionList} items=${result.items} others=${result.others} total=${total} count=${result.count} what=${things}
          unitLabel=${methodUnit} cut=${cut} setCut=${setCut} exportName="flow-contributions" tableClass="flow-results"
          controls=${html`<div class="view-group" role="group" aria-label="Group by">
            <span class="view-group-label">Group by</span>
            ${[["name", "Substance", "Flows of a substance together"], ["compartment", "Compartment", "By compartment"], ["subcompartment", "Subcompartment", "By subcompartment"]].map(([k, label, hint]) => html`
              <button class=${grouped[k] ? "primary" : ""} aria-pressed=${grouped[k]} title=${hint} onClick=${() => setGrouped({ ...grouped, [k]: !grouped[k] })}>${label}</button>`)}
          </div>`}
          keyOf=${keyOf} label=${label} chosen=${flow && keyOf(flow)} onChoose=${choose}
          head=${html`${!keys.length ? "Flow" : withName ? "Substance" : keys.join(", ")} <span class="muted">· click for the processes emitting it</span>`}
          name=${(it) => html`${it.name} <span class="muted">${it.compartment}</span>`}
          columns=${[{ head: "amount", cell: (it) => (it.unit ? `${fmtAmount(it.amount)} ${unit(it.unit)}` : ""), csv: (it) => it.amount }]}
          rowProps=${() => ({ title: "Click for the processes emitting it, right-click: the flow, or who emits it in this product system" })}
          onOpen=${(it, e) => { const [x, y] = pointOf(e); rowMenu.open({ preventDefault() {}, clientX: x, clientY: y }, [
              { label: "Flow…", title: "The flow: its factors, who emits it, its intensity (Space)", run: (m) => onFlowInfo(flowTarget(it), { preventDefault() {}, clientX: m.x, clientY: m.y }) },
              { label: "Emitted by…", title: "The processes with an exchange of it, in the product system of this process (i)",
                run: (m) => onFlowInfo({ ...flowTarget(it), tab: "emitters" }, { preventDefault() {}, clientX: m.x, clientY: m.y }) },
            ]); }}
          csv=${{ header: ["name", "compartment", "unit"], cells: (it) => [it.name, it.compartment, it.unit] }} />`}
      ${flow && html`
        <div class="contributors" ref=${contributorsBox}>
          <div class="details-head">
            <span class="details-title"><b>${flow.name}</b> <span class="muted">${flow.compartment}</span>${contributors
              ? `: ${contributors.count} ${contributors.count === 1 ? "process" : "processes"} · ${fmt(contributors.total)} ${methodUnit} (${ofTotal(contributors.total)})`
              : " …"}</span>
            ${(() => {
              // A substance: all its compartments, by name; a flow: that flow only
              const rule = by === "name"
                ? { name: flow.name, predicate: { field: "name", op: "eq", value: flow.name }, target: "flows", scope: "*" }
                : { name: `${flow.name} (${flow.compartment})`, predicate: { flows: flow.flows }, target: "flows", scope: "*" };
              const exists = rules.some((r) => r.name === rule.name && r.target === "flows");
              return html`<button disabled=${exists} onClick=${() => setRules([...rules, rule])}
                title="A flow group: in the rule contribution (By rule, in a tab's Impacts panel) it takes these flows from what the process groups leave; in the tree it bundles them under direct emissions">
                ${exists ? "In groups" : "Add as a group"}</button>`;
            })()}
            <button onClick=${() => setFlow(null)} aria-label="Close">×</button>
          </div>
          ${contributorsError && html`<div class="error">${contributorsError}</div>`}
          ${contributors && html`
            <${Popover} text="Processes of the product system emitting it, by their own emissions. Right-click one: go to it in the tree, its details, or its exchange of this flow." label="About the emitters" />
            <div class="contributors-list">
              <table>
                <thead><tr><th>Process</th><th class="num">${unit(flow.unit)}</th><th class="num">${methodUnit}</th><th class="pct">of flow</th><th class="pct">of total</th></tr></thead>
                <tbody>
                  ${contributors.contributors.map((c) => html`
                    <tr key=${c.index} ...${dragProcess(c.index)} title=${`${c.reference_product} | ${c.name} | ${c.location}`}
                        onContextMenu=${(e) => menu.open(e, c)} onDblClick=${() => goTo(c)}>
                      <td>${processCell(c)}</td>
                      <td class="num">${fmtAmount(c.amount)}</td><td class="num">${fmt(c.impact)}</td>
                      <td class="pct">${ofFlow(c.impact)}</td><td class="pct">${ofTotal(c.impact)}</td>
                    </tr>`)}
                  ${contributors.others.count > 0 && html`
                    <tr class="more">
                      <td>+ ${contributors.others.count} more ${contributors.others.count === 1 ? "process" : "processes"}</td><td></td>
                      <td class="num">${fmt(contributors.others.impact)}</td>
                      <td class="pct">${ofFlow(contributors.others.impact)}</td><td class="pct">${ofTotal(contributors.others.impact)}</td>
                    </tr>`}
                </tbody>
              </table>
            </div>`}
        </div>`}
      ${menu.element}
      ${rowMenu.element}
    </div>`;
}

// ---------------------------------------------------------------- portal
// Renders children into a DOM element elsewhere in the page (a tab's slot in the Rules panel, ``groups-<tab id>``), as a
// separate Preact root that keeps its state across re-renders
function Portal({ slot, children }) {
  useEffect(() => {
    const el = document.getElementById(slot);
    if (el) render(h(Fragment, null, children), el);
  });
  useEffect(() => () => {
    const el = document.getElementById(slot);
    if (el) render(null, el);
  }, [slot]);
  return null;
}

// Over the Rules panel while a flow or model tab is in focus: its rules are those of a process tab, the one last in
// focus (``title``: its title, null for a tab with no process yet), or, with no process tab open (``title``
// undefined), what it is for
function PanelsFollow({ title }) {
  if (title === undefined) return html`
    <${EmptyState}>
      <p>This panel follows a process tab: the rules of its tree. A flow or model tab has none.</p>
      <p>Open a process in a tab (the search of the top bar, or <em>Open in new tab</em> on a process) to see them here.</p>
    <//>`;
  const name = title ? `${title.name}${title.location ? ` (${title.location})` : ""}` : "an empty tab";
  return html`<${EmptyState} inline title="A flow or model tab is in focus: this panel is that of a process tab">
    Showing <strong>${name}</strong>, the last process in focus<//>`;
}

// ---------------------------------------------------------------- picks: impact methods and group rules
// The impact methods and the group rules are chosen once for the workspace and shared by all tabs (the Methods and
// Rules panel on the left). The options of the view (display, cut-off, colours, columns…) belong to each tab
// (the view options window, from the tab's row in the Tabs panel or key v). Methods: the *active* method (tree, charts, totals) and the ones *shown together* (the several
// methods chart, the heat map). Rules: named sets, one of them active; rules scoped to a row of one tree stay in
// their tab. Kept per database in ``localStorage``, by method name (positions change when a model is rebuilt).
const PICKS_KEY = `${STORAGE_KEY}.lens`;  // the key of the browser storage keeps its first name
// An option as the preferences keep it (see DEFAULT_VIEW), back to its value (the default when it does not read)
function loadOption(key, fallback) {
  if (typeof fallback === "boolean") return loadPreference(key, fallback ? "1" : "0") === "1";
  if (typeof fallback === "string") return loadPreference(key, fallback);
  try {
    const value = JSON.parse(loadPreference(key, "null"));
    return Array.isArray(value) === Array.isArray(fallback) && value !== null ? value : fallback;
  } catch { return fallback; }
}
const saveOption = (key, value) => savePreference(key, typeof value === "boolean" ? (value ? "1" : "0") : typeof value === "string" ? value : JSON.stringify(value));
const RECIPE_PREFERENCES = { main: "recipeMain", secondary: "recipeSecondary", flowMain: "recipeFlowMain", flowSecondary: "recipeFlowSecondary" };
const preferredView = () => oneGrouping(withOrganize({
  ...Object.fromEntries(Object.entries(DEFAULT_VIEW).map(([key, fallback]) => [key, loadOption(key, fallback)])),
  recipe: Object.fromEntries(Object.entries(RECIPE_PREFERENCES).map(([part, key]) => [part, loadPreference(key, DEFAULT_RECIPE[part])])),
}, { splitByType: loadPreference("splitByType", "0") === "1", ...(loadPreference("organize", "") ? { organize: true } : {}) }));
// The names are not a preference of the tabs any more (the Name display of the picks): ``naming`` and the recipe
// preferences are only read once, to start the picks (namingOf)
function saveViewPreferences({ view, display, orientation, cycles }) {
  for (const key of Object.keys(DEFAULT_VIEW)) if (key !== "naming") saveOption(key, view[key] ?? DEFAULT_VIEW[key]);
  savePreference("display", display);
  savePreference("orientation", orientation);
  savePreference("cycles", cycles ? "on" : "off");
}
const PicksContext = createContext(null);
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const methodNamed = (info, name) => info.methods.findIndex((m) => m.name.join("|") === (name || []).join("|"));
const familyOf = (info, k) => info.methods.flatMap((m, i) => (familyKey(m) === familyKey(info.methods[k]) ? [i] : []));

// The picks of the workspace: what was kept, else that of ``seed`` (the first tab of a workspace saved before the picks)
function initPicks(info, seed) {
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(PICKS_KEY) || "null"); } catch { /* none */ }
  const sameLayout = seed?.layout === info.layout;
  const seeded = (name, k) => { const i = name ? methodNamed(info, name) : -1; return i >= 0 ? i : sameLayout && k < info.methods.length ? k : -1; };
  let method = stored ? methodNamed(info, stored.method) : seed ? seeded(seed.methodName, seed.method) : -1;
  if (method < 0) method = info.default_method;
  const chart = stored ? (stored.chartMethods || []).map((n) => methodNamed(info, n))
    : seed?.chartMethods ? seed.chartMethods.map((k, n) => seeded(seed.chartMethodNames?.[n], k)) : null;
  const seeded_rules = (seed?.rules || []).filter((r) => r.scope === "*");
  const sets = stored?.sets && Object.keys(stored.sets).length ? stored.sets : { Default: seeded_rules.length ? seeded_rules : defaultRules() };
  return {
    method, chartMethods: chart ? chart.filter((k) => k >= 0) : familyOf(info, method), sets, set: stored?.set in sets ? stored.set : Object.keys(sets)[0],
    attribution: stored?.attribution === "direct" ? "direct" : "first_match",  // of the impacts to the rules: the Rules contribution and Compare
    nameFormat: { ...DEFAULT_NAME_FORMAT, ...(stored?.nameFormat || {}) },
    naming: namingOf(stored?.naming),  // the Name display of processes and flows (the Tabs panel)
    palettes: stored?.palettes && typeof stored.palettes === "object" ? stored.palettes : {},  // the user's own: name -> colours
    palette: stored?.palette in RULE_PALETTES || stored?.palette in (stored?.palettes || {}) ? stored.palette : "auto",
    // colours picked for rules, by rule name (or field, for a group-by rule); before, a preference of the tabs' views
    ruleColors: stored?.ruleColors || loadOption("ruleColors", {}),
  };
}
function savePicks(info, picks) {
  try {
    localStorage.setItem(PICKS_KEY, JSON.stringify({ method: info.methods[picks.method]?.name,
      chartMethods: picks.chartMethods.map((k) => info.methods[k]?.name).filter(Boolean), sets: picks.sets, set: picks.set,
      attribution: picks.attribution, nameFormat: picks.nameFormat, naming: picks.naming, palette: picks.palette, palettes: picks.palettes, ruleColors: picks.ruleColors }));
  } catch { /* storage unavailable */ }
}

// A method as the Brightway name (family, category, indicator…) shown in parts: the category as the main text, the indicator
// and what follows in grey, as the products of the explorer
const methodParts = (m) => { const p = methodPath(m); return { family: familyKey(m), main: p.rest[1] ?? p.family, qual: p.indicator }; };
// ``Methods`` summary: the main model, and how many more are shown together
const methodSummary = (info, method, chartMethods) => {
  const m = info.methods[method];
  const more = chartMethods.filter((k) => k !== method).length;
  const p = methodPath(m);
  return `${p.family} · ${p.rest.slice(1).join(" | ") || p.family}${more ? ` (+${more})` : ""}`;
};

// The cycle mark of the impact models of the Methods panel (docs/glossary.md, *Mark*): not shown → ✓ shown together →
// ★ the main model → not shown. The main model is always ticked; unticking it makes the first other ticked model the main
// one, so it needs another ticked. The tick of an impact method's header ticks or unticks its models but the main one,
// which stays ticked. ``makeMain(i)``: a double-click (Enter) on a model.
function modelCycle({ main, setMain, selected, setSelected }) {
  const ticked = new Set(selected);
  const others = selected.filter((i) => i !== main);
  const stateOf = (i) => (i === main ? "main" : ticked.has(i) ? "ticked" : "off");
  const makeMain = (i) => { if (i === main) return; setMain(i); setSelected([...new Set([...selected, main, i])]); };
  const step = (i) => {
    const state = stateOf(i);
    if (state === "off") setSelected([...selected, i]);
    else if (state === "ticked") makeMain(i);
    else if (others.length) {
      setMain([...others].sort((a, b) => a - b)[0]);
      setSelected(others);
    }
  };
  const setAll = (indices, on) => setSelected(on ? [...new Set([...selected, ...indices])] : selected.filter((i) => i === main || !indices.includes(i)));
  const TITLES = {
    off: "Not shown: click to show it together with the others",
    ticked: "Shown together with the others: click to make it the main model",
    main: others.length ? "The main model (single indicator, tree, charts, comparison): click to untick it"
      : "The main model (single indicator, tree, charts, comparison): tick another model to untick this one",
  };
  const mark = { kind: "cycle", state: (r) => stateOf(r.key), step: (r) => step(r.key), setAll: (rows, on) => setAll(rows.map((r) => r.key), on),
    title: (r) => TITLES[stateOf(r.key)], label: (r) => `${methodLabel(r.model)}: ${{ off: "not shown", ticked: "shown together", main: "the main model" }[stateOf(r.key)]}` };
  return { mark, makeMain };
}

// The Methods panel of the left sidebar: the name display, the impact models (the cycle: ✓ shown together, ★ the main
// model; a right-click or Space opens the impact model window, ``onModel(i, x, y)``; a double-click or Enter makes it the
// main model), *Add impact methods*. ``note``: what a change here applies to.
function MethodMenu({ info, method, setMethod, chartMethods, setChartMethods, note, format, setFormat, adder, onModel }) {
  const rows = useMemo(() => info.methods.map((model, i) => ({ key: i, model })), [info]);
  const { mark, makeMain } = modelCycle({ main: method, setMain: setMethod, selected: chartMethods, setSelected: setChartMethods });
  return html`
    <div class="sidebar-menu">
      ${note && html`<p class="note">${note}</p>`}
      ${format && html`<${Fold} id="nameformat" title="Name display" open=${false}
        actions=${html`<${Popover} text="How a method is named in titles, headers, files and the several-methods charts" label="About the name" />`}>
        <div class="view-group" role="group" aria-label="Name format">
          <span class="segmented">
            ${[["parts", "Parts", "Pick the parts"], ["custom", "Custom", "Your format"]].map(([k, label, hint]) => html`
              <button class=${format.mode === k ? "primary" : ""} title=${hint} onClick=${() => setFormat({ ...format, mode: k })}>${label}</button>`)}
          </span>
        </div>
        ${format.mode === "parts" ? html`
          <div class="row">
            ${[...(info.methods.some((m) => methodPath(m).source) ? [["source", "Source", "ecoinvent-3.10.1: the release the method came with"]] : []),
              ["family", "Family", "EF v3.1"], ["category", "Category", "Climate change"], ["indicator", "Indicator", "GWP100"], ["unit", "Unit", "kg CO₂ eq"]].map(([k, label, hint]) => html`
              <label title=${hint}><input type="checkbox" checked=${format[k]} onChange=${(e) => setFormat({ ...format, [k]: e.target.checked })} /> ${label}</label>`)}
          </div>` : html`
          <div class="row">
            <input class="recipe-input" value=${format.recipe} onInput=${(e) => setFormat({ ...format, recipe: e.target.value })} aria-label="Format of the method names" />
          </div>
          <div class="row tokens">
            ${METHOD_TOKENS.map((t) => html`<button class="token" onClick=${() => setFormat({ ...format, recipe: `${format.recipe} {${t}}`.trim() })}>{${t}}</button>`)}
            <button onClick=${() => setFormat({ ...format, recipe: DEFAULT_NAME_FORMAT.recipe })} title="The default format">Default</button>
          </div>`}
        <p class="note">${methodTitle(info.methods[method])}</p>
      <//>`}
      <${Fold} id="impactmodels" className="impact-models" title="Impact models" open=${true}
        actions=${html`<${Popover} text="Click a model's box in turn (or x): ✓ shown together, in the multi indicator charts and the matrix; ★ the main model, for the single indicator, the tree and the charts (the one before stays ticked); again to untick it (the first other ticked model becomes the main one). A double-click (or Enter) makes a model the main one; a right-click (or Space) opens its impact model window. The box of an impact method ticks or unticks all its models." label="Legend of the impact models" />`}>
        <${ImpactModelList} rows=${rows} mark=${mark} rowClass=${(r) => (r.key === method ? "current" : "")}
          foldedAtFirst=${(family) => family !== familyKey(info.methods[method])} onUse=${(r) => makeMain(r.key)}
          onOpen=${onModel ? (r, e) => { const [x, y] = pointOf(e); onModel(r.key, x, y); } : null}
          hint=${`${onModel ? "Right-click or Space: its impact model window · " : ""}Double-click or Enter: make it the main model`} />
        ${adder && html`<${AddMethods} info=${info} ...${adder} />`}
      <//>
    </div>`;
}

// More impact methods for the open database, from its Brightway project: their factors are read and only their impacts
// computed (the model is not built again). ``onAdded``: the server's model has them, the page reads its info again.
function AddMethods({ info, origin, onAdded }) {
  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState(null);
  const [error, setError] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  const [job, setJob] = useState(null);
  const [biosphere, setBiosphere] = useState(null);
  useEffect(() => {
    if (!open) return;
    const q = new URLSearchParams({ folder: origin.folder, project: origin.project });
    serverRequest(`/api/brightway/methods?${q}`).then((r) => { setBiosphere(r.biosphere); setListing([...r.methods, ...(r.library || [])].filter((m) => methodNamed(info, m.name) < 0)); })
      .catch((e) => setError(e.message));
  }, [open, info]);
  useEffect(() => {
    if (job?.status !== "running" || !job.id) return;
    const timer = setTimeout(() => serverRequest(`/api/jobs/${job.id}`).then((j) => {
      setJob(j);
      if (j.status === "done") { setChosen(new Set()); onAdded(); }
    }).catch((e) => setJob({ status: "failed", error: e.message })), 700);
    return () => clearTimeout(timer);
  }, [job]);
  const names = (listing || []).filter((m) => chosen.has(methodKey(m.name))).map((m) => m.name);
  const running = job?.status === "running";
  const add = () => {
    setJob({ status: "running", message: "Starting…" });
    serverRequest("/api/methods/add", { key: DATABASE, methods: names }).then(setJob).catch((e) => setJob({ status: "failed", error: e.message }));
  };
  if (!open) return html`
    <p class="note"><button class="link" onClick=${() => setOpen(true)}
      title=${`Methods of ${origin.project} and of the methods library that this database was not built with`}>Add impact methods…</button></p>`;
  return html`
    <h3 class="fold-head">Add impact methods
      <${Popover} label="About adding methods" text=${`The methods of the project ${origin.project} and of the Methods library (Projects) that this database was not built with. Only their impacts are computed (the model is not built again): seconds, plus a few for each method on a large database. They are added for all the databases of the project.`} />
      <button class="link" onClick=${() => setOpen(false)} aria-label="Close">×</button></h3>
    ${error && html`<div class="error">${error}</div>`}
    ${!listing ? !error && html`<${EmptyState} busy>Reading the impact methods of the project…<//>`
      : !listing.length ? html`<p class="muted small">The database has all the impact methods of ${origin.project} and of the methods library.</p>` : html`
        <${ImpactModelList} methods=${listing} chosen=${chosen} setChosen=${setChosen} />
        <${LibraryCoverage} methods=${listing} chosen=${chosen} biosphere=${biosphere} />
        <div class="row">
          <button class="primary" disabled=${!names.length || running} onClick=${add}>
            ${running ? "Adding…" : `Add ${names.length || ""} ${names.length === 1 ? "method" : "methods"}`}</button>
          ${running && html`<span class="spinner" aria-hidden="true"></span><span class="muted small">${job.message}</span>`}
          ${job?.status === "done" && html`<span class="muted small">${job.message}</span>`}
        </div>`}
    ${job?.status === "failed" && html`<div class="error">${job.error}</div>`}`;
}

// The rule sets of the workspace: the one in use, new / copy / rename / delete. ``note``: what a change here applies to.
function SetMenu({ picks, onEdit }) {
  const names = Object.keys(picks.sets);
  const ask = (text, value = "") => { const name = window.prompt(text, value); return name && name.trim() ? name.trim() : null; };
  const rules = (n) => `${n} ${n === 1 ? "rule" : "rules"}`;
  return html`<${MenuSelect} className="rule-set-menu" label="Rule set" title=${RULE_SET_TIP} value=${picks.set}
    options=${names.map((name) => ({ value: name, label: name, hint: rules(picks.sets[name].length) }))} onChange=${(name) => picks.chooseSet(name)}
    extra=${[
      { separator: true },
      { label: "New…", title: "A new rule set, empty", run: () => { const n = ask("Name of the new rule set"); if (n) picks.addSet(n, false); } },
      { label: "Copy…", title: "A new rule set with the rules of this one", run: () => { const n = ask("Name of the copy", `${picks.set} copy`); if (n) picks.addSet(n, true); } },
      { label: "Rename…", run: () => { const n = ask("New name of the rule set", picks.set); if (n && n !== picks.set) picks.renameSet(n); } },
      { label: "Delete…", danger: true, disabled: names.length < 2, title: names.length < 2 ? "The only rule set: make another first" : "Delete this rule set",
        run: () => window.confirm(`Delete the rule set ${picks.set}? The tabs that follow it move to another set.`) && picks.deleteSet() },
      ...(onEdit ? [{ separator: true }, { label: `Edit the rules of ${picks.set}…`, run: onEdit }] : []),
    ]} />`;
}

// A label with the letter of its shortcut ``k`` underlined while the pointer is on its button (``.has-key``)
const KeyedLabel = ({ label, k }) => {
  const i = label.toLowerCase().indexOf(k);
  return i < 0 ? label : html`${label.slice(0, i)}<u class="key-hint">${label[i]}</u>${label.slice(i + 1)}`;
};
// ---------------------------------------------------------------- panel bars
// The icons of the panels, which a panel bar shows in place of their names when it is too narrow for them (16 × 16
// paths, drawn with the current colour)
const CIRCLE = (x, y, r) => `M${x + r} ${y}a${r} ${r} 0 1 1 ${-2 * r} 0a${r} ${r} 0 1 1 ${2 * r} 0`;
const DROP = "M8 2.2c2.4 2.9 4 5.1 4 7.1a4 4 0 0 1-8 0c0-2 1.6-4.2 4-7.1z";
const PANEL_ICONS = {
  explore: "M2.5 2.5h4v3h-4zM9.5 7h4v3h-4zM9.5 11.5h4v2.5h-4zM4.5 5.5v7h5M4.5 8.5h5",
  exchanges: "M2.5 5h10M10 2.5 12.5 5 10 7.5M13.5 11h-10M6 8.5 3.5 11 6 13.5",
  impacts: "M2.5 13.5h11M4.5 13V8M7.5 13V3.5M10.5 13V9.5M13.5 13V6.5",
  users: "M8 13.5V5.5M5 8.5l3-3 3 3M3 2.5h10",
  alternatives: "M2.5 5.5h10l-2.5-2.5M13.5 10.5h-10l2.5 2.5",
  information: `${CIRCLE(8, 8, 5.8)}M8 7.2v4M8 4.9v.2`,
  factors: "M3 3.5h10M3 8h7M3 12.5h4",
  emitters: "M2.5 13.5V7.5l3.5 2v-2l3.5 2V3h3.5v10.5z",
  same: `${CIRCLE(5.8, 9, 3.3)}${CIRCLE(10.2, 7, 3.3)}`,
  multi: "M3 13.5V2.5h3.5v11zM9.5 13.5V2.5H13v11zM3 6.5h3.5M3 10h3.5M9.5 5h3.5M9.5 9h3.5",
  process: "M2.5 3.5h11M2.5 8h7.5M2.5 12.5h4",
  flow: DROP,
  uncharacterised: `${DROP}M2.5 13.5l11-11`,
  rule: "M2.5 3h11l-4.3 5.2v4.6l-2.4 1.4v-6z",
  tabs: "M2.5 4.5h11v9h-11zM2.5 7h11M6.5 4.5V7",
  methods: "M2.5 12a5.5 5.5 0 0 1 11 0M8 12l2.8-3.8",
  cascade: "M2.5 13.5V4h2.5v9.5zM6.2 4h2.5v3.5H6.2zM9.9 7.5h2.5v2.5H9.9zM2.5 13.5h11",
  matrix: "M2.5 2.5h11v11h-11zM2.5 6.2h11M2.5 9.8h11M6.2 2.5v11M9.8 2.5v11",
};
function PanelIcon({ name }) {
  return html`<svg class="panel-icon" width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d=${PANEL_ICONS[name] || PANEL_ICONS.information} /></svg>`;
}
// The one panel bar: the panels of a window, a sidebar or Compare, or the sub-panels of a panel. ``panels``: { id, label,
// count, icon, tip }; ← → choose the previous or the next panel, the focus staying on the bar (``onKeyDown``: keys of the
// bar's own, before those: ↓ into the panel). Too narrow for the names, it shows the icons (each name in its tooltip).
// ``tools``: buttons at its right end (the left sidebar's hide button); ``barRef``: the bar's element.
function PanelBar({ panels, current, setCurrent, label = "Panels", className = "", sub = false, barRef, onKeyDown, tools }) {
  const own = useRef(null);
  const bar = barRef || own;
  const [narrow, setNarrow] = useState(false);
  const need = useRef(0);  // the width the names take, measured while they show
  const names = panels.map((p) => `${p.label}${p.count ?? ""}`).join("|");
  useLayoutEffect(() => { setNarrow(false); }, [names]);  // other names: measured again
  useLayoutEffect(() => {
    const list = bar.current?.querySelector(".panel-bar-list");
    if (!list) return;
    const fit = () => {
      if (!narrow) { need.current = list.scrollWidth; if (list.scrollWidth > list.clientWidth + 1) setNarrow(true); }
      else if (list.clientWidth >= need.current) setNarrow(false);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(list);
    return () => observer.disconnect();
  }, [narrow, names]);
  const keys = (e) => {
    onKeyDown?.(e);
    if (!e.defaultPrevented) tabKeys(panels.map((p) => p.id), current, setCurrent)(e);
  };
  return html`
    <div class=${`panel-bar ${sub ? "sub-panel-bar" : ""} ${narrow ? "narrow" : ""} ${className}`} ref=${bar}>
      <div class="panel-bar-list" role="tablist" aria-label=${label} onKeyDown=${keys}>
        ${panels.map((p) => {
          const active = p.id === current;
          const name = p.count !== undefined && p.count !== null ? `${p.label} · ${p.count}` : p.label;
          const props = { key: p.id, role: "tab", "aria-selected": active, tabindex: active ? 0 : -1, class: active ? "active" : "",
            "aria-label": narrow ? name : undefined, onClick: () => setCurrent(p.id) };
          const content = narrow ? html`<${PanelIcon} name=${p.icon} />${p.count !== undefined && p.count !== null && html`<span class="panel-count">${p.count}</span>`}` : name;
          return p.tip ? html`<${TabButton} ...${props} tip=${narrow ? `${name}: ${p.tip}` : p.tip}>${content}<//>`
            : html`<button ...${props} title=${narrow ? name : undefined}>${content}</button>`;
        })}
      </div>
      ${tools}
    </div>`;
}
// ←/→ on a panel bar: the previous or the next panel, the focus staying on the bar
const tabKeys = (ids, current, setCurrent) => (e) => {
  if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  e.preventDefault();
  e.stopPropagation();
  const next = ids[(ids.indexOf(current) + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length];
  const bar = e.currentTarget;
  setCurrent(next);
  setTimeout(() => bar.querySelector("button.active")?.focus(), 0);
};
// The left sidebar, where the processes (the processes of the tabs, their amounts, what is compared), the impact
// methods and the group rules are chosen: *Processes*, *Methods* and *Rules* (the rule sets and the rules). The rules
// shown are those of the tab in focus, which its own component puts in its slot (``groups-<tab id>``); in Compare mode
// they are those of the workspace's set (``view``: a tab's view, where the colours picked for rules are kept).
// ``focusedTab``: the process tab whose rules are shown, ``follow``: the line that says so when it is not the tab in focus.
function LeftSidebar({ info, picks, tab, setTab, tabs, focusedTab, follow, comparing, view, compareTabs, flowTabs = [], compare, setCompare, paneApi, floatApi, onCollapse, adder, onModel }) {
  const methods = picks.method < info.methods.length;
  return html`
    <${PanelBar} className="sidebar-bar" label="Panels of the left sidebar" current=${tab} setCurrent=${setTab}
      panels=${[["processes", "Tabs", "tabs"], ["methods", "Methods", "methods"], ["groups", "Rules", "rule"]].map(([id, label, icon]) => ({ id, label, icon, tip: PANEL_TIPS[id] }))}
      tools=${html`<button class="collapse-side" onClick=${onCollapse} title="Hide the left sidebar (Ctrl/⌘ + ←)" aria-label="Hide the left sidebar"><${SidebarIcon} open left /></button>`} />
    <div class="panel" style=${{ display: tab === "processes" ? "" : "none" }}>
      <${TabsPanel} tabs=${compareTabs} flowTabs=${flowTabs} compare=${compare} setCompare=${setCompare} paneApi=${paneApi} floatApi=${floatApi}
        naming=${picks.naming} setNaming=${picks.setNaming} />
    </div>
    <div class="panel methods-panel" style=${{ display: tab === "methods" ? "" : "none" }}>
      ${methods && html`<${MethodMenu} info=${info} method=${picks.method} setMethod=${picks.setMethod} chartMethods=${picks.chartMethods} setChartMethods=${picks.setChartMethods}
        format=${picks.nameFormat} setFormat=${picks.setNameFormat} adder=${adder} onModel=${comparing ? null : onModel} />`}
    </div>
    <div class="groups-panel" style=${{ display: tab === "groups" ? "" : "none" }}>
      ${comparing && view && html`<${GroupPanel} info=${info} rules=${picks.rules} setRules=${picks.setRules} selectedRow=${null} view=${view.view} setView=${view.setView}
        shared=${{ set: picks.set }} extras=${ruleExtras(picks)} />`}
      ${!comparing && follow}
      ${tabs.map((id) => html`<div key=${id} id=${`groups-${id}`} class="groups-slot" style=${{ display: id === focusedTab && !comparing ? "" : "none" }}></div>`)}
    </div>`;
}

// ---------------------------------------------------------------- view options (a window per process tab)
// Children drawn in a box of the page itself, as BodyPortal, but presses in it reach the page: the menus inside (Save ▾,
// By…) close on a press elsewhere in it. The window of a tab's view options shows even while its tab is hidden.
function PagePortal({ children }) {
  const host = useRef(null);
  if (!host.current) host.current = document.createElement("div");
  useEffect(() => {
    document.body.appendChild(host.current);
    return () => { render(null, host.current); host.current.remove(); };
  }, []);
  useEffect(() => { render(children, host.current); });
  return null;
}
// The icon of the view options (sliders), on each process of the Tabs panel
function SlidersIcon() {
  return html`
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
      <path d="M2.5 4H4M7 4h6.5M2.5 8H9M12 8h1.5M2.5 12h3M8.5 12h5" />
      <circle cx="5.5" cy="4" r="1.5" /><circle cx="10.5" cy="8" r="1.5" /><circle cx="7" cy="12" r="1.5" />
    </svg>`;
}
// Where the view options of a tab open when asked by the keyboard (v): beside its button in the Tabs panel when
// it is in sight, else near the top left of the workspace
function viewOptionsPlace(id) {
  const button = document.querySelector(`[data-view-options="${CSS.escape(id)}"]`);
  const r = button?.getBoundingClientRect();
  return r && r.width ? [r.right, r.top - 8] : [Math.round(window.innerWidth / 4), 96];
}
// The view options of a process tab: Display, Cut-off, Organise by, Group by, Color by, Rows, with Reset and
// Save ▾. Drawn by the tab (``TabTree``), which gives the options (``children``) and the buttons (``actions``).
function ViewOptionsWindow({ target, win, title, actions, onClose, children }) {
  return html`
    <${ToolWindow} target=${target} win=${win} label="View options" className="view-options-window" width=${430} onClose=${onClose} onBack=${null}
      head=${{ name: "View options", subtitle: title }} tools=${actions}>${children}<//>`;
}

// ---------------------------------------------------------------- process view (one tab)
// The tree that takes keyboard navigation: the one clicked last (several can be visible in pane)
let keyboardOwner = null;
const TAB_API = {};  // tab id -> { view, setView } of the tab: the comparison's group rules take their colours from a view
const WINDOW_OPENERS = {};  // tab id -> the function that opens the window of the object of the tab (a process, a flow) at (x, y): the Tabs panel
const MODEL_WINDOW_OPENERS = {};  // tab id (process, flow or model tab) -> the function that opens the impact model window of a method (the Methods panel)
const ROOT_SETTERS = {};  // tab id -> the function that makes a process the process of the tab (the search in the top bar)
const VIEW_OPTIONS_OPENERS = {};  // process tab id -> the function that opens the window of the tab's view options at (x, y): the Tabs panel, key v
// ``initial``: { state } a saved view, { inherit, root? } settings taken from another tab,
// or { defaultRoot: true } (first start: the model's default process)
// ``float``: a floating window of the workspace (App: { win, target, onClose, onBack, onDock, follow, useInTab, … }),
// else a tab: the same process window, with the same tree and panels
function TabTree({ id, info, initial, visible, onSave, onTitle, onOpenTab, onNewTab, onCloseTab, float }) {
  const windows = useContext(WindowsContext);
  // Edit mode: merges, custom names and replaced suppliers only change how the view looks, not the data: they are
  // left out (and kept in the tab, for the view mode); pins, cut-off and groups stay
  const editor = useContext(EditorContext);
  const editing = editor.editing;
  const box = useRef(null);
  const treeSection = useRef(null);
  // Keyboard navigation: the row the arrows move from (and its position, kept when it
  // disappears, e.g. moved to others) and the start of a Shift+arrow range
  const cursor = useRef({ id: null, index: 0 });
  const anchor = useRef(null);
  // Set by o / m / g: once the rows are back, select the cursor row, or the row now at its
  // position (moved to others, unmerged, ungrouped), so that the keys keep going
  const followCursor = useRef(false);
  const [root, setRoot] = useState(null);
  const [amount, setAmount] = useState(1);
  // The method(s) and the group rules are those of the workspace (the picks), shared by all tabs. The tab keeps the rules
  // scoped to a row of its tree, which mean nothing to the others. The explorer of a window takes the method of the tab
  // and has rules of its own.
  const picks = useContext(PicksContext);
  const [ownRules, setOwnRules] = useState([]);
  const method = picks.method;
  const chartMethods = picks.chartMethods;
  const rules = useMemo(() => [...picks.rules, ...ownRules], [picks.rules, ownRules]);
  function setRules(next) {
    const list = typeof next === "function" ? next(rules) : next;
    if (list.length > rules.length && view.groupByRules === false) {
      setView({ ...view, groupByRules: true });
      setUndo({ message: "Group by rules is on again: the rule you added groups the tree." });
    }
    const shared = list.filter((r) => r.scope === "*");
    if (!sameJson(shared, picks.rules)) picks.setRules(shared);
    setOwnRules(list.filter((r) => r.scope !== "*"));
  }
  // The options of the view (cut-off, display, colours, columns…; not the names: see viewNaming) are the tab's own; the ones of the last tab
  // changed are the preferences that a new tab starts with
  const [cutoff, setCutoffState] = useState(DEFAULT_CUTOFF);
  // Never under 0 (nor not a number, from an old or hand-edited save): 0 is the least, all rows with an impact shown
  const setCutoff = (v) => setCutoffState(Number.isFinite(+v) && +v > 0 ? +v : 0);
  const [cutoffBasis, setCutoffBasis] = useState("parent");
  const [ownView, setView] = useState(() => preferredView());
  // The names follow the Name display of the workspace (the Tabs panel), not the tab: ``view.naming`` and
  // ``view.recipe`` come from the picks, for every reader of the view
  const view = useMemo(() => ({ ...ownView, ...viewNaming(picks?.naming || DEFAULT_NAMING) }), [ownView, picks?.naming]);
  const [display, setDisplay] = useState(() => loadPreference("display", "list"));
  const [orientation, setOrientation] = useState(() => loadPreference("orientation", "horizontal"));
  const [cycles, setCycles] = useState(() => loadPreference("cycles", "off") === "on");
  // kept once changed, not at the first render (the defaults of a first start are not written: see DEFAULT_VIEW_COLUMNS)
  const viewChanged = useRef(false);
  useEffect(() => {
    if (!viewChanged.current) { viewChanged.current = true; return; }
    saveViewPreferences({ view, display, orientation, cycles });
  }, [view, display, orientation, cycles]);
  const [undo, setUndo] = useState(null);
  // The members of its others, merged and group rows: tool windows of its own (``useWindowStack``); the objects (a
  // process, a flow, a model, an exchange) open in the floating windows of the workspace (``WindowsContext``), or, in a
  // floating window, in place (← comes back)
  const stack = useWindowStack();
  const floating = stack.floating;
  const infoTarget = floating.find((p) => !p.pinned)?.target || (windows?.unpinnedOpen(float?.key) ? {} : null);
  const openInfo = (target) => {
    if (target.bundle) return stack.open(target);
    const next = withContext(target);
    return float ? float.follow(next) : windows.open(next, id);
  };
  // What the window of a row needs of this tree goes along: an exchange, its row's place in the tree; a flow, the
  // process of this window as its scope
  function withContext(target) {
    const { row } = target;
    if (target.exchange && row) {
      const path = [];
      for (let r = row; r; r = rowsById.get(r.parent)) if (r.meta && r.kind === "process") path.unshift(r.meta.name);
      return { ...target, context: { parents: row.kind === "process" ? suppliedTo(row, rowsById) : [], path, rootImpact,
        renamed: target.direct ? rowsById.get(row.parent)?.custom : row.custom } };
    }
    if (target.flow !== undefined && !target.scope && root) return { ...target, scope: { index: root.index, name: root.name, location: root.location, amount } };
    return target;
  }
  // Without a key: the windows not pinned (its own, and the workspace's but this one)
  const closeInfo = (key) => { stack.close(key); if (!key) windows?.closeUnpinned(float?.key); };
  const [focus, setFocus] = useState(null);
  const focusTimer = useRef(null);
  const [expanded, setExpanded] = useState(new Set());
  const [pinned, setPinned] = useState(new Set());
  const [others, setOthers] = useState(new Set());
  const [merges, setMerges] = useState([]);
  const [ungrouped, setUngrouped] = useState(new Set());  // "group by product" rows the user ungrouped
  const [undoSteps, setUndoSteps] = useState([]);  // states before the changes, the last one undone first
  // Inputs replaced by another supplier: {row id of the input: activity index}
  const [substitutions, setSubstitutions] = useState({});
  const [selection, setSelection] = useState(new Set());
  const [rawData, setData] = useState({ methods: [], rows: [] });
  // Custom row names (labelKey → name), part of the tab's view; applied to the rows here
  // so that the tree, the windows and the chart all read them
  const [labels, setLabels] = useState({});
  const [renaming, setRenaming] = useState(null);
  const allData = useMemo(() => {
    const rows = withLabels(rawData.rows, editing ? {} : labels);
    return { ...rawData, rows: organizing(view) ? splitRows(rows, view) : rows };
  }, [rawData, labels, editing, view.organize, view.organizeFlows]);
  // Hide others: the others rows are left out of the list, the tree and the Sankey (the chart keeps them)
  const data = useMemo(() => (view.hideOthers ? { ...allData, rows: withoutOthers(allData.rows) } : allData),
    [allData, view.hideOthers]);
  const [error, setError] = useState(null);
  // The sub-panel of the window's Impacts panel (Process, Flow, Uncharacterised, Rules), kept by the tab
  const [contributionTab, setContributionTab] = useState("characterisation");
  // The window of the view options (the Tabs panel's button, key v): { x, y, rect, pinned }, or null
  const [optionsWindow, setOptionsWindow] = useState(null);
  const openViewOptions = (x, y) => setOptionsWindow((p) => ({ x, y, rect: p?.rect ?? null, pinned: p?.pinned ?? false }));
  useEffect(() => {
    // key v: the tab in focus (``detail.id``), else the tree clicked last
    const show = (e) => (e.detail?.id ?? keyboardOwner) === id && openViewOptions(...viewOptionsPlace(id));
    document.addEventListener("lca:custom-view", show);
    return () => document.removeEventListener("lca:custom-view", show);
  }, [id]);
  const [groupName, setGroupName] = useState("");

  useEffect(() => {
    if (initial?.state?.root) restoreTab(initial.state);
    else startTab();
  }, []);
  useEffect(() => onTitle(id, root), [root]);

  // Where a saved process is in this database: { target, same }, same when it is still
  // at its saved position, else found by name and location; null when it is not there
  async function locateRoot(saved) {
    if (saved.index < info.activities) {
      const there = await request(`/api/activity/${saved.index}`);
      if (there.name === saved.name && there.location === saved.location) return { target: saved, same: true };
    }
    const found = await request("/api/search", { text: "", predicate: { all: [
      { field: "name", op: "eq", value: saved.name }, { field: "location", op: "eq", value: saved.location }] }, limit: 1 });
    return found.results.length ? { target: found.results[0], same: false } : null;
  }

  // A tab of the saved workspace. Its state refers to activities, flows and methods by position:
  // when the database was rebuilt since with another layout (positions may have moved), the
  // process and methods are found again by name, and what refers to other positions
  // (expanded rows, pins, moved rows, merges, names, groups of this tree) is not restored.
  // Tabs saved before layouts were recorded: as long as the process did not move.
  async function restoreTab(saved) {
    const sameLayout = saved.layout === info.layout;
    const found = sameLayout ? { target: saved.root, same: true } : await locateRoot(saved.root).catch(() => null);
    if (!found) {
      startTab();
      setError(`${saved.root.name} (${saved.root.location}), the process of this tab, is not in this database any more.`);
      return;
    }
    const { target } = found;
    const same = found.same && (sameLayout || !saved.layout);
    setRoot(target); setAmount(saved.amount ?? 1);
    setCutoff(saved.cutoff ?? DEFAULT_CUTOFF); setCutoffBasis(saved.cutoffBasis || "parent");
    setOwnRules(same ? (saved.rules || []).filter((r) => r.scope !== "*") : []);
    setExpanded(new Set(same ? saved.expanded : [String(target.index)]));
    setPinned(new Set(same ? saved.pinned || [] : []));
    setOthers(new Set(same ? saved.others || [] : []));
    setMerges(same ? saved.merges || [] : []);
    setUngrouped(new Set(same ? saved.ungrouped || [] : []));
    setSubstitutions(same ? saved.substitutions || {} : {});
    setLabels(same ? saved.labels || {} : {});
    if (!same) setUndo({ message: "This database was rebuilt since the tab was saved: expansions, pins, moved rows, merges and names were not restored." });
  }

  function startTab() {
    const i = info;
    // A new tab keeps the cut-off of the tab it was opened from (the method and the rules are the workspace's); the
    // explorer of a window starts with the rules it is given
    const base = initial?.inherit;
    if (base) {
      setCutoff(base.cutoff ?? DEFAULT_CUTOFF);
      setCutoffBasis(base.cutoffBasis || "parent");
    }
    if (initial?.root) selectRoot(initial.root);
    else if (initial?.defaultRoot && i.default_root) selectRoot(i.default_root);
    else document.querySelector(".top-bar .fu-input input")?.focus({ preventScroll: true });
  }

  {
    ROOT_SETTERS[id] = (r) => { keyboardOwner = id; selectRoot(r); };
    WINDOW_OPENERS[id] = (x, y) => root && openInfo({ index: root.index, row: null, x, y });
    MODEL_WINDOW_OPENERS[id] = (category, x, y) => openInfo({ category, x, y });
    VIEW_OPTIONS_OPENERS[id] = openViewOptions;
    TAB_API[id] = { view, setView };
  }
  function selectRoot(r) {
    setRoot(r);
    setExpanded(new Set([String(r.index)]));
    setPinned(new Set());
    setOthers(new Set());
    setMerges([]);
    setUngrouped(new Set());
    setSubstitutions({});
    setOwnRules([]);
    setSelection(new Set());
    setUndo(null);
  }

  // Pins are exceptions to one cut-off, and moved rows mix with the cut-off rows in
  // "others": a new cut-off starts from a clean slate, with an undo.
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const describeCustom = (p, o) => [p.size && `${plural(p.size, "pinned row")}`, o.size && `${plural(o.size, "row")} moved to others`].filter(Boolean).join(" and ");
  function changeCutoff(next, basis = cutoffBasis) {
    if (pinned.size || others.size) {
      setUndo({ message: `Cut-off changed: ${describeCustom(pinned, others)} reset.`, undoable: true });
      setPinned(new Set());
      setOthers(new Set());
    }
    setCutoff(next);
    setCutoffBasis(basis);
  }
  // Switching the mode keeps the number between the two shares (total, parent); else the
  // default of the new mode (a count of rows for "top")
  function changeCutoffMode(mode) {
    const shares = ["total", "parent"];
    const keep = shares.includes(mode) && shares.includes(cutoffBasis);
    changeCutoff(keep ? cutoff : CUTOFF_DEFAULTS[mode], mode);
  }
  // Back to the plain tree: collapsed, no pins or moved rows, no groups (rules, quick
  // groups, group by product), no merges and no custom names; the notice can undo it all
  function resetView() {
    const removed = [describeCustom(pinned, others), ownRules.length && plural(ownRules.length, "grouping rule"),
      merges.length && plural(merges.length, "merge"), view.groupProducts && "group by product",
      Object.keys(substitutions).length && plural(Object.keys(substitutions).length, "replaced input"),
      Object.keys(labels).length && plural(Object.keys(labels).length, "custom name")].filter(Boolean).join(", ");
    setUndo({ message: `View reset${removed ? ` (${removed} removed)` : ""}${picks.rules.length ? `; the rule set ${picks.set} of the workspace stays (Rules panel)` : ""}.`,
      undoable: !!removed });  // folding alone is no step to undo
    setExpanded(new Set([String(root.index)]));
    setPinned(new Set());
    setOthers(new Set());
    setOwnRules([]);
    setMerges([]);
    setUngrouped(new Set());
    setSubstitutions({});
    setLabels({});
    if (view.groupProducts) setView({ ...view, groupProducts: false });
    setSelection(new Set());
    closeInfo();
  }
  // Undo: each change of the tree, groups, pins, names and settings is a step. Expanding and
  // collapsing are no steps of their own: they are kept with the step they fall in. A functional
  // unit's first change has nothing to go back to (no step), so a new tab starts without steps.
  const edits = { root, amount, method, cutoff, cutoffBasis, chartMethods, rules, pinned: [...pinned], others: [...others],
    merges, substitutions, labels, ungrouped: [...ungrouped], view };
  const editKey = JSON.stringify(edits);
  const expandedKey = JSON.stringify([...expanded]);
  const undoBase = useRef(null);  // the state seen last: { key, edits, expanded }
  useEffect(() => {
    const before = undoBase.current;
    undoBase.current = { key: editKey, edits, expanded: [...expanded] };
    if (before && before.key !== editKey && before.edits.root) setUndoSteps((steps) => [...steps.slice(-99), before]);
  }, [editKey, expandedKey]);
  // Ctrl+Z and the Undo buttons: back to the state before the last change
  function undoLast() {
    const step = undoSteps[undoSteps.length - 1];
    if (!step) return false;
    setUndoSteps(undoSteps.slice(0, -1));
    undoBase.current = step;
    const e = step.edits;
    setRoot(e.root); setAmount(e.amount);
    {
      picks.setMethod(e.method); picks.setChartMethods(e.chartMethods);
      const shared = e.rules.filter((r) => r.scope === "*");
      if (!sameJson(shared, picks.rules)) picks.setRules(shared);
    }
    setOwnRules(e.rules.filter((r) => r.scope !== "*"));
    setCutoff(e.cutoff); setCutoffBasis(e.cutoffBasis); setView(e.view);
    setPinned(new Set(e.pinned)); setOthers(new Set(e.others)); setMerges(e.merges); setSubstitutions(e.substitutions); setLabels(e.labels);
    setUngrouped(new Set(e.ungrouped)); setExpanded(new Set(step.expanded)); setSelection(new Set());
    return true;
  }

  const viewState = (exp = expanded) => ({
    root: [root.index], amount, expanded: [...exp], rules: [...(view.groupByRules === false ? [] : rules), ...flowRulesOf(view)], cutoff: cutoffValue(cutoff, cutoffBasis), cutoff_basis: cutoffBasis, method, methods: chartMethods,
    pinned: [...pinned], others: [...others], merges: editing ? [] : merges, ungrouped: [...ungrouped],
    substitutions: editing ? {} : substitutions, group_products: view.groupProducts, collapse_singletons: view.collapseSingletons,
    colour_rules: rules,
    attribution: picks.attribution,
  });

  useEffect(() => {
    if (!root || !info) return;
    let cancelled = false;
    request("/api/rows", viewState())
      .then((d) => { if (!cancelled) { setData(d); setError(null); } })
      .catch((e) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [root, amount, method, picks.attribution, cutoff, cutoffBasis, expanded, rules, chartMethods, pinned, others, merges, ungrouped, substitutions, ...TREE_OPTIONS.map((k) => view[k]), info, editing]);
  // The tab's state is kept for the next visit (renaming does not reload the rows)
  useEffect(() => {
    if (!root || !info) return;
    onSave(id, { root, amount, method, cutoff, cutoffBasis, expanded: [...expanded], rules, chartMethods, ...pick(view, TREE_OPTIONS), pinned: [...pinned], others: [...others], merges, ungrouped: [...ungrouped], substitutions, labels,
      layout: info.layout, methodName: info.methods[method]?.name, chartMethodNames: chartMethods.map((k) => info.methods[k]?.name) });
  }, [root, amount, method, cutoff, cutoffBasis, expanded, rules, chartMethods, ...TREE_OPTIONS.map((k) => view[k]), pinned, others, merges, ungrouped, substitutions, labels, info]);
  function startRename(row) {
    if (editing || !labelKey(row)) return;
    // The tree and Sankey views have no inline editor: ask
    if (display !== "list") {
      const name = window.prompt("Rename (empty: original name)", rowNames(row, rowsById, view).main);
      if (name !== null) rename(row, name);
    } else setRenaming(row.id);
  }
  function rename(row, name) {
    setRenaming(null);
    if (name === null) return;
    const key = labelKey(row);
    const next = { ...labels };
    const original = baseRowNames(row, rowsById, view).main;
    if (!name.trim() || name.trim() === original) delete next[key];
    else next[key] = name.trim();
    setLabels(next);
  }

  const rootImpact = data.rows[0]?.impacts[0] || 0;
  const rowsById = useMemo(() => new Map(data.rows.map((r) => [r.id, r])), [data]);
  useEffect(() => {
    setSelection((sel) => {
      const shown = [...sel].filter((id) => rowsById.has(id));
      return shown.length === sel.size ? sel : new Set(shown);
    });
  }, [rowsById]);
  const selectedRows = [...selection].map((id) => rowsById.get(id)).filter(Boolean);
  const selectedTotals = selectedProcessTotals(rowsById, selection);
  const siblings =selectedRows.length >= 2 && selectedRows.every((r) => ownerOf(r) === ownerOf(selectedRows[0]))
    && !ownerOf(selectedRows[0]).includes("/g:");
  const canGroup = siblings && (selectedRows.every((r) => r.kind === "process") || selectedRows.every((r) => r.kind === "flow"));
  // Groups of processes carry their members' products, so they can be merged too: one
  // group alone (turned into a merged process), or with sibling processes
  const mergeable = (r) => r.kind === "process" || r.kind === "merged" || (r.kind === "group" && r.products);
  const canMerge = (siblings && selectedRows.every(mergeable))
    || (selectedRows.length === 1 && selectedRows[0].kind === "group" && !!selectedRows[0].products);
  const mergeSelected = () => mergeRows(selectedRows);
  // Merges come before rules, so a merged group's rule no longer claims its members; a
  // manual group of this parent has no use left and is removed
  function mergeRows(rows) {
    const scope = ownerOf(rows[0]);
    const products = [...new Set(rows.flatMap((r) => (r.products || [productOf(r.id)])))];
    // Merging a merged row with more processes replaces its merge
    setMerges([...merges.filter((m) => m.scope !== scope || !m.products.some((p) => products.includes(p))), { scope, products }]);
    const groups = rows.filter((r) => r.kind === "group");
    const manual = new Set(groups.map(manualRuleFor).filter((i) => i >= 0));
    if (manual.size) setRules(rules.filter((_, j) => !manual.has(j)));
    const mergedId = `${scope}/m:${[...products].sort((a, b) => a - b).join("+")}`;
    if (groups.some((g) => g.expanded)) {
      const groupIds = new Set(groups.flatMap((g) => [g.id, `!${g.id}`]));
      setExpanded(new Set([...[...expanded].filter((id) => !groupIds.has(id)), mergedId]));
    }
    setSelection(new Set());
    return mergedId;
  }
  function unmerge(row) {
    setMerges(merges.filter((m) => !(m.scope === ownerOf(row) && m.products.length === row.products.length
      && m.products.every((p) => row.products.includes(p)))));
  }
  // An input supplied by another activity (a saved view). Keyed by the input's row id without
  // the replacement.
  function revertInput(row) {
    const rest = { ...substitutions };
    delete rest[row.replaced];
    setUndo({ message: `Supplier of ${rowNames(row, rowsById, view).main} back to the original.`, undoable: true });
    setSubstitutions(rest);
  }

  function toggle(rows) {
    // Same semantics as View.expand / View.collapse ("!" marks a group collapsed on purpose);
    // several rows for a node of the tree view's cycles mode, shown in several places
    const next = new Set(expanded);
    for (const row of Array.isArray(rows) ? rows : [rows]) {
      if (row.expanded) {
        next.delete(row.id);
        if (row.kind === "group") next.add(`!${row.id}`);
      } else {
        next.delete(`!${row.id}`);
        next.add(row.id);
      }
    }
    setExpanded(next);
  }
  function select(row, additive) {
    // Clicking the only selected row again unselects it (closes the others panel)
    if (!additive && selection.size === 1 && selection.has(row.id)) { setSelection(new Set()); return; }
    const next = new Set(additive ? selection : []);
    additive && selection.has(row.id) ? next.delete(row.id) : next.add(row.id);
    setSelection(next);
    cursor.current = { id: row.id, index: data.rows.indexOf(row) };
    if (!additive) anchor.current = row.id;
  }
  // ``target``: { flow, flows?, activities? } (activities whose exchange of the flow is shown)
  const showFlowInfo = (target, e) => { e.preventDefault(); openInfo({ ...target, x: e.clientX, y: e.clientY }); };
  // The window of a row: a process (or direct emissions: its emitter), a flow, or the
  // members of a bundle (others, merged, group); null when there is nothing to show
  // ``exchange``: a process's exchange (comment, uncertainty) rather than its activity
  function infoTargetOf(row, exchange = false) {
    if (row.kind === "others" || row.kind === "merged" || row.kind === "group") return { bundle: row.id };
    if (row.kind === "flow") return { flow: row.flow.index, activities: (row.emitters || []).map((m) => m.index), exchange };
    return row.meta ? { index: row.meta.index, row, direct: row.kind === "direct", exchange } : null;
  }
  function showInfo(row, e, exchange = false) {
    e.preventDefault();
    // A right-click opens the window of the row's process or flow, as everywhere; its exchange is its (i) (or i)
    const target = infoTargetOf(row, exchange);
    if (target) openInfo({ ...target, x: e.clientX, y: e.clientY });
  }
  // A visible row, or one bundled in an others row (bundle windows follow the rows)
  const findRow = (rowId) => rowsById.get(rowId) || data.rows.flatMap((r) => r.members || []).find((m) => m.id === rowId);
  // Open the tree down to a process found elsewhere (Whole product system panel)
  async function goTo(product, context = {}) {
    try {
      const found = await request("/api/locate", { ...viewState(), product, ...context });
      const target = found.path[found.path.length - 1];
      setUndo({
        message: `Opened the tree at ${target.name} (${target.location}), ${found.path.length - 1} levels down along its largest supply path${found.found ? "" : " — shown as far as merged rows allow"}.`,
      });
      setExpanded(new Set(found.expanded));
      setPinned(new Set(found.pinned));
      setOthers(new Set(found.others));
      setFocus(found.target);
      clearTimeout(focusTimer.current);
      focusTimer.current = setTimeout(() => setFocus(null), 4000);
      setError(null);
    } catch (e) { setError(e.message); }
  }
  function groupSelected() { return groupRows(selectedRows); }
  // A group of sibling rows. Its name: the typed one; else the product name when the processes all
  // deliver one product; else "group N". A default name already in use gets a number.
  function groupRows(members) {
    const parent = ownerOf(members[0]);
    const sameProduct = members.every((r) => r.kind === "process") && members.every((r) => productNameOf(r) === productNameOf(members[0]));
    let name = groupName.trim();
    if (!name) {
      const base = sameProduct ? productNameOf(members[0]) : `group ${rules.filter((r) => r.predicate?.products || r.predicate?.flows).length + 1}`;
      name = base;
      for (let n = 2; rules.some((r) => r.scope === parent && r.name === name); n++) name = `${base} ${n}`;
    }
    const rule = members[0].kind === "flow"
      ? { predicate: { flows: members.map((r) => r.flow.index) }, target: "flows" }
      : { predicate: { products: members.map((r) => productOf(r.id)) } };
    setRules([...rules, { name, ...rule, scope: parent }]);
    setExpanded(new Set([...expanded, `${parent}/g:${name}`]));
    setSelection(new Set());
    setGroupName("");
    return `${parent}/g:${name}`;
  }
  const unpin = (row) => { const next = new Set(pinned); next.delete(row.id); setPinned(next); };
  // Out of others: no longer moved there, and pinned in case it is below the cut-off
  function pin(ids) {
    setOthers(new Set([...others].filter((id) => !ids.includes(id))));
    setPinned(new Set([...pinned, ...ids]));
  }
  function moveToOthers(ids) {
    setOthers(new Set([...others, ...ids]));
    const nextPinned = new Set(pinned);
    ids.forEach((id) => nextPinned.delete(id));
    setPinned(nextPinned);
    setSelection(new Set());
  }
  const movableSelection = selectedRows.filter(movable);
  // The × (move to others) or pin of one of several selected rows is the one of all of them
  const ofSelection = (ids, keep) => (ids.length === 1 && selection.size > 1 && selection.has(ids[0])
    ? movableSelection.filter(keep).map((r) => r.id) : ids);
  const moveSelectedToOthers = (ids) => moveToOthers(ofSelection(ids, (r) => !inOthers(r)));
  const pinSelected = (ids) => pin(ofSelection(ids, inOthers));
  // A bundle that disappeared (all its members shown, unmerged, ungrouped) closes its window
  useEffect(() => {
    const live = (p) => !p.target.bundle || findRow(p.target.bundle);
    stack.keep(live);
  }, [floating, data]);
  const manualRuleFor = (groupRow) => rules.findIndex((r) => r.predicate && !r.disabled && r.scope === ownerOf(groupRow) && `${ownerOf(groupRow)}/g:${r.name}` === groupRow.id);
  // A group that can be ungrouped: one of a rule, or one of "group by product"
  const ungroupable = (groupRow) => !!groupRow.by_product || manualRuleFor(groupRow) >= 0;
  // A group made by a rule that cannot be undone from the row ("group by" rules): it stays while the rule is active
  const groupLocked = (groupRow) => groupRow.kind === "group" && !ungroupable(groupRow);
  function ungroup(groupRow) {
    if (groupRow.by_product) { setUngrouped(new Set([...ungrouped, groupRow.id])); return; }
    const i = manualRuleFor(groupRow);
    if (i >= 0) setRules(rules.filter((_, j) => j !== i));
  }
  // Put an ungrouped "group by product" back: its members are bundled again
  const regroup = (groupId) => setUngrouped(new Set([...ungrouped].filter((id) => id !== groupId)));
  // Turning "group by product" on starts from a clean slate: the groups ungrouped before are grouped again
  const setDisplayView = (next) => { if (next.groupProducts && !view.groupProducts) setUngrouped(new Set()); setView(next); };
  // Saved views store names (method, process) as well as positions: node ids are
  // positions in the model, valid only for the model the view was saved from.
  // Version 2: ``cutoff`` is a fraction, as in the API (the page shows a percentage; version 1 stored it)
  function viewFile() {
    return {
      format: "lca_viewer view", version: 2,
      model: { title: info.title, activities: info.activities },
      root, amount, method: info.methods[method].name, chartMethods: chartMethods.map((k) => info.methods[k].name),
      cutoff: +cutoffValue(cutoff, cutoffBasis).toFixed(8), cutoffBasis, expanded: [...expanded], rules, pinned: [...pinned], others: [...others], merges, ungrouped: [...ungrouped], substitutions, labels,
      display: { ...pick(view, Object.keys(DEFAULT_VIEW)), recipe: view.recipe },
    };
  }
  function exportView() {
    const name = root ? `${root.name}-${root.location}`.replace(/[^\w.-]+/g, "_").slice(0, 60) : "view";
    download(`lca-view-${name}.json`, JSON.stringify(viewFile(), null, 2), "application/json");
  }
  async function copyView() {
    try { await navigator.clipboard.writeText(JSON.stringify(viewFile(), null, 2)); setUndo({ message: "View copied to the clipboard as JSON." }); }
    catch { setError("The browser did not allow copying to the clipboard."); }
  }
  // The settings of a first start (the view of this tab, and the method, the rules and the names of the workspace)
  function loadDefaults() {
    setView({ ...DEFAULT_VIEW, recipe: { ...DEFAULT_RECIPE } });
    setDisplay("list");
    setCutoff(DEFAULT_CUTOFF);
    setCutoffBasis("parent");
    picks.resetDefaults();
    setUndo({ message: "Default settings loaded." });
  }
  async function loadView(file) {
    try {
      const saved = JSON.parse(await file.text());
      if (!saved.root || !Array.isArray(saved.expanded)) throw new Error("This file is not a saved view.");
      // Same process at the same position: everything applies; otherwise find it by name
      const found = await locateRoot(saved.root);
      if (!found) throw new Error(`${saved.root.name} (${saved.root.location}) is not in this database.`);
      const { target, same: sameModel } = found;
      // The method, the models shown together and the rules of the file are the workspace's now (the rules as a set of their own)
      {
        const named = (names) => (names || []).map((n) => methodNamed(info, n)).filter((i) => i >= 0);
        if (saved.method && methodNamed(info, saved.method) >= 0) picks.setMethod(methodNamed(info, saved.method));
        if (saved.chartMethods && named(saved.chartMethods).length) picks.setChartMethods(named(saved.chartMethods));
        const shared = (saved.rules || []).filter((r) => r.scope === "*");
        if (shared.length && !sameJson(shared, picks.rules)) picks.loadSet(file.name.replace(/\.json$/i, "").replace(/^lca-view-/, ""), shared);
      }
      setUndo({
        message: `View loaded from ${file.name}: its settings, rules and methods${sameModel ? "" : " — saved from another model: expansions, pins, moved rows, merges and names were not restored"}.`,
      });
      setRoot(target);
      setAmount(saved.amount ?? 1);
      // A share is saved as a fraction (version 2), "top n" as its count
      setCutoff(saved.cutoff === undefined ? DEFAULT_CUTOFF : saved.cutoffBasis === "top" || saved.version < 2 ? saved.cutoff : +(saved.cutoff * 100).toFixed(6));
      setCutoffBasis(saved.cutoffBasis || "parent");
      setOwnRules(sameModel ? (saved.rules || []).filter((r) => r.scope !== "*") : []);
      setExpanded(new Set(sameModel ? saved.expanded : [String(target.index)]));
      setPinned(new Set(sameModel ? saved.pinned || [] : []));
      setOthers(new Set(sameModel ? saved.others || [] : []));
      setMerges(sameModel ? saved.merges || [] : []);
      setUngrouped(new Set(sameModel ? saved.ungrouped || [] : []));
      setSubstitutions(sameModel ? saved.substitutions || {} : {});
      setLabels(sameModel ? saved.labels || {} : {});
      if (saved.display) {
        // Views saved before the columns menu have a Comments switch
        const { comments, ...display } = saved.display;
        setView(oneGrouping(withOrganize({ ...DEFAULT_VIEW, recipe: display.recipe || view.recipe, ...pick(display, Object.keys(DEFAULT_VIEW)),
          ...(!display.columns && comments ? { columns: [...DEFAULT_COLUMNS, "comment"] } : {}) }, display)));
      }
      setSelection(new Set());
      setError(null);
    } catch (e) {
      setError(`Could not load the view: ${e.message}`);
    }
  }

  // Enter or a double-click on a row of the tree (Ctrl/⌘: in a new tab): a process becomes the process of the tab, a flow
  // opens in a flow tab (a process tab cannot show it); a bundle has nothing to use. True when it was used
  function useRow(row, inTab = false) {
    if (row.kind === "process" && row.meta) {
      if (inTab) onOpenTab(id, row.meta);
      else if (row.meta.index !== root?.index) { closeInfo(); selectRoot(row.meta); }
      return true;
    }
    if (row.kind === "flow" && row.flow && tabUse) { tabUse.flow({ flow: row.flow.index }, inTab); return true; }
    return false;
  }
  // Keys on the selected row (see docs/ui.md); returns true when the key was used
  function onTreeKey(e) {
    const rows = data.rows;
    if (visible && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z") return undoLast();
    const inTab = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === "Enter";  // the process in a new tab
    if (!visible || !rows.length || ((e.ctrlKey || e.metaKey) && !inTab) || e.altKey) return false;
    const typed = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    // The tree view with the root on top: ←/→ go across the processes (the siblings), and ↑/↓ collapse/expand (↓ goes
    // on to the first child, ↑ to the parent). They are handled as the keys of the list, which expands with → and
    // collapses with ←, and moves with ↓/↑.
    const vertical = display === "graph" && orientation === "vertical";
    const across = vertical && (typed === "ArrowLeft" || typed === "ArrowRight");
    const key = !vertical ? typed
      : across ? (typed === "ArrowRight" ? "ArrowDown" : "ArrowUp")
        : typed === "ArrowDown" ? "ArrowRight" : typed === "ArrowUp" ? "ArrowLeft" : typed;
    // t: a new tab like this one; w: close this tab (the tabs of the workspace, not the windows')
    if ((key === "t" || key === "w") && !e.shiftKey) {
      if (key === "t") onNewTab(id); else onCloseTab(id);
      return true;
    }
    const found = rows.findIndex((r) => r.id === cursor.current.id);
    const row = rows[found >= 0 ? found : Math.min(cursor.current.index, rows.length - 1)];
    const moveTo = (r) => {
      cursor.current = { id: r.id, index: rows.indexOf(r) };
      anchor.current = r.id;
      setSelection(new Set([r.id]));
      closeInfo();
    };
    // After g / m the new group or merged row is selected, so that the same key undoes it
    const selectNew = (rowId) => {
      cursor.current = { id: rowId, index: found };
      anchor.current = rowId;
      setSelection(new Set([rowId]));
    };
    if (key === "Escape") {
      if (infoTarget || !selection.size) return false;  // windows close themselves
      setSelection(new Set());
      return true;
    }
    // Nothing selected yet (or the row is gone): the arrows start from the last position
    if (found < 0 || !selection.size) {
      if (!key.startsWith("Arrow")) return false;
      moveTo(row);
      return true;
    }
    if ((key === "ArrowDown" || key === "ArrowUp") && e.shiftKey) {
      // Extend over siblings only: what Group and Merge act on
      const siblings = rows.filter((r) => r.parent === row.parent);
      const next = siblings[siblings.indexOf(row) + (key === "ArrowDown" ? 1 : -1)];
      if (!next) return true;
      const start = siblings.findIndex((r) => r.id === anchor.current);
      const from = start >= 0 ? start : siblings.indexOf(row);
      const to = siblings.indexOf(next);
      setSelection(new Set(siblings.slice(Math.min(from, to), Math.max(from, to) + 1).map((r) => r.id)));
      if (start < 0) anchor.current = row.id;
      cursor.current = { id: next.id, index: rows.indexOf(next) };
      return true;
    }
    switch (key) {
      case "ArrowDown":
      case "ArrowUp": {
        const next = across
          ? (() => { const siblings = rows.filter((r) => r.parent === row.parent); return siblings[siblings.indexOf(row) + (key === "ArrowDown" ? 1 : -1)]; })()
          : rows[found + (key === "ArrowDown" ? 1 : -1)];
        if (next) moveTo(next);
        else if (key === "ArrowUp") {  // above the top row: the panel selection (Process, Used by…)
          setSelection(new Set());
          treeSection.current?.closest(".docked-window")?.querySelector(".panel-bar button.active")?.focus();
        }
        return true;
      }
      case "ArrowRight":
        // Expand; if already open, go to the first child
        if (row.expandable && !row.expanded) toggle(row);
        else if (rows[found + 1]?.parent === row.id) moveTo(rows[found + 1]);
        return true;
      case "ArrowLeft":
        // Collapse; if already closed, go to the parent
        if (row.expandable && row.expanded) toggle(row);
        else if (rowsById.has(row.parent)) moveTo(rowsById.get(row.parent));
        return true;
      case " ":
      case "i": {
        // Space: the row's window (the activity); i: its exchange (info: comment, uncertainty)
        if (infoTarget) { closeInfo(); return true; }
        const el = treeSection.current?.querySelector(`[data-id="${CSS.escape(row.id)}"]`)?.getBoundingClientRect();
        showInfo(row, { preventDefault() {}, clientX: el ? el.left + 40 : 200, clientY: el ? el.bottom : 200 }, key === "i");
        return true;
      }
      case "o":
        // Inside an expanded others row, o pins (takes out of others) instead
        if (movableSelection.length && movableSelection.every(inOthers)) pin(movableSelection.map((r) => r.id));
        else if (movableSelection.length) { followCursor.current = true; moveToOthers(movableSelection.filter((r) => !inOthers(r)).map((r) => r.id)); }
        return true;
      case "m":
        if (editing) return true;
        followCursor.current = true;
        if (selectedRows.length === 1 && row.kind === "merged") unmerge(row);
        else if (canMerge) selectNew(mergeSelected());
        else followCursor.current = false;
        return true;
      case "r":
        if (!editing && selectedRows.length === 1) startRename(row);
        return true;
      case "e":
        // Edit mode: the form of the process (its exchanges, products, documentation)
        if (!editing || selectedRows.length !== 1 || row.kind !== "process" || !row.meta) return false;
        editor.openForm({ edit: { database: row.meta.database, code: row.meta.code } });
        return true;
      case "Enter":
        // The process becomes the process of the tab (a flow opens in a flow tab); with Ctrl/⌘ in a new tab instead
        if (selectedRows.length !== 1) return false;
        return useRow(row, inTab);
      case "g":
        followCursor.current = true;
        if (selectedRows.length === 1 && row.kind === "group" && ungroupable(row)) ungroup(row);
        else if (selectedRows.length === 1 && row.kind === "process") {
          // One process: its product group back if it was ungrouped; else its same-named siblings grouped
          const same = rows.filter((r) => r.kind === "process" && r.parent === row.parent && productNameOf(r) === productNameOf(row));
          if (row.regroup) regroup(row.regroup);
          else if (same.length > 1) selectNew(groupRows(same));
          else followCursor.current = false;
        }
        else if (canGroup) selectNew(groupSelected());
        else followCursor.current = false;
        return true;
      default:
        return false;
    }
  }
  const treeKey = useRef(onTreeKey);
  treeKey.current = onTreeKey;
  useEffect(() => {
    const onKey = (e) => {
      // Another floating window that has the focus has its own keys; so has a row of a panel of this window (the
      // window's keys, ``dockedKeys``), floating or docked
      const own = box.current?.contains(e.target);
      if (keyboardOwner !== id || e.target.closest?.("input, textarea, select, [contenteditable], .window > .window-header, .window > .panel-bar, .window > .info-body")
        || (!own && e.target.closest?.(".floating-window"))) return;
      // A tree button clicked last (▸, a chip) would also react to Space
      if (document.activeElement?.tagName === "BUTTON" && treeSection.current?.contains(document.activeElement)) document.activeElement.blur();
      if (treeKey.current(e)) e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [id]);
  useEffect(() => {
    if (!followCursor.current || !data.rows.length) return;
    followCursor.current = false;
    const row = rowsById.get(cursor.current.id) || data.rows[Math.min(cursor.current.index, data.rows.length - 1)];
    cursor.current = { id: row.id, index: data.rows.indexOf(row) };
    anchor.current = row.id;
    setSelection(new Set([row.id]));
  }, [data]);
  // Keep the row moved to in view (list display)
  useEffect(() => {
    const el = cursor.current.id && treeSection.current?.querySelector(`.tree [data-id="${CSS.escape(cursor.current.id)}"]`);
    if (el && selection.has(cursor.current.id)) el.scrollIntoView({ block: "nearest" });
  }, [selection, data]);

  const methodInfo = info.methods[method];
  // A double-click (Enter) on a row of its lists and windows: a process becomes the process of the tab; a flow or a
  // model opens in a new tab (a process tab cannot show it), with this tab's process as the flow's scope
  const tabUse = {
    process: (index, inTab) => activityOf(index, method).then((found) => {
      closeInfo();
      if (inTab) onOpenTab(id, found);
      else if (found.index !== root?.index) selectRoot(found);
    }).catch((e) => setError(e.message)),
    flow: (target) => {
      closeInfo();
      onOpenTab(id, { ...target, scope: root ? { index: root.index, name: root.name, location: root.location, amount } : null });
    },
    model: (m) => { closeInfo(); onOpenTab(id, { model: { method: m } }); },
  };
  // The members of an others, merged or group row: a tool window of this tree (the objects are the workspace's windows)
  function renderWindow(p) {
    const t = p.target;
    const bundle = t.bundle ? findRow(t.bundle) : null;
    const follow = (next) => openInfo({ ...next, x: (t.x ?? 200) + 40, y: (t.y ?? 140) + 40 });
    const common = { key: p.key, target: t, win: stack.win(p), onClose: () => closeInfo(p.key), onBack: stack.back(p) };
    if (bundle?.kind === "others") return html`<${MembersWindow} ...${common} row=${bundle} rows=${data.rows} rootImpact=${rootImpact}
        cutoff=${cutoff} cutoffBasis=${cutoffBasis} pinned=${pinned} setPinned=${setPinned} others=${others} setOthers=${setOthers} view=${view}
        onMember=${(r) => { const next = infoTargetOf(r); if (next) follow(next); }} />`;
    if (bundle?.parts) return html`<${MembersWindow} ...${common} row=${bundle} methodInfo=${methodInfo} rootImpact=${rootImpact}
        actions=${bundle.kind === "merged"
          ? !editing && html`<button onClick=${() => unmerge(bundle)} title="Split back into the original processes">Unmerge</button>`
          : html`
            ${bundle.products && !editing && html`<button onClick=${() => mergeRows([bundle])} title="Merge into one process whose inventory is the union of the members'">Merge</button>`}
            ${ungroupable(bundle) && html`<button onClick=${() => ungroup(bundle)}>Ungroup</button>`}
            ${groupLocked(bundle) && html`<button disabled title=${GROUP_LOCKED}>Ungroup</button>`}`}
        onMember=${(part) => follow(part.flow !== undefined
          ? { flow: part.flow, activities: (bundle.emitters || []).map((m) => m.index) }
          : { index: part.index, row: null, parents: suppliedTo(bundle, rowsById) })} />`;
    return null;
  }
  // The options of the view: in their window (View)
  const cutoffBare = html`
    <label><${NumberInput} class="cutoff" value=${cutoff} min=${cutoffBasis === "top" ? 1 : 0} max=${cutoffBasis === "top" ? undefined : 100}
      step=${cutoffBasis === "top" ? 1 : 0.5} onValue=${(v) => changeCutoff(v)} aria-label="Cut-off"
      title="Changing the cut-off resets pinned rows and rows moved to others" /> ${CUTOFF_MODES[cutoffBasis].unit}</label>
    <select class="cutoff-mode" aria-label="Cut-off mode" value=${cutoffBasis} title=${CUTOFF_MODES[cutoffBasis].hint}
      onChange=${(e) => changeCutoffMode(e.target.value)}>
      ${Object.entries(CUTOFF_MODES).map(([key, mode]) => html`<option value=${key} title=${mode.hint}>${mode.label}</option>`)}
    </select>`;
  const viewBar = html`<${ViewBar} view=${view} setView=${setDisplayView} fields=${info.group_by_fields}
    legend=${colorLegend(allData.rows, view)} onPick=${picks.pickColor} onColours=${picks.showColours} />`;
  // The options of the view, in a window of their own (the button of the tab's row in the Tabs panel, key v)
  const viewOptionsActions = html`
    <button class="icon-plain" disabled=${!root} onClick=${resetView} aria-label="Reset the view" title="Reset: the process alone, undoable"><${ResetIcon} /></button>
    <${SaveMenu} icon disabled=${!root} onSave=${exportView} onLoad=${loadView} onCopy=${copyView} onDefaults=${loadDefaults} />`;
  const viewOptions = html`
    <div class="view-options">
      <div class="view-group" role="group" aria-label="Display">
        <span class="view-group-label">Display</span>
        <span class="segmented">
          ${[["list", "List", "Table"], ["graph", "Graph", "Boxes"], ["sankey", "Sankey", "Bands"]].map(([k, label, hint]) => html`
            <button class=${display === k ? "primary" : ""} title=${hint} onClick=${() => setDisplay(k)}>${label}</button>`)}
        </span>
      </div>
      <div class="view-group" role="group" aria-label="Cut-off">
        <span class="view-group-label">Cut-off</span>
        ${cutoffBare}
      </div>
      ${viewBar}
    </div>`;
  // The tree, the first panel of the process of the tab (its window's panels are the others)
  const treeNode = html`
    <section class="tree-section" ref=${treeSection} onMouseDown=${() => { keyboardOwner = id; }}>
          ${undo && html`<${Notice} place="tree" message=${undo.message} action=${undo.undoable ? "Undo" : null}
            onAction=${() => { setUndo(null); undoLast(); }} onDismiss=${() => setUndo(null)} />`}
          ${error && html`<div class="error">${error}</div>`}
          ${display === "list"
            ? html`<${Tree} rows=${data.rows} rootImpact=${rootImpact} shareBasis=${shareBasisOf(cutoffBasis)} selection=${selection} onToggle=${toggle} onSelect=${select}
                renaming=${renaming} onStartRename=${startRename} onRename=${rename}
                onUngroup=${ungroup} onRegroup=${regroup} ungroupable=${ungroupable} groupLocked=${groupLocked} onMergeGroup=${(r) => mergeRows([r])} onUnpin=${unpin} onPin=${pinSelected} onMoveToOthers=${moveSelectedToOthers} onInfo=${showInfo} onUse=${useRow} onUnmerge=${unmerge} onRevert=${revertInput} view=${view} focus=${focus}
                onColumns=${(columns) => setView({ ...view, columns })} />`
            : html`<${GraphDisplay} rows=${data.rows} rootImpact=${rootImpact} shareBasis=${shareBasisOf(cutoffBasis)} selection=${selection} onToggle=${toggle} onSelect=${select}
                onUngroup=${ungroup} onRegroup=${regroup} ungroupable=${ungroupable} groupLocked=${groupLocked} onMergeGroup=${(r) => mergeRows([r])} onUnpin=${unpin} onPin=${pinSelected} onMoveToOthers=${moveSelectedToOthers} onInfo=${showInfo} onUse=${useRow} onUnmerge=${unmerge} view=${view}
                orientation=${orientation} setOrientation=${setOrientation} cycles=${cycles} setCycles=${setCycles} sankey=${display === "sankey"} focus=${focus} />`}
          ${selection.size > 1 && html`
            <div class="selection-bar">
              <span>${selection.size} selected · o or × moves them to others</span>
              <input placeholder="group name" value=${groupName} onInput=${(e) => setGroupName(e.target.value)} aria-label="New group name" />
              <button disabled=${!canGroup} onClick=${groupSelected}
                title="Bundle the selected sibling rows under one row; expanding it shows them">Group</button>
              ${!editing && html`<button disabled=${!canMerge} onClick=${mergeSelected}
                title="Combine the selected sibling processes (or the processes of a selected group) into one process: inventories added, common inputs summed">Merge</button>`}
              <button onClick=${() => setSelection(new Set())} aria-label="Clear selection">×</button>
            </div>`}
          <div class="toolbar"><span class="hint">
            ${root ? `Total: ${fmt(rootImpact)} ${methodInfo.unit}` : ""}
          </span>
            ${selectedTotals.count > 0 && html`
              <span class="spacer"></span>
              <span class="hint selected-total" title="Selected processes, merged processes and groups of processes: a row inside another selected one is not counted again">
                Selected (${selectedTotals.count} ${selectedTotals.count === 1 ? "process" : "processes"}): ${selectedTotals.amounts} · impact ${fmt(selectedTotals.impact)} ${methodInfo.unit}
              </span>`}
            ${allData.rows.length > 0 && html`
              <span class="spacer"></span>
              <${TreeExport} data=${allData} info=${info} method=${method} view=${view} />`}
          </div>
        </section>`;
  // What the docked process window of the tab has more than a floating one (``treePanels`` of ProcessWindow; the tree's export is at the foot of its
  // Explore panel, above): the multi indicator chart and table in Characterisation, and the Impacts panel (what
  // the right sidebar of View mode held: the process, flow, uncharacterised and rules contributions of the tab's process
  // and amount)
  const openProcessInfo = (index, x, y) => openInfo({ index, row: null, x, y });
  const contributionPanel = root && {
    chart: () => html`<${ProcessContributions} info=${info} root=${root} amount=${amount} method=${method} onInfo=${openProcessInfo} />`,
    flows: () => html`<${FlowContribution} info=${info} root=${root} amount=${amount} method=${method}
      onLocate=${goTo} onInfo=${openProcessInfo} onFlowInfo=${showFlowInfo} rules=${rules} setRules=${setRules} />`,
    missing: () => html`<${UncharacterisedPanel} info=${info} root=${root} amount=${amount} method=${method}
      chartMethods=${chartMethods} onFlowInfo=${showFlowInfo} />`,
    global: () => html`<${GlobalPanel} info=${info} root=${root} amount=${amount} method=${method} rules=${rules} view=${view}
      rule=${picks.attribution} setRule=${picks.setAttribution} onLocate=${goTo} onInfo=${openProcessInfo} />`,
  }[contributionTab];
  const treePanels = {
    characterisation: html`<${MultiIndicator} key=${editing ? "edit" : "view"} data=${allData} info=${info} chartMethods=${chartMethods}
      view=${view} onPickMethods=${() => picks.show("methods")} />`,
    contributionTab,
    contribution: root && ((characterisation, count) => html`<${ImpactsPanels} tab=${contributionTab} setTab=${setContributionTab}
      counts=${{ characterisation: count }} panel=${contributionPanel ? contributionPanel() : characterisation} />`),
  };
  return html`
    <${TabUseContext.Provider} value=${tabUse}>
    <div class="fu-view" ref=${box} style=${{ display: visible ? "" : "none" }}>
      ${root
        ? html`<${ProcessWindow} docked=${!float} active=${visible} tree=${treeNode} target=${{ index: root.index, row: null, ...(float ? float.target : {}) }}
            win=${float ? float.win : {}} model=${info} onDock=${float ? float.onDock : undefined}
            method=${method} methodInfo=${methodInfo} rootImpact=${rootImpact} rowsById=${rowsById} onClose=${float ? float.onClose : () => {}} onBack=${float ? float.onBack : null}
            onUseAsRoot=${float ? float.useInTab : selectRoot} onOpenTab=${(r, place) => onOpenTab(id, r, place)} root=${root} amount=${amount}
            onFollow=${(next) => openInfo(next)} onGoTo=${(index) => goTo(index)}
            onDown=${() => {  // ↓ on the panel selection: back to the tree, on its top row
              keyboardOwner = id;
              document.activeElement?.blur();
              const top = data.rows[0];
              if (top) { cursor.current = { id: top.id, index: 0 }; anchor.current = top.id; setSelection(new Set([top.id])); }
            }} treePanels=${treePanels} />`
        : !float && treeNode}
      ${floating.length > 0 && html`<${PagePortal}>${floating.map(renderWindow)}<//>`}
      ${optionsWindow && html`<${PagePortal}>
        <${ViewOptionsWindow} target=${optionsWindow} title=${root ? `${root.name} (${root.location})` : "No process yet"}
          win=${{ rect: optionsWindow.rect, pinned: optionsWindow.pinned,
            onPin: () => setOptionsWindow((p) => p && { ...p, pinned: !p.pinned }), onRect: (rect) => setOptionsWindow((p) => p && { ...p, rect }) }}
          actions=${viewOptionsActions} onClose=${() => setOptionsWindow(null)}>${viewOptions}<//>
      <//>`}
      <${Portal} slot=${`groups-${id}`}>
        <${GroupPanel} info=${info} rules=${rules} setRules=${setRules} view=${view} setView=${setView}
          selectedRow=${selectedRows.length === 1 ? selectedRows[0] : null}
          shared=${{ set: picks.set }} extras=${ruleExtras(picks)} />
      <//>
    </div>
    <//>`;
}

// ---------------------------------------------------------------- comparison mode
// The processes of several tabs side by side: their contribution by group (bars), what
// makes the difference between two of them (waterfall) and every impact category at once (heat
// map). All three come from /api/compare, computed on the matrices: the cut-off, expansion,
// merges and substitutions of a tab do not enter into it, only its process and amount.
const COMPARE_PANELS = [["groups", "Compare contributions", "process"], ["difference", "Cascade", "cascade"], ["methods", "Multi indicator matrix", "matrix"]];
// What the bars of the first two panels are split into: the groups (rules and quick groups), the rows of each
// tab's displayed tree (View mode), or the elementary flows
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

// The tabs of the comparison (``compare.chosen``, all by default) and the baseline (``compare.baseline``, the first by default)
function compareSelection(tabs, compare) {
  const { short: labels, full: fullLabels, common } = compareLabels(tabs);
  const chosen = (compare.chosen || tabs.map((t) => t.id)).map((id) => tabs.find((t) => t.id === id)).filter(Boolean);
  return { labels, fullLabels, common, chosen, baseline: chosen.find((t) => t.id === compare.baseline) || chosen[0] };
}

// The *Name display* of processes and flows (the top of the Tabs panel): the recipe of their names, a main part and
// a grey part for each, with tokens (RecipeEditor), and Default (a process by its reference product, its location in
// grey; a flow by its substance, its compartments in grey). One setting of the workspace (the picks), which the tree,
// the Sankey, the charts, the windows and the titles follow. ``example``: a process to show it on (the first tab's)
const SAMPLE_FLOW = { name: "Carbon dioxide, fossil", compartment: "air", subcompartment: "urban air close to ground" };
function NameDisplay({ naming, setNaming, example }) {
  const recipe = namingRecipe(naming);
  const isDefault = sameRecipe(recipe, DEFAULT_RECIPE);
  const shown = (names) => html`<span class="example-main">${names.main}</span>${names.qual && html` <span class="muted">${names.qual}</span>`}`;
  return html`
    <${Fold} id="namedisplay" title="Name display" open=${false}
      actions=${html`<${Popover} text="How processes and flows are named in every tab: the tree, the Sankey, the charts, the windows, the tab titles and this panel. Each has a main part and a part in grey, made of tokens such as {product}, {name} (the activity name) or {location}; click a token to insert it in the field last clicked. A name you give a row (✎) still wins." label="About the names" />`}>
      <div class="name-display">
        <${RecipeEditor} recipe=${recipe} setRecipe=${(next) => setNaming({ recipe: { ...recipe, ...next } })} />
        <div class="row name-display-foot">
          <p class="note">e.g. ${example && html`${shown(processNames(example, { recipe }))} · `}${shown(flowTitleNames(SAMPLE_FLOW, { recipe }))}</p>
          <button disabled=${isDefault} onClick=${() => setNaming({ recipe: { ...DEFAULT_RECIPE } })}
            title="Processes by their reference product, the location in grey; flows by their substance, the compartments in grey">Default</button>
        </div>
      </div>
    <//>`;
}

// The compare selection's next step for tab ``id``, as the method boxes of the Methods panel: not compared → ✓ compared
// → ★ the baseline (the one before stays compared) → not compared, the first other compared tab becoming the baseline.
// The baseline alone cannot be unticked. Returns the patch of ``compare`` ({ chosen, baseline }).
function compareStep(tabs, compare, id) {
  const { chosen, baseline } = compareSelection(tabs, compare);
  const ids = chosen.map((t) => t.id);
  if (!ids.includes(id)) return { chosen: [...ids, id], baseline: baseline?.id ?? id };
  if (baseline?.id !== id) return { chosen: ids, baseline: id };
  const others = tabs.filter((t) => t.id !== id && ids.includes(t.id));
  return others.length ? { chosen: others.map((t) => t.id), baseline: others[0].id } : {};
}
// The compare selection with all the tabs ``ids`` compared (``on``) or none of them; the baseline stays compared when
// it is the last one (the selection is never empty)
function compareAll(tabs, compare, ids, on) {
  const { chosen, baseline } = compareSelection(tabs, compare);
  const now = chosen.map((t) => t.id);
  const next = on ? [...now, ...ids.filter((id) => !now.includes(id))] : now.filter((id) => !ids.includes(id));
  if (!next.length) return baseline ? { chosen: [baseline.id], baseline: baseline.id } : {};
  const order = tabs.map((t) => t.id).filter((id) => next.includes(id));
  return { chosen: order, baseline: next.includes(baseline?.id) ? baseline.id : order[0] };
}
// The cycle mark of a process tab in the Tabs panel (docs/glossary.md, *Mark*): "off", "ticked" (✓ compared) or
// "main" (★ the baseline); the baseline alone cannot be unticked
const COMPARE_TITLES = {
  off: "Not compared: click to compare it in Compare mode",
  ticked: "Compared: click to make it the baseline",
  main: "The baseline, the others are read against it: click to untick it (the first other compared tab becomes the baseline)",
  alone: "The baseline, the others are read against it: tick another tab to untick this one",
};

// The tabs open (*Tabs* of the left sidebar): a list whose sections are the panes of the workspace (the one used last
// framed) and whose rows are their tabs (``.tab-row``). The mark of a process tab is the cycle of Compare mode: ✓
// compared, ★ the baseline; a pane's header ticks all its tabs. A click (or a double-click, Enter) shows the tab, a
// right-click (Space) opens the window of its process; its sliders open its view options, × closes it. Drag a tab to
// another pane, before another tab, or to the zone for a new pane; drop a process from a row of the explorer or a
// panel to open it in a new tab. What each does is in its tooltip.
// ``paneApi``: { panes, current: the pane used last, select(pane, tab), focus(pane), close(tab), closePane(pane), drag(tab),
// move(tab, pane, zone, before), openProcess(index, pane, zone), reopen(at), history: [{ at, label }] of what was closed, dragging: tab }
function TabsPanel({ tabs, flowTabs = [], compare, setCompare, paneApi, floatApi = { windows: [], current: null }, naming, setNaming }) {
  const { labels, fullLabels, common, chosen, baseline } = compareSelection(tabs, compare);
  const [over, setOver] = useState(null);  // where a drop would go: { pane, before } or { fresh: true }
  const set = (patch) => setCompare((c) => ({ ...c, ...patch }));
  // The tab shown in its pane first (a hidden tab has no window to see), then its window; a floating window takes the focus
  const showTab = (pane, t, float) => {
    if (float) { floatApi.focus(float.key); return; }
    paneApi.select(pane.id, t.id); paneApi.focus(pane.id);
  };
  const openWindow = (e, pane, t, float) => {
    e.preventDefault?.();
    if (float) { showTab(pane, t, float); return; }  // it is a window already
    const [x, y] = pointOf(e);
    showTab(pane, t);
    setTimeout(() => WINDOW_OPENERS[t.id]?.(x, y), 60);
  };
  // The view options of the tab: the tab shown first, as a click on its name, then its window beside the button
  const openViewOptions = (e, pane, t, float) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    showTab(pane, t, float);
    VIEW_OPTIONS_OPENERS[t.id]?.(r.right, r.top - 8);
  };
  const lastPane = paneApi.panes[paneApi.panes.length - 1];
  const dragging = paneApi.dragging || processDrag;
  // Drop on a pane (``before``: ahead of a tab of it): a tab moves there, a process opens there
  const target = (pane, before = null) => ({
    onDragOver: (e) => { if (!dragging) return; e.preventDefault(); e.stopPropagation(); if (over?.pane !== pane.id || over?.before !== before) setOver({ pane: pane.id, before }); },
    onDrop: (e) => {
      if (!dragging) return;
      e.preventDefault(); e.stopPropagation(); setOver(null);
      if (processDrag) { const { index } = processDrag; processDrag = null; paneApi.openProcess(index, pane.id, "center"); }
      else paneApi.move(paneApi.dragging, pane.id, "center", before);
    },
  });
  const fresh = {
    onDragOver: (e) => { if (!dragging) return; e.preventDefault(); e.stopPropagation(); setOver({ fresh: true }); },
    onDragLeave: () => setOver(null),
    onDrop: (e) => {
      if (!dragging) return;
      e.preventDefault(); e.stopPropagation(); setOver(null);
      if (processDrag) { const { index } = processDrag; processDrag = null; paneApi.openProcess(index, lastPane.id, "right"); }
      else paneApi.move(paneApi.dragging, lastPane.id, "right", null);
    },
  };
  // The rows: the tabs of each pane, a process tab (``tabs``), a flow tab or a model tab (``flowTabs``); then the
  // floating windows (``float``: its entry), the same kinds and the exchanges
  const kindOf = (t) => (t.exchange ? "exchange" : t.flow ? "flow" : t.model ? "model" : "process");
  const rows = [
    ...paneApi.panes.flatMap((pane) => pane.tabs.map((id) => {
      const t = tabs.find((x) => x.id === id) || flowTabs.find((x) => x.id === id);
      return t && { t, pane, kind: kindOf(t) };
    }).filter(Boolean)),
    ...floatApi.windows.map((w) => {
      const t = w.id ? tabs.find((x) => x.id === w.id) || flowTabs.find((x) => x.id === w.id) : { id: w.key, exchange: w.target };
      return t && { t, pane: null, float: w, kind: kindOf(t) };
    }).filter(Boolean),
  ];
  const exchangeName = (target) => `Exchange · ${target.context?.path?.[target.context.path.length - 1] || target.row?.meta?.name || "of a flow"}`;
  const nameOf = (r) => (r.kind === "flow" ? r.t.flow.name : r.kind === "model" ? r.t.title?.name || "Model" : r.kind === "exchange" ? exchangeName(r.t.exchange) : labels[r.t.id]);
  const sections = (shown) => paneApi.panes.map((pane, n) => ({
    key: pane.id, label: html`<span title="A pane of the workspace">Pane ${n + 1}</span>`, items: shown.filter((r) => r.pane === pane),
    className: `pane-section ${paneApi.panes.length > 1 && pane.id === paneApi.current ? "focused" : ""} ${over?.pane === pane.id && !over.before ? "drop-here" : ""}`,
    props: target(pane), count: plural(pane.tabs.length, "tab"),
    actions: html`<button class="close-tab" onClick=${() => paneApi.closePane(pane.id)} aria-label=${`Close pane ${n + 1}`} title="Close this pane and its tabs; Undo brings them back">×</button>`,
  })).filter((section) => section.items.length).concat(shown.some((r) => r.float) ? [{
    key: "floating", label: html`<span title="The floating windows, above the panes">Floating</span>`, items: shown.filter((r) => r.float),
    className: `pane-section floating-section ${floatApi.current ? "focused" : ""}`, count: plural(floatApi.windows.length, "window"),
  }] : []);
  const mark = {
    kind: "cycle",
    state: (r) => (r.kind !== "process" ? null : r.t === baseline ? "main" : chosen.includes(r.t) ? "ticked" : "off"),
    step: (r) => set(compareStep(tabs, compare, r.t.id)),
    setAll: (list, on) => set(compareAll(tabs, compare, list.map((r) => r.t.id), on)),
    title: (r) => (r.t === baseline && chosen.length < 2 ? COMPARE_TITLES.alone : COMPARE_TITLES[mark.state(r)]),
    label: (r) => `${labels[r.t.id]}: ${{ off: "not compared", ticked: "compared", main: "the baseline" }[mark.state(r)]}`,
  };
  const name = (r) => (r.kind === "flow" ? html`<${FlowIcon} resource=${r.t.flow.resource} /> ${flowTitleNames(r.t.flow).main}${flowTitleNames(r.t.flow).qual && html` <span class="muted">${flowTitleNames(r.t.flow).qual}</span>`}`
    : r.kind === "model" ? html`<span class="model-mark"><${ModelIcon} /></span> ${nameOf(r)}`
    : r.kind === "exchange" ? html`<span class="muted">${nameOf(r)}</span>`
    : html`<span class="dot" style=${{ background: compareColor(tabs.indexOf(r.t)) }}></span>${labels[r.t.id]}`);
  const tip = (r) => (r.kind === "flow" ? `Flow: ${r.t.flow.name} (${r.t.flow.place})` : r.kind === "model" ? `Impact model: ${nameOf(r)}`
    : r.kind === "exchange" ? nameOf(r) : fullLabels[r.t.id]) + (r.float ? `, floating${r.float.pinned ? " (pinned)" : ""}` : "");
  const current = paneApi.panes.find((q) => q.id === paneApi.current) || lastPane;
  const focusedFloat = floatApi.windows.find((w) => w.key === floatApi.current);
  return html`
    <div class="sidebar-menu" ...${target(current)}>
      ${naming && html`<${NameDisplay} naming=${naming} setNaming=${setNaming} example=${tabs[0]?.state.root} />`}
      ${common && html`<div class="muted compare-common" title=${common}>${common}</div>`}
      <div class="row history-row">
        <${MenuButton} label="Open history ▾" title="Tabs and panes closed, the last first: bring one back" className=""
          items=${paneApi.history.length ? paneApi.history.map((h) => ({ key: `h${h.at}`, label: truncate(h.label, 48), title: h.label, run: () => paneApi.reopen(h.at) }))
            : [{ label: "Nothing closed yet", disabled: true, run: () => {} }]} />
      </div>
      <${ListView} className="tabs-list" noun="tab" rows=${rows} rowKey=${(r) => r.t.id} sections=${sections} mark=${mark} nameWidth=${90}
        empty="No process yet." filterLabel="Filter the tabs" match=${nameOf}
        selected=${focusedFloat ? focusedFloat.id || focusedFloat.key : current?.active ?? null}
        onSelect=${(r) => showTab(r.pane, r.t, r.float)} onUse=${(r) => showTab(r.pane, r.t, r.float)}
        onOpen=${(r, e) => { if (r.kind === "process" || r.float) openWindow(e, r.pane, r.t, r.float); }}
        hint="Click: show it · Right-click or Space: the window of its process · Drag: move it to another pane"
        rowClass=${(r) => `tab-row ${r.kind}-row ${r.float ? (r.float.key === floatApi.current ? "shown" : "") : r.pane.active === r.t.id ? "shown" : ""} ${r.kind === "process" && !chosen.includes(r.t) ? "off" : ""} ${!r.float && over?.pane === r.pane.id && over.before === r.t.id ? "drop-before" : ""}`}
        drag=${(r) => (r.float ? {} : { draggable: "true", onDragStart: (e) => { e.dataTransfer.setData("text/plain", r.t.id); e.dataTransfer.effectAllowed = "move"; paneApi.drag(r.t.id); },
          onDragEnd: () => { paneApi.drag(null); setOver(null); }, ...target(r.pane, r.t.id) })}
        columns=${[
          { key: "name", label: "Tab", sort: false, value: nameOf, cell: name, tip },
          { key: "actions", label: "", kind: "actions", sort: false, width: 52, value: () => "", cell: (r) => html`
            ${r.kind === "process" && html`<button class="view-options-btn" data-view-options=${r.t.id} onClick=${(e) => openViewOptions(e, r.pane, r.t, r.float)} aria-label=${`View options of ${labels[r.t.id]}`}
              title="View options: display, cut-off, organise, group, colours, rows (v for the tab in focus)"><${SlidersIcon} /></button>`}
            <button class="close-tab" onClick=${(e) => { e.stopPropagation(); if (r.float) floatApi.close(r.float.key); else paneApi.close(r.t.id); }} aria-label=${`Close ${nameOf(r)}`}
              title=${r.float ? "Close the window" : "Close it (w); Undo brings it back"}>×</button>` },
        ]} />
      ${dragging && html`<div class="pane-new ${over?.fresh ? "drop-here" : ""}" ...${fresh}>Drop here: a new pane</div>`}
    </div>`;
}

function ComparisonView({ info, tabs, compare, setCompare }) {
  keyboardOwner = null;  // the trees are out of sight: their keys stay off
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
  const key = JSON.stringify([body, trees]);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (body.entries.length < 2) return;
    let cancelled = false;
    setError(null);
    Promise.all([request("/api/compare", body), trees && Promise.all(trees.map((b, i) => request("/api/rows", b).then((d) => withLabels(d.rows, chosen[i].state.labels || {}))))])
      .then(([d, rows]) => !cancelled && setData({ key, entries: rows ? treeEntries(d.entries, rows, chosen.map((t) => t.state.root.index)) : d.entries }))
      .catch((e) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [key]);
  const ready = data?.key === key ? (noBreakdown ? data.entries.map((e) => ({ ...e, groups: { [TOTAL_BAR]: e.total } })) : data.entries) : null;
  const results = ready ? chosen.map((t, i) => ({ id: t.id, label: labels[t.id], color: compareColor(tabs.indexOf(t)), ...ready[i] })) : null;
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

  if (tabs.length < 2) {
    return html`<div class="compare"><${EmptyState}>
      Comparison needs two tabs with a process. Open another process in a new tab (Ctrl/⌘ + Enter in the search), then come back.
    <//></div>`;
  }
  return html`
    <div class="compare">
      <div class="compare-main">
        <${PanelBar} className="compare-bar" label="Panels of Compare" current=${panel} setCurrent=${(k) => set({ panel: k })}
          panels=${COMPARE_PANELS.map(([id, label, icon]) => ({ id, label, icon }))} />
        ${(units.length > 1 || (substituted.length > 0 && basis !== "tree")) && html`<div class="compare-info">
          ${units.length > 1 && html`<p class="warning">The processes are in ${units.join(", ")}: compare them only if they deliver an equivalent function.</p>`}
          ${substituted.length > 0 && basis !== "tree" && html`<p class="warning">Substitutions made in ${substituted.map((t) => labels[t.id]).join(", ")} are not applied here, only in the Explore view.</p>`}
        </div>`}
        <div class="panel">
          ${chosen.length < 2 ? html`<${EmptyState}>Tick at least two tabs to compare.<//>`
            : error ? html`<div class="error">${error}</div>`
            : !results ? html`<${EmptyState} busy>Computing…<//>`
            : panel === "groups" ? html`<${CompareBars} results=${results} base=${base} unitLabel=${unitLabel} names=${names} groupColor=${groupColor}
                mode=${compare.mode || "absolute"} setMode=${(mode) => set({ mode })} basis=${basis} setBasis=${(b) => set({ basis: b })}
                cut=${cut} setCut=${(c) => set({ cut: c })} />`
            : panel === "difference" ? html`<${CompareDifference} results=${results} base=${base} target=${target} setTarget=${(t) => set({ target: t })}
                unitLabel=${unitLabel} names=${names}
                basis=${basis} setBasis=${(b) => set({ basis: b })} cut=${cut} setCut=${(c) => set({ cut: c })} />`
            : html`<${CompareMethods} results=${results} base=${base} info=${info} methods=${heatMethods}
                sorted=${!!compare.sorted} setSorted=${(sorted) => set({ sorted })} />`}
        </div>
      </div>
    </div>`;
}

// ---------------------------------------------------------------- dragging a process
// The process being dragged from a row (an activity index), for the panes and the Tabs panel to take
let processDrag = null;
// Props that make a row draggable as a process (none without an index)
const dragProcess = (index) => (index == null ? {} : {
  draggable: true,
  onDragStart: (e) => { processDrag = { index }; e.dataTransfer.setData("text/plain", String(index)); e.dataTransfer.effectAllowed = "copy"; },
  onDragEnd: () => { processDrag = null; document.dispatchEvent(new CustomEvent("lca-dragend")); },
});

// ---------------------------------------------------------------- workspace: tabs and pane
// Like a notes app: each tab is one process; panes hold tabs and can be split
// left/right or top/bottom by dragging a tab onto a pane's edge. The Rules panel (left) shows the rules of the active
// tab of the pane used last; a process tab's charts and contributions are panels of its own window.
const WORKSPACE_KEY = `${STORAGE_KEY}.workspace`;
let idCounter = 0;
const newId = (prefix) => `${prefix}${Date.now().toString(36)}${(idCounter++).toString(36)}`;
function loadWorkspace() {
  try { return JSON.parse(localStorage.getItem(WORKSPACE_KEY) || "null"); } catch { return null; }
}
function saveWorkspace(workspace) {
  try { localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace)); } catch { /* storage unavailable */ }
}

// Layout: { type: "pane", id, tabs, active } or { type: "split", id, dir: "row" | "column", children, sizes }
const panesOf = (node) => (node.type === "pane" ? [node] : node.children.flatMap(panesOf));
// Applies fn (pane → pane, split or null) to every pane; empty splits disappear, a split
// left with one child is replaced by it, a split inside a split of the same direction is flattened
function mapPanes(node, fn) {
  if (node.type === "pane") return fn(node);
  const children = [], sizes = [];
  node.children.forEach((child, i) => {
    const mapped = mapPanes(child, fn);
    if (!mapped) return;
    if (mapped.type === "split" && mapped.dir === node.dir) {
      const total = mapped.sizes.reduce((a, b) => a + b, 0);
      mapped.children.forEach((c, j) => { children.push(c); sizes.push(node.sizes[i] * mapped.sizes[j] / total); });
    } else {
      children.push(mapped);
      sizes.push(node.sizes[i]);
    }
  });
  if (!children.length) return null;
  if (children.length === 1) return children[0];
  return { ...node, children, sizes };
}
function removeFromPane(layout, paneId, tabId) {
  return mapPanes(layout, (p) => {
    if (p.id !== paneId) return p;
    const tabs = p.tabs.filter((t) => t !== tabId);
    if (!tabs.length) return null;
    const i = p.tabs.indexOf(tabId);
    return { ...p, tabs, active: p.active === tabId ? tabs[Math.min(i, tabs.length - 1)] : p.active };
  });
}
// zone: "center" (into the pane, before the tab ``before`` or last) or an edge: a new pane there
function insertTab(layout, paneId, tabId, zone, before = null) {
  return mapPanes(layout, (p) => {
    if (p.id !== paneId) return p;
    if (zone === "center") {
      const tabs = p.tabs.filter((t) => t !== tabId);
      const at = before ? tabs.indexOf(before) : -1;
      tabs.splice(at < 0 ? tabs.length : at, 0, tabId);
      return { ...p, tabs, active: tabId };
    }
    const pane = { type: "pane", id: newId("p"), tabs: [tabId], active: tabId };
    const first = zone === "left" || zone === "top";
    return { type: "split", id: newId("s"), dir: zone === "left" || zone === "right" ? "row" : "column",
             children: first ? [pane, p] : [p, pane], sizes: [1, 1] };
  });
}
function resizeSplit(node, splitId, sizes) {
  if (node.type === "pane") return node;
  if (node.id === splitId) return { ...node, sizes };
  return { ...node, children: node.children.map((c) => resizeSplit(c, splitId, sizes)) };
}
const paneOfTab = (layout, tabId) => panesOf(layout).find((p) => p.tabs.includes(tabId));

// The title of a process tab: its name, location and index, and what the Name display may ask for (the product…)
const processTitleOf = (root) => ({ ...pick(root, ["reference_product", "unit", "activity_type", "isic", "cpc", "database"]),
  name: root.name, location: root.location, index: root.index });
// A tab's title as the Name display has it: { main, qual } (process or flow tabs), the model tabs by their name
function tabTitleNames(title) {
  if (!title) return { main: "New tab", qual: "" };
  if (title.model !== undefined) return { main: title.name, qual: "" };
  if (title.flow !== undefined) return flowTitleNames({ name: title.name, place: title.location });
  return processNames(title);
}
// The kind of the object of a tab, from its title: its colour (--kind-process, --kind-flow, --kind-model of style.css)
const kindOfTitle = (title) => (title?.model !== undefined ? "model" : title?.flow !== undefined ? "flow" : "process");
// A tab dragged (``dragging``) docks on a tab bar (there, before the tab under the pointer) or on a quarter at a pane's
// edge (a new pane on that side); anywhere else in the pane, or at an edge of its own pane when it is that pane's only
// tab (it would land back where it is), it is undocked: a floating window there (zone "float", ``actions.float``). An
// empty tab (no process chosen yet: no title) has no window to float: it moves as before. A process dragged from a row
// opens as a tab of the pane ("center") or in a new pane at its edge.
function PaneView({ pane, focused, multiple, titles, dragging, drop, setDrop, actions, children }) {
  const body = useRef(null);
  function zoneAt(e) {
    const r = body.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const edge = x < 0.25 ? "left" : x > 0.75 ? "right" : y < 0.25 ? "top" : y > 0.75 ? "bottom" : null;
    if (!dragging || !titles[dragging]) return edge || "center";
    return edge && !(pane.tabs.length === 1 && pane.tabs[0] === dragging) ? edge : "float";
  }
  const over = (zone, before = null) => (e) => {
    if (!dragging && !processDrag) return;
    e.preventDefault();
    e.stopPropagation();
    const z = typeof zone === "function" ? zone(e) : zone;
    if (z === "float") showUndock(e.clientX, e.clientY);
    if (drop?.pane !== pane.id || drop.zone !== z || drop.before !== before) setDrop({ pane: pane.id, zone: z, before });
  };
  const dropHere = (e) => {
    if ((!dragging && !processDrag) || !drop) return;
    e.preventDefault();
    if (processDrag) { const { index } = processDrag; processDrag = null; setDrop(null); actions.openProcess(index, pane.id, drop.zone); return; }
    if (drop.zone === "float") actions.float(dragging, e.clientX, e.clientY);
    else actions.move(dragging, pane.id, drop.zone, drop.before);
  };
  const title = (id) => tabTitleNames(titles[id]).main;
  // ``focused``: the pane in focus, whose active tab is the focused window: the focus frame, in its kind's colour, round
  // its tab and its docked window, and its title in full (a floating window that has the focus takes the frame: see
  // style.css)
  return html`
    <div class="pane ${focused && multiple ? "focused" : ""} ${focused ? "window-focus" : ""} kind-${kindOfTitle(titles[pane.active])}" onMouseDownCapture=${() => actions.focus(pane.id)}>
      <div class="pane-tabs" role="tablist" data-pane=${pane.id} onDragOver=${over("center")} onDrop=${dropHere}>
        ${pane.tabs.map((id) => html`
          <div key=${id} role="tab" aria-selected=${id === pane.active} draggable="true"
               class="pane-tab ${id === pane.active ? "active" : ""} kind-${kindOfTitle(titles[id])} ${drop?.pane === pane.id && drop.before === id ? "drop-before" : ""}"
               title=${titles[id]?.model !== undefined ? `Impact model: ${titles[id].name}` : titles[id] ? `${titles[id].reference_product ? `${titles[id].reference_product} | ` : ""}${titles[id].name} (${titles[id].location})` : "New tab: choose a process"}
               onClick=${() => actions.select(pane.id, id)}
               onAuxClick=${(e) => e.button === 1 && actions.close(id)}
               onDragStart=${(e) => { e.dataTransfer.setData("text/plain", id); e.dataTransfer.effectAllowed = "move"; actions.drag(id); }}
               onDragEnd=${() => actions.drag(null)}
               onDragOver=${over("center", id)}>
            ${titles[id]?.flow !== undefined && html`<${FlowIcon} resource=${titles[id].resource} />`}
            ${titles[id]?.model !== undefined && html`<span class="model-mark"><${ModelIcon} /></span>`}
            <span class="pane-tab-title">${title(id)}</span>
            ${tabTitleNames(titles[id]).qual && html`<span class="loc">${tabTitleNames(titles[id]).qual}</span>`}
            <button class="close" aria-label="Close tab" title="Close (w, or middle-click)"
              onClick=${(e) => { e.stopPropagation(); actions.close(id); }}>×</button>
          </div>`)}
        <button class="new-tab" onClick=${() => actions.add(pane.id)} title="New tab (t)" aria-label="New tab">+</button>
      </div>
      <div class="pane-body" ref=${body} data-pane=${pane.id} onDragOver=${over(zoneAt)} onDrop=${dropHere}
           onDragLeave=${(e) => !body.current.contains(e.relatedTarget) && drop?.pane === pane.id && setDrop(null)}>
        ${children}
        ${(dragging || processDrag) && drop?.pane === pane.id && !drop.before && drop.zone !== "float" && html`<div class="drop-zone ${drop.zone}"></div>`}
      </div>
    </div>`;
}

function LayoutView({ node, renderPane, onResize }) {
  const ref = useRef(null);
  if (node.type === "pane") return renderPane(node);
  function startResize(e, i) {
    e.preventDefault();
    const total = node.sizes.reduce((a, b) => a + b, 0);
    const rect = ref.current.getBoundingClientRect();
    const span = node.dir === "row" ? rect.width : rect.height;
    const start = node.dir === "row" ? e.clientX : e.clientY;
    const [a, b] = [node.sizes[i - 1], node.sizes[i]];
    const move = (ev) => {
      const delta = ((node.dir === "row" ? ev.clientX : ev.clientY) - start) / span * total;
      const d = Math.max(-a + 0.1 * total, Math.min(b - 0.1 * total, delta));
      const sizes = [...node.sizes];
      sizes[i - 1] = a + d;
      sizes[i] = b - d;
      onResize(node.id, sizes);
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  return html`
    <div class="layout-split layout-${node.dir}" ref=${ref}>
      ${node.children.map((child, i) => [
        i > 0 && html`<div key=${`d${child.id}`} class="layout-divider" onPointerDown=${(e) => startResize(e, i)}></div>`,
        html`<div key=${child.id} class="layout-child" style=${{ flex: `${node.sizes[i]} 1 0` }}>
          <${LayoutView} node=${child} renderPane=${renderPane} onResize=${onResize} />
        </div>`,
      ])}
    </div>`;
}

// Keys of the lists and windows, for the Shortcuts dialog of the top bar: [keys, what they do]
const SHORTCUTS = [
  ["Anywhere", [
    ["Ctrl/⌘ + K", "Search a process in the top bar: Enter shows it in the tab, Ctrl/⌘ + Enter opens it in a new tab"],
    ["v", "View mode; when already in View mode, the view options of the tab in focus (as its sliders button in the Tabs panel)"],
    ["e", "Edit mode (a Brightway-built database); when already in Edit mode, open the form of the selected process, as below"],
    ["c", "Compare mode"],
    ["s", "Search a process in the top bar (as Ctrl/⌘ + K)"],
    ["Ctrl/⌘ + ←  →", "Hide or show the left sidebar (tabs, methods, rules) / in Edit mode, the right sidebar"],
  ]],
  ["Lists and trees (the one clicked last)", [
    ["↓ ↑", "Select the row below / above"],
    ["Shift + ↓ ↑", "Extend the selection over siblings (what Group and Merge act on)"],
    ["→", "Expand the row; if already expanded, go to its first child"],
    ["←", "Collapse the row; if already collapsed, go to its parent"],
    ["Tree view, root on top", "← → go across the processes (siblings), ↓ expands (then goes to the first child), ↑ collapses (then goes to the parent)"],
    ["Space", "Open (or close) the window of the process or flow (also a right-click)"],
    ["i", "Open (or close) the window of its exchange (info): comment and uncertainty"],
    ["Enter", "Show the process in the tab; a flow opens in a flow tab (also a double-click)"],
    ["e", "In Edit mode: open the form of the process, to change it"],
    ["t / w", "A new tab like this one / close this tab"],
    ["Ctrl/⌘ + Enter", "Open the process in a new tab (also Ctrl/⌘ + double-click)"],
    ["r", "Rename the row in this view (the database is not changed)"],
    ["g", "Group the selected rows, or ungroup a group"],
    ["m", "Merge the selected rows, or unmerge a merged row"],
    ["o", "Move the selection to others (inside an expanded others row: pin it out); × on one of several selected rows does the same"],
    ["Ctrl/⌘ + Z", "Undo the last change to the tree"],
    ["Esc", "Clear the selection"],
  ]],
  ["Floating windows", [
    ["← →", "Switch panel"],
    ["↓", "Enter the panel; then ↓ ↑ move between its rows, ↑ on the first goes back to the panels"],
    ["→ ←", "On a row of a list: expand, collapse (or go to the first child, the parent)"],
    ["→ ←  Space", "Lists with sections (Exchanges: products, inputs, emissions…): the headers are rows too, → ← unfold and fold their section (→ on an unfolded one: its first row), Space or Enter toggles; ← on a row goes to its header"],
    ["Space  i  Enter  Ctrl/⌘ + Enter", "On a row of a list: as in the main list; Enter uses a process, flow or model in the tab where the tab can show it (a flow in a flow tab, a model in a model tab), else in a new tab"],
    ["Backspace", "Back to the previous object of the window"],
    ["Esc", "Close the floating window (a pinned one only while the pointer is on it)"],
  ]],
  ["Mouse, on a row of a process, flow or model", [
    ["Click", "Select the row"],
    ["Right-click", "Its window (as Space)"],
    ["Double-click", "Use it in the tab (as Enter)"],
    ["Ctrl/⌘ + double-click", "Open it in a new tab (as Ctrl/⌘ + Enter)"],
    ["Right-click a method", "In the Methods panel: its window (as the list icon at its right)"],
  ]],
  ["Search fields", [
    ["↓ ↑  Enter", "Move through the results, choose one"],
    ["Ctrl/⌘ + Enter", "Choose the result in a new tab (also Ctrl/⌘-click)"],
    ["Esc", "Close the results"],
  ]],
];

// ---------------------------------------------------------------- dialogs
// The dialogs open, the last on top: Esc closes the top one only (Storage over Projects)
const dialogStack = [];
// The dialog header: its title, then ×
function DialogHeader({ title, onClose }) {
  return html`
    <div class="dialog-header">
      <div class="dialog-title">${title}</div>
      ${onClose && html`<button class="dialog-close" onClick=${onClose} aria-label="Close" title="Close (Esc)">×</button>`}
    </div>`;
}
// The one dialog: a window over the page that blocks it until it is closed (Esc, ×, a press beside it); the focus goes
// into it, and back where it was once it closes. ``footer``: a strip under its body, always in sight (the process
// form's buttons). ``escapes(e)``: whether an Esc pressed in it closes it (not while a field inside uses Esc).
// ``page``: drawn as the page itself, with no backdrop and no × (the welcome page shows the Projects dialog's content).
function Modal({ title, className = "", onClose, footer, escapes, page = false, children }) {
  const box = useRef(null);
  const latest = useRef({});
  latest.current = { onClose, escapes };
  useEffect(() => {
    if (page) return;
    const token = {};
    dialogStack.push(token);
    const before = document.activeElement;
    if (!box.current.contains(document.activeElement)) box.current.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || dialogStack[dialogStack.length - 1] !== token) return;
      if (latest.current.escapes && !latest.current.escapes(e)) return;
      latest.current.onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      dialogStack.splice(dialogStack.indexOf(token), 1);
      if (before?.isConnected) before.focus?.({ preventScroll: true });
    };
  }, [page]);
  const dialog = html`
    <div class=${`dialog ${page ? "dialog-page" : ""} ${className}`} role=${page ? "region" : "dialog"} aria-modal=${page ? undefined : "true"}
      aria-label=${title} tabindex="-1" ref=${box}>
      <${DialogHeader} title=${title} onClose=${page ? null : onClose} />
      <div class="dialog-body">${children}</div>
      ${footer && html`<div class="dialog-footer">${footer}</div>`}
    </div>`;
  if (page) return dialog;
  return html`<div class="modal-backdrop" onMouseDown=${(e) => e.target === e.currentTarget && onClose()}>${dialog}</div>`;
}

function ShortcutsDialog({ onClose }) {
  return html`
    <${Modal} title="Keyboard shortcuts" className="shortcuts-dialog" onClose=${onClose}>
      ${SHORTCUTS.map(([title, keys]) => html`
        <section key=${title}>
          <h3>${title}</h3>
          <table class="shortcuts">
            ${keys.map(([k, what]) => html`<tr key=${k + what}><td class="keys">${k}</td><td>${what}</td></tr>`)}
          </table>
        </section>`)}
      <p class="muted small">Keys do nothing while you type in a field.</p>
    <//>`;
}

// The settings of the workspace, from the status bar (and Colours… under Color by): the colours of every Color by mode, the
// same in every tab, chart and comparison. One palette for all (Automatic: a hue from each rule's or value's name, and the
// exchange types' own colours); a colour picked wins over it.
const VALUE_PREFIXES = ["location", "activity_type", "compartment"];
function SettingsDialog({ picks, onClose }) {
  const picked = picks.ruleColors || {};
  const keys = [...new Set(picks.rules.filter((r) => !(r.target === "flows" && r.by)).map(ruleKey))];
  const values = Object.keys(picked).filter((k) => VALUE_PREFIXES.some((p) => k.startsWith(`${p}:`))).sort();
  const swatch = (key, name, title) => html`
    <li key=${key} title=${title}>
      <input type="color" class="swatch" value=${colorHex(colorFor(key))} onInput=${(e) => picks.pickColor(key, e.target.value)}
        aria-label=${`Colour of ${name}`} />
      <span>${name}</span>
      ${picked[key] && html`<button class="link" onClick=${() => picks.pickColor(key, null)} title="Back to the palette's colour">reset</button>`}
    </li>`;
  return html`
    <${Modal} title="Settings" className="settings-dialog" onClose=${onClose}>
      <section>
        <h3>Colours <${Popover} text="Rows, bars and groups take these colours with Color by in the view options: by rules, by type, or by location, activity type or compartment. The palette serves every mode; a colour picked (here, or on the swatches under Color by) wins over it; choosing a palette clears them." label="About the colours" /></h3>
        <${PaletteSwitch} palette=${picks.palette} setPalette=${picks.setPalette} palettes=${picks.palettes} addPalette=${picks.addPalette}
          customized=${Object.keys(picked).length > 0} />
        <h4>Rules</h4>
        <ul class="rule-colours">${keys.map((key) => swatch(key, key))}</ul>
        ${keys.length === 0 && html`<p class="muted small">The rule set in use has no rules yet.</p>`}
        <h4>Types</h4>
        <ul class="rule-colours">${Object.entries(FLOW_TYPES).map(([type, t]) => swatch(`type:${type}`, t.label, t.hint))}</ul>
        <h4>Locations, activity types, compartments</h4>
        <ul class="rule-colours">${values.map((key) => {
          const [mode, ...rest] = key.split(":");
          return swatch(key, `${rest.join(":")} (${COLOR_MODES[mode].toLowerCase()})`);
        })}</ul>
        <p class="muted small">${values.length ? "Others follow the palette." : "From the palette; click a swatch under Color by to pick one."}</p>
      </section>
    <//>`;
}

// The panels at a first start (see DEFAULT_VIEW_COLUMNS): the tabs alone. The left sidebar (processes, methods, rules)
// opens with its icon, the method or rule set of the status bar, or Ctrl/⌘ + ←. The right sidebar is Edit mode's (View
// mode has none), open when Edit mode starts (``rightOpen``); Ctrl/⌘ + → hides or shows it there. Until a panel is resized by
// hand its width follows the window: the right sidebar 42 % of it, leaving the tree at least 720 px (its three columns and
// names); a width dragged is kept, and fitted to a smaller window.
const FIRST_PANELS = { leftOpen: false, rightOpen: true, leftWidth: 340 };
const PANEL_MIN = { left: 260, right: 280 };
// The panels never push the page wider than the window: the workspace between them keeps WORKSPACE_MIN, the rest
// (less the resizers, or the buttons that reopen a closed panel) is what the two panels can share. The left sidebar is
// fitted first (leaving the right sidebar its minimum), the right sidebar takes at most what is left; a window too small
// for both minimums squeezes the workspace, and below that ``.body`` clips rather than scrolls.
const WORKSPACE_MIN = 360;
const PANEL_EDGE = { open: 4, closed: 30 };  // a resizer, or the button that reopens the panel
const viewportWidth = () => document.documentElement.clientWidth || window.innerWidth;
const panelRoom = (leftOpen, rightOpen) => viewportWidth() - WORKSPACE_MIN
  - PANEL_EDGE[leftOpen ? "open" : "closed"] - PANEL_EDGE[rightOpen ? "open" : "closed"];
const clampWidth = (width, min, max) => Math.max(min, Math.min(width, max));
// The left sidebar's width shown (``width``: as dragged, or null), the right sidebar open or not
const leftWidthFor = (width, rightOpen) => clampWidth(width ?? FIRST_PANELS.leftWidth, PANEL_MIN.left,
  panelRoom(true, rightOpen) - (rightOpen ? PANEL_MIN.right : 0));
// The right sidebar's width shown (``width``: as dragged, or null: 42 % of the window, the tree keeping 720 px), next to
// the left sidebar's ``left`` px (0: closed)
const rightWidthFor = (width, left) => {
  const wanted = width || Math.min(Math.round(viewportWidth() * 0.42), viewportWidth() - 720);
  return clampWidth(wanted, PANEL_MIN.right, panelRoom(left > 0, true) - left);
};
const keptWidth = (name) => Number(loadPreference(name, "")) || null;
// Keeps ``value`` as the preference ``name`` when it changes (not at the first render: a default that was never chosen is
// not written, so that a later version's defaults still apply)
function useChangeSaved(name, value) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    savePreference(name, value);
  }, [value]);
}

function App() {
  const [info, setInfo] = useState(null);
  // What the database open does not have yet (``info.pending``: its exchanges, read by its build), or why it will not
  const [arriving, setArriving] = useState({ parts: [], error: null });
  useEffect(() => {
    if (!arriving.parts.length) return;
    const timer = setTimeout(() => request("/api/info").then((i) => {
      if (i.pending?.length) { setArriving((a) => ({ ...a })); return; }  // asked again in a moment
      // Read: the tabs ask their rows again (the comments and uncertainty of their exchanges come with them)
      exchangesStamp += 1;
      clearAnswers();
      setInfo(i);
      setArriving({ parts: [], error: i.pending_error || null });
    }).catch(() => setArriving((a) => ({ ...a }))), 1500);
    return () => clearTimeout(timer);
  }, [arriving]);
  // The impact methods and group rules of the workspace, which the tabs follow (see the picks above TabTree)
  const [picks, setPicks] = useState(null);
  nameFormat = picks?.nameFormat || DEFAULT_NAME_FORMAT;
  nameStamp = JSON.stringify(nameFormat);
  nameDisplay = picks?.naming || DEFAULT_NAMING;
  rulePalette = { name: picks?.palette || "auto", keys: (picks?.sets[picks.set] || []).map((r) => r.by || r.name), own: picks?.palettes || {},
    picked: picks?.ruleColors || {} };
  paletteStamp = `${rulePalette.name}|${rulePalette.keys.join("|")}|${JSON.stringify(rulePalette.own[rulePalette.name] || "")}|${JSON.stringify(rulePalette.picked)}`;
  useEffect(() => { if (picks && info) savePicks(info, picks); }, [picks]);
  const [error, setError] = useState(null);
  // Databases loaded in the server; null: a server without the Projects dialog (one model, plain URLs)
  const [databases, setDatabases] = useState(undefined);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Ctrl/⌘ + K: the search of the top bar
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        const input = document.querySelector(".top-bar .fu-input input");
        if (!input) return;
        e.preventDefault();
        input.focus();
        input.select();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // The process form: null (closed), or what to open it on: {} (a new process), { edit } (a dataset written
  // by the app), { copyFrom } (a process to start from), { initial } (a change staged before)
  const [datasetOpen, setDatasetOpen] = useState(null);
  // "view": the model built from the database; "edit": change processes, staged then applied together
  const [mode, setMode] = useState(() => loadPreference("mode", "view"));
  useEffect(() => savePreference("mode", mode === "compare" ? "view" : mode), [mode]);  // the page opens on the explorer
  const comparing = mode === "compare";
  const comparingRef = useRef(false);
  comparingRef.current = comparing;
  const watchStates = useRef(false);
  const [, setTick] = useState(0);
  const [compare, setCompare] = useState({});  // the comparison's choices, kept while the mode is left
  const [layout, setLayout] = useState(null);
  const [focus, setFocus] = useState(null);
  const [titles, setTitles] = useState({});
  const [dragging, setDragging] = useState(null);
  const [drop, setDrop] = useState(null);
  // The panels as the user left them, else those of a first start (FIRST_PANELS); a width is null until dragged
  const [rightOpen, setRightOpen] = useState(() => loadPreference("sideOpen", FIRST_PANELS.rightOpen ? "1" : "0") === "1");
  const [rightWidth, setRightWidth] = useState(() => keptWidth("sideWidth"));
  useChangeSaved("sideOpen", rightOpen ? "1" : "0");
  useChangeSaved("sideWidth", rightWidth ? String(rightWidth) : "");
  // The left sidebar: the impact methods and the group rules (the picks of the workspace)
  const [leftOpen, setLeftOpen] = useState(() => loadPreference("leftOpen", FIRST_PANELS.leftOpen ? "1" : "0") === "1");
  const [leftWidth, setLeftWidth] = useState(() => keptWidth("leftWidth"));
  const [leftTab, setLeftTab] = useState(() => { const t = loadPreference("leftTab", "processes"); return t === "compare" || t === "view" ? "processes" : t; });
  useChangeSaved("leftOpen", leftOpen ? "1" : "0");
  useChangeSaved("leftWidth", leftWidth ? String(leftWidth) : "");
  useEffect(() => savePreference("leftTab", leftTab), [leftTab]);
  // The panels' widths follow the window until dragged
  useEffect(() => {
    const onResize = () => setTick((t) => t + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  watchStates.current = comparing || (leftOpen && leftTab === "processes");
  // A side pane that is opened takes the focus (its panel's tab: ← and → switch panel)
  const opened = useRef({ left: leftOpen, right: rightOpen, mounted: false });
  useEffect(() => {
    const was = opened.current;
    opened.current = { left: leftOpen, right: rightOpen, mounted: true };
    if (!was.mounted) return;
    const focusOn = (selector) => setTimeout(() => document.querySelector(selector)?.focus({ preventScroll: true }), 40);
    if (leftOpen && !was.left) focusOn(".left-sidebar .tabs button.active");
    if (rightOpen && !was.right) focusOn(".right-sidebar .edit-title button");
  }, [leftOpen, rightOpen]);
  const processFocus = useRef([]);  // the process tabs, last in focus first (what the side and Rules panels show for a flow or model tab)
  const states = useRef({});  // tab id → its saved view (what a remounted tab starts from)
  const starts = useRef({});  // tab id → how a tab without a saved view starts
  const current = useRef({});
  // The floating windows, above the workspace (docs/ui.md, *Floating windows*): { key, id } a window with a state of its
  // own, as a tab's (a process, a flow, an impact model: ``states`` / ``starts``), or { key, target } an exchange (what
  // its tree gave it, ``target.context``); ``back``: what it showed before (←), ``pinned``, ``rect``, ``at``: where it
  // opened. At most one is not pinned: opening another replaces it.
  const [floating, setFloating] = useState([]);
  const [floatFocus, setFloatFocus] = useState(null);  // the key of the floating window in focus, else null (a pane's tab)
  current.current = { layout, focus, floating };
  // Where the open database was built from (Brightway): the project that is edited
  const origin = databases?.find((d) => d.key === DATABASE)?.brightway || null;
  const editing = mode === "edit" && !!origin;
  // v: View mode, or in View mode the view options of the tab in focus (their window); e: Edit mode (in Edit mode the tree's e opens the form of the
  // process); c: Compare mode; s: the search of the top bar. Not while typing, in a window or in a dialog.
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable], .floating-window") || document.querySelector(".modal-backdrop")) return;
      if (e.key === "v") {
        // the window of the view options of the tab in focus (View mode)
        if (mode !== "view") setMode("view");
        else {
          const { layout: shown, focus: pane } = current.current;
          const id = shown ? panesOf(shown).find((p) => p.id === pane)?.active : null;
          document.dispatchEvent(new CustomEvent("lca:custom-view", { detail: { id } }));
        }
      } else if (e.key === "e") {
        if (editing || !origin) return;
        setMode("edit");
        setRightOpen(true);
      } else if (e.key === "c") setMode("compare");
      else if (e.key === "s") {
        const input = document.querySelector(".top-bar .fu-input input");
        if (!input) return;
        input.focus();
        input.select();
      } else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mode, editing, !!origin]);
  // Ctrl/⌘ + ← and →: hide or show the left sidebar and, in Edit mode, the right one (the right sidebar; View mode has none)
  // (not while typing: there they move by word)
  const editingRef = useRef(false);
  editingRef.current = editing;
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.defaultPrevented || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]") || document.querySelector(".modal-backdrop")) return;
      if (e.key === "ArrowRight" && !editingRef.current) return;
      e.preventDefault();
      if (e.key === "ArrowLeft") setLeftOpen((open) => !open); else setRightOpen((open) => !open);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // The changes staged for the project (kept by the server) with the databases they affect and the locked ones
  const [stagedView, setStagedView] = useState({ changes: [], affected: [], locked: [] });
  const stagedChanges = stagedView.changes;
  const refreshEditor = () => origin && serverRequest(`/api/brightway/staged?${bwQuery(origin)}`).then(setStagedView).catch(() => { /* none */ });
  const refreshDatabases = () => serverRequest("/api/databases").then(setDatabases).catch(() => { /* kept as it was */ });
  useEffect(() => {
    setStagedView({ changes: [], affected: [], locked: [] });
    refreshEditor();
  }, [origin?.folder, origin?.project]);
  const stage = (change) => serverRequest("/api/brightway/staged", { folder: origin.folder, project: origin.project, change }).then(setStagedView);
  const unstage = (id) => serverRequest("/api/brightway/staged/remove", { folder: origin.folder, project: origin.project, id }).then(setStagedView);
  const unstageAll = () => serverRequest("/api/brightway/staged/remove", { folder: origin.folder, project: origin.project }).then(setStagedView);
  // What the open model shows may be wrong: the project changed since it was built (a rebuild is required), or, in
  // edit mode, staged changes affect it. Its impacts are greyed out.
  const outdated = databases?.find((d) => d.key === DATABASE)?.outdated || null;
  const stale = !!outdated || (editing && !!origin && stagedView.affected.includes(origin.database));
  const [rebuilding, setRebuilding] = useState(null);
  const rebuild = () => serverRequest("/api/load", { brightway: origin.folder, project: origin.project, database: origin.database, rebuild: true, reopen: true })
    .then(setRebuilding).catch((e) => setRebuilding({ status: "failed", error: e.message }));
  useEffect(() => {
    if (rebuilding?.status !== "running") return;
    const timer = setTimeout(() => serverRequest(`/api/jobs/${rebuilding.id}`).then((j) => {
      setRebuilding(j);
      if ((j.status === "done" || j.ready) && j.key) openDatabase(j.key);
    }).catch((e) => setRebuilding({ status: "failed", error: e.message })), 700);
    return () => clearTimeout(timer);
  }, [rebuilding]);
  // The window in focus: a floating one, else the active tab of the pane in focus
  const focusedId = floating.find((w) => w.key === floatFocus)?.id ?? (floatFocus || !layout || !focus ? null : panesOf(layout).find((p) => p.id === focus)?.active);
  const focusedRoot = focusedId ? titles[focusedId] : null;
  const [dataset, setDataset] = useState(null);
  useEffect(() => {
    setDataset(null);
    if (!editing || focusedRoot?.index == null) return;
    let live = true;
    request(`/api/activity/${focusedRoot.index}`)
      .then((a) => serverRequest(datasetUrl(origin, a.database, a.code)))
      .then((d) => live && setDataset(d))
      .catch(() => { /* not a Brightway process: nothing to edit */ });
    return () => { live = false; };
  }, [editing, origin?.folder, origin?.project, focusedRoot?.index, stagedView.locked.join("|")]);
  const editor = { editing, origin, staged: stagedChanges, locked: stagedView.locked, stale, stage, openForm: setDatasetOpen };
  // The pinned floating windows with a state of their own are kept with the workspace, as the tabs
  const persist = () => current.current.layout && saveWorkspace({ layout: current.current.layout, focus: current.current.focus, tabs: states.current,
    floating: (current.current.floating || []).filter((w) => w.pinned && w.id).map((w) => ({ id: w.id, rect: w.rect, at: w.at })) });
  useEffect(persist, [layout, focus, floating]);

  useEffect(() => {
    serverRequest("/api/databases").catch(() => null).then((list) => {
      if (list?.length && !DATABASE) { openDatabase(list[0].key); return; }  // "/" opens the first one loaded
      setDatabases(list);
      if (!list || list.some((d) => d.key === DATABASE)) showDatabase();
    });
  }, []);
  const showDatabase = () => {
    clearAnswers();
    request("/api/info").then((i) => {
      const saved = loadWorkspace();
      let seed = null;  // a workspace saved before the picks: its first tab gives the method and the rules
      if (saved?.layout && panesOf(saved.layout).some((p) => p.tabs.length)) {
        states.current = saved.tabs || {};
        const first = panesOf(saved.layout)[0];
        seed = states.current[first.active] || states.current[first.tabs[0]] || null;
        setTitles(Object.fromEntries(Object.entries(states.current).map(([id, s]) => [id, s?.root ? processTitleOf(s.root)
          : s?.flow ? { name: s.flow.name, location: s.flow.place, flow: s.flow.flow, resource: s.flow.resource }
          : s?.model ? modelTitle(i, s.model.method) : null])));
        setLayout(saved.layout);
        setFocus(panesOf(saved.layout).some((p) => p.id === saved.focus) ? saved.focus : panesOf(saved.layout)[0].id);
        setFloating((saved.floating || []).filter((w) => states.current[w.id])
          .map((w) => ({ key: newId("w"), id: w.id, back: [], pinned: true, rect: w.rect || null, at: w.at || { x: 200, y: 120 } })));
      } else {
        // First start, or a view saved before tabs existed
        const id = newId("t"), old = loadSaved();
        seed = old;
        starts.current[id] = old ? { state: old } : { defaultRoot: true };
        const pane = { type: "pane", id: newId("p"), tabs: [id], active: id };
        setLayout(pane);
        setFocus(pane.id);
      }
      setPicks(initPicks(i, seed));
      setInfo(i);
      setArriving({ parts: i.pending || [], error: i.pending_error || null });
    }).catch((e) => setError(e.message));
  };

  const initialOf = (id) => (states.current[id] ? { state: states.current[id] } : starts.current[id]);
  const activeTabOf = (paneId) => (layout ? panesOf(layout).find((p) => p.id === paneId)?.active : null);
  // The comparison, and the list of tabs of the left sidebar, read the states of the tabs: they are drawn again when one changes
  const onSave = (id, state) => { states.current[id] = state; persist(); if (watchStates.current) setTick((t) => t + 1); };
  const onTitle = (id, root) => setTitles((t) => ({ ...t, [id]: root ? (root.flow !== undefined ? { name: root.name, location: root.location, flow: root.flow, resource: root.resource }
    : root.model !== undefined ? { name: root.name, model: root.model }
    : processTitleOf(root)) : null }));
  // A flow tab (its panels, no tree): its state, or how it starts, has ``flow``
  const flowOf = (id) => states.current[id]?.flow || starts.current[id]?.state?.flow || starts.current[id]?.flow || null;
  // A model tab (the impact model window): its state, or how it starts, has ``model`` ({ method, compare, organize })
  const modelOf = (id) => states.current[id]?.model || starts.current[id]?.state?.model || starts.current[id]?.model || null;
  // Tabs with no tree, whose settings a new process tab does not take
  const treeless = (id) => !!(flowOf(id) || modelOf(id));
  // What a new tab opened from tab ``from`` starts with: a flow, a model, or a process with the settings of ``from``
  const startFrom = (from, root) => (root?.flow !== undefined ? { flow: root }
    : root?.model?.method !== undefined ? { model: root.model }
    : { inherit: treeless(from) ? null : states.current[from], root });
  function openTab(paneId, start, zone = "center") {
    const id = newId("t");
    starts.current[id] = start;
    setLayout((l) => {
      const pane = panesOf(l).find((p) => p.id === paneId);
      // a new tab goes right after the pane's active one
      const after = pane.tabs[pane.tabs.indexOf(pane.active) + 1] ?? null;
      const next = insertTab(l, paneId, id, zone, after);
      setFocus(paneOfTab(next, id).id);
      return next;
    });
  }
  // ---- floating windows
  // What a floating window shows of ``target``, opened from window ``from``: { id } (a process, a flow, an impact model:
  // a state of its own, which a tab could have) or { target } (an exchange)
  async function windowContent(target, from) {
    if (target.exchange) return { target };
    const id = newId("t");
    if (target.category !== undefined) starts.current[id] = { model: { method: target.category } };
    else if (target.flow !== undefined) {
      starts.current[id] = { flow: { flow: target.flow, flows: target.flows, labels: target.labels, method: target.method,
        scope: target.scope || null, tab: target.tab || null } };
    } else {
      const found = await request(`/api/activity/${target.index}?method=${picks.method}`);
      starts.current[id] = startFrom(from, found);
    }
    return { id };
  }
  const forget = (content) => { if (content?.id) { delete states.current[content.id]; delete starts.current[content.id]; } };
  const forgetWindow = (w) => { forget(w); w.back.forEach(forget); };
  const windowsApi = {
    open: async (target, from) => {
      let content;
      try { content = await windowContent(target, from); } catch { return; }
      const key = newId("w");
      setFloating((list) => {
        list.filter((w) => !w.pinned).forEach(forgetWindow);
        return [...list.filter((w) => w.pinned), { key, ...content, back: [], pinned: false, rect: null, at: { x: target.x ?? 240, y: target.y ?? 140 } }];
      });
      setFloatFocus(key);
    },
    // The window not pinned, but window ``except`` (the one asking)
    closeUnpinned: (except) => setFloating((list) => {
      if (!list.some((w) => !w.pinned && w.key !== except)) return list;
      list.filter((w) => !w.pinned && w.key !== except).forEach(forgetWindow);
      return list.filter((w) => w.pinned || w.key === except);
    }),
    unpinnedOpen: (except) => (current.current.floating || []).some((w) => !w.pinned && w.key !== except),
  };
  // A link followed inside floating window ``key``: it shows ``target`` in place, ← comes back
  async function followWindow(key, target) {
    const w = current.current.floating.find((x) => x.key === key);
    if (!w) return;
    let content;
    try { content = await windowContent(target, w.id); } catch { return; }
    setFloating((list) => list.map((x) => (x.key === key
      ? { key, ...content, back: [...x.back, x.id ? { id: x.id } : { target: x.target }], pinned: x.pinned, rect: x.rect, at: x.at } : x)));
  }
  const backWindow = (key) => setFloating((list) => list.map((x) => {
    if (x.key !== key || !x.back.length) return x;
    forget(x);
    const previous = x.back[x.back.length - 1];
    return { key, ...previous, back: x.back.slice(0, -1), pinned: x.pinned, rect: x.rect, at: x.at };
  }));
  function closeWindow(key) {
    setFloating((list) => { const w = list.find((x) => x.key === key); if (w) forgetWindow(w); return list.filter((x) => x.key !== key); });
    setFloatFocus((f) => (f === key ? null : f));
  }
  // Pinned, it stays; unpinned, it is the one window not pinned (another one not pinned closes)
  const pinWindow = (key) => setFloating((list) => {
    const w = list.find((x) => x.key === key);
    if (!w) return list;
    if (!w.pinned) return list.map((x) => (x.key === key ? { ...x, pinned: true } : x));
    list.filter((x) => !x.pinned).forEach(forgetWindow);
    return list.filter((x) => x.pinned || x.key === key).map((x) => (x.key === key ? { ...x, pinned: false } : x));
  });
  const moveWindow = (key, rect) => setFloating((list) => list.map((x) => (x.key === key ? { ...x, rect } : x)));
  // Docked: the same window, with its state, becomes a tab of a pane (``place``: { pane, zone }, else the pane in focus)
  function dockWindow(key, place) {
    const w = current.current.floating.find((x) => x.key === key);
    if (!w?.id) return;
    w.back.forEach(forget);
    setFloating((list) => list.filter((x) => x.key !== key));
    setFloatFocus((f) => (f === key ? null : f));
    setLayout((l) => {
      const paneId = place?.pane && panesOf(l).some((q) => q.id === place.pane) ? place.pane : current.current.focus;
      const pane = panesOf(l).find((q) => q.id === paneId);
      const next = insertTab(l, paneId, w.id, place?.zone || "center", pane.tabs[pane.tabs.indexOf(pane.active) + 1] ?? null);
      setFocus(paneOfTab(next, w.id).id);
      return next;
    });
  }
  // What was closed, the last first: a notice offers to bring it back, and the Tabs panel while any is kept
  const closedStack = useRef([]);
  const [notice, setNotice] = useState(null);  // the notice at the bottom of the page: { message }
  const [closedCount, setClosedCount] = useState(0);
  function remember(list, message) {
    closedStack.current = [...closedStack.current.slice(-19), list];
    setClosedCount(closedStack.current.length);
    setNotice({ message });
  }
  // ``at``: which of the closed ones (the last by default)
  function reopenClosed(at = closedStack.current.length - 1) {
    const [list] = closedStack.current.splice(at, 1);
    setClosedCount(closedStack.current.length);
    setNotice(null);
    if (!list) return;
    setLayout((l) => {
      let next = l, made = null;
      for (const snap of list) {
        if (snap.state) states.current[snap.id] = snap.state; else starts.current[snap.id] = snap.start || { inherit: null };
        if (panesOf(next).some((q) => q.id === snap.pane)) next = insertTab(next, snap.pane, snap.id, "center", snap.before);
        else if (made) next = insertTab(next, made, snap.id, "center", null);
        else { next = insertTab(next, panesOf(next)[0].id, snap.id, "right"); made = paneOfTab(next, snap.id).id; }
      }
      setFocus(paneOfTab(next, list[list.length - 1].id).id);
      return next;
    });
  }
  useEffect(() => {
    const clear = () => setDrop(null);
    document.addEventListener("lca-dragend", clear);
    return () => document.removeEventListener("lca-dragend", clear);
  }, []);
  // The key of the window just undocked: it rises above the others and takes the keys as it is drawn, though pinned
  const raised = useRef(null);
  // The layout once tabs left it (closed, undocked): a pane left empty closes and the focus goes to a pane still there;
  // with no tab left (``next`` null), the workspace starts again from an empty tab
  function layoutAfter(next) {
    if (next) {
      setFocus((f) => (panesOf(next).some((q) => q.id === f) ? f : panesOf(next)[0].id));
      return next;
    }
    const fresh = newId("t");
    starts.current[fresh] = { inherit: null };
    const empty = { type: "pane", id: newId("p"), tabs: [fresh], active: fresh };
    setFocus(empty.id);
    return empty;
  }
  const actions = {
    focus: (paneId) => { setFloatFocus(null); if (paneId !== focus) setFocus(paneId); },
    select: (paneId, id) => setLayout((l) => mapPanes(l, (p) => (p.id === paneId ? { ...p, active: id } : p))),
    add: (paneId) => openTab(paneId, { inherit: treeless(activeTabOf(paneId)) ? null : states.current[activeTabOf(paneId)] }),
    close: (id) => {
      const pane = paneOfTab(current.current.layout, id);
      remember([{ id, state: states.current[id], start: starts.current[id], pane: pane.id, before: pane.tabs[pane.tabs.indexOf(id) + 1] ?? null }],
        `Closed ${titles[id] ? titles[id].name : "a tab"}`);
      delete states.current[id];
      delete starts.current[id];
      setLayout((l) => layoutAfter(removeFromPane(l, paneOfTab(l, id).id, id)));
    },
    // A window (a pane) with its tabs
    closePane: (paneId) => {
      const pane = panesOf(current.current.layout).find((q) => q.id === paneId);
      if (!pane) return;
      remember(pane.tabs.map((id) => ({ id, state: states.current[id], start: starts.current[id], pane: paneId, before: null })),
        `Closed a pane of ${pane.tabs.length} ${pane.tabs.length === 1 ? "tab" : "tabs"}`);
      pane.tabs.forEach((id) => { delete states.current[id]; delete starts.current[id]; });
      setLayout((l) => layoutAfter(mapPanes(l, (q) => (q.id === paneId ? null : q))));
    },
    // Undocked: tab ``id`` dropped at (x, y) where it would not dock again becomes a floating window there, the same
    // window with its state (the reverse of ``dockWindow``), in focus. It is pinned: a window placed by hand should
    // not close on the next click elsewhere or when another window opens, and it is kept with the workspace.
    float: (id, x, y) => {
      setDragging(null);
      setDrop(null);
      if (!titles[id] || !paneOfTab(current.current.layout, id)) return;
      const key = newId("w");
      setFloating((list) => [...list, { key, id, back: [], pinned: true, rect: undockedRect(x, y), at: { x, y } }]);
      setFloatFocus(key);
      setLayout((l) => layoutAfter(removeFromPane(l, paneOfTab(l, id).id, id)));
      raised.current = key;  // on top, with the keys, once it is drawn (``win.raise``)
    },
    // A process opened in a new tab of a window (``zone``: "center", or an edge: a new pane there)
    openProcess: async (index, paneId, zone = "center") => {
      try {
        const found = await request(`/api/activity/${index}?method=${picks.method}`);
        openTab(paneId, startFrom(activeTabOf(paneId), found), zone);
      } catch { /* not a process of this database */ }
    },
    reopen: (at) => reopenClosed(at),
    drag: (id) => { setDragging(id); if (!id) setDrop(null); },
    move: (id, paneId, zone, before) => {
      setDragging(null);
      setDrop(null);
      setLayout((l) => {
        const source = paneOfTab(l, id);
        if (source.id === paneId && zone !== "center" && source.tabs.length === 1) return l;  // nothing to split off
        let next = insertTab(l, paneId, id, zone, before);
        if (zone !== "center" || source.id !== paneId) next = removeFromPane(next, source.id, id);
        setFocus(paneOfTab(next, id).id);
        return next;
      });
    },
  };

  // The picks the tabs follow, with the changes the menus make (a name taken by another set gets a number)
  const freshName = (name, sets) => { let n = name, k = 1; while (n in sets) n = `${name} ${++k}`; return n; };
  const picksApi = picks && {
    ...picks, rules: picks.sets[picks.set],
    setMethod: (method) => setPicks((l) => ({ ...l, method })),
    setChartMethods: (chartMethods) => setPicks((l) => ({ ...l, chartMethods })),
    setAttribution: (attribution) => setPicks((l) => ({ ...l, attribution })),
    setNameFormat: (format) => setPicks((l) => ({ ...l, nameFormat: format })),
    setNaming: (naming) => setPicks((l) => ({ ...l, naming })),
    // choosing a palette, or making one, clears the colours picked for rules
    setPalette: (palette) => setPicks((l) => ({ ...l, palette, ruleColors: {} })),
    addPalette: (name, colors) => setPicks((l) => { const n = freshName(name, { ...RULE_PALETTES, ...l.palettes }); return { ...l, palettes: { ...l.palettes, [n]: colors }, palette: n, ruleColors: {} }; }),
    pickColor: (key, color) => setPicks((l) => { const { [key]: old, ...rest } = l.ruleColors || {}; return { ...l, ruleColors: color ? { ...rest, [key]: color } : rest }; }),
    setRules: (rules) => setPicks((l) => ({ ...l, sets: { ...l.sets, [l.set]: rules } })),
    chooseSet: (set) => setPicks((l) => ({ ...l, set })),
    // The rules of a view file as a set of their own, now in use
    loadSet: (name, rules) => setPicks((l) => { const n = freshName(name, l.sets); return { ...l, set: n, sets: { ...l.sets, [n]: rules } }; }),
    // The settings of a first start: the method, the models shown together, the rules, the names and the palette, and the panels
    resetDefaults: () => {
      setPicks((l) => ({ ...l, method: info.default_method, chartMethods: familyOf(info, info.default_method),
        sets: { ...l.sets, Default: defaultRules() }, set: "Default", palette: "auto", ruleColors: {}, nameFormat: DEFAULT_NAME_FORMAT, naming: DEFAULT_NAMING, attribution: "first_match" }));
      setLeftOpen(FIRST_PANELS.leftOpen); setRightOpen(FIRST_PANELS.rightOpen); setLeftWidth(null); setRightWidth(null);
    },
    addSet: (name, copy) => setPicks((l) => { const n = freshName(name, l.sets); return { ...l, set: n, sets: { ...l.sets, [n]: copy ? l.sets[l.set] : [] } }; }),
    renameSet: (name) => setPicks((l) => {
      const n = freshName(name, l.sets);
      return { ...l, set: n, sets: Object.fromEntries(Object.entries(l.sets).map(([k, v]) => [k === l.set ? n : k, v])) };
    }),
    deleteSet: () => setPicks((l) => { const { [l.set]: gone, ...sets } = l.sets; return { ...l, sets, set: Object.keys(sets)[0] }; }),
    // Show the Methods or Rules panel
    show: (what) => { setLeftTab(what); setLeftOpen(true); },
    // The colours (Settings dialog)
    showColours: () => setSettingsOpen(true),
  };
  // ``centre``: the search of a process (a model is open), in the middle of the bar
  const topBar = (centre) => html`
    <header class="top-bar">
      <div class="top-left">
      <h1>LCA Explorer</h1>
      <${DatabaseSelect} databases=${databases} />
      ${databases && html`<button onClick=${() => setProjectsOpen(true)}
        title="Projects: open, add, rename, lock or remove a database">Projects</button>`}
      ${editing && html`<span class="mode-badge" title="Edit mode: changes are staged, then made together in the project">Edit mode</span>`}
      ${outdated && html`<button class="primary" disabled=${rebuilding?.status === "running"} onClick=${rebuild}
        title=${`${outdated}: the database has to be built again, and its impacts are greyed out until then`}>
        ${rebuilding?.status === "running" ? "Rebuilding…" : "Rebuild required"}</button>`}
      ${rebuilding?.status === "failed" && html`<${Status} kind="failed" title=${rebuilding.error}>Rebuild failed<//>`}
      ${arriving.parts.length ? html`<${Status} kind="busy"
        title="The tree and the impacts are ready. The build is still reading the exchanges of the processes (their comments, uncertainty and pedigree): they show in the tree and the windows once read.">Reading exchanges…<//>`
        : arriving.error && html`<${Status} kind="failed" title=${arriving.error}>Exchanges not read<//>`}
      </div>
      <div class="top-centre">${centre}</div>
      <div class="top-right">
      ${databases && html`
        <span class="mode-switch" role="group" aria-label="Mode">
          <button class=${`has-key ${!editing && !comparing ? "primary" : ""}`} onClick=${() => setMode("view")}
            title="View (v): explore the results of the database"><${KeyedLabel} label="View" k="v" /></button>
          <button class=${`has-key ${comparing ? "primary" : ""}`} onClick=${() => setMode("compare")}
            title="Compare (c): the processes of several tabs: contribution by group, difference, impact categories"><${KeyedLabel} label="Compare" k="c" /></button>
          <button class=${`has-key ${editing ? "primary" : ""}`} disabled=${!origin} onClick=${() => { setMode("edit"); setRightOpen(true); }}
            title=${origin ? "Edit (e): change processes, staged then made together and the model built again" : "Open a database of a Brightway project to edit it"}>
            <${KeyedLabel} label="Edit" k="e" />${stagedChanges.length ? ` (${stagedChanges.length} staged)` : ""}</button>
        </span>`}
      </div>
    </header>
    ${shortcutsOpen && html`<${ShortcutsDialog} onClose=${() => setShortcutsOpen(false)} />`}
    ${settingsOpen && html`<${SettingsDialog} picks=${picksApi} onClose=${() => setSettingsOpen(false)} />`}
    ${projectsOpen &&html`<${ProjectsDialog} onClose=${() => setProjectsOpen(false)} onDatabases=${setDatabases} onLocks=${refreshEditor} />`}
    ${datasetOpen && origin && html`<${DatasetForm} current=${origin} edit=${datasetOpen.edit} initial=${datasetOpen.initial}
      copyFrom=${datasetOpen.copyFrom} deleted=${new Set(stagedChanges.filter((c) => c.kind === "delete").map((c) => `${c.database}/${c.code}`))}
      staged=${stagedChanges} locked=${stagedView.locked} onStage=${stage} onClose=${() => setDatasetOpen(null)} />`}`;
  if (databases && !databases.some((d) => d.key === DATABASE)) {
    // Nothing loaded yet, or the database of this address is not loaded any more
    return html`
      <div class="app">
        ${topBar(null)}
        <div class="welcome"><${ProjectsDialog} missing=${DATABASE && decodeURIComponent(DATABASE)} /></div>
      </div>`;
  }
  if (!info || !layout || !picks) return error ? html`<${EmptyState}>${error}<//>` : html`<${EmptyState} busy>Opening the database…<//>`;
  const allTabs = panesOf(layout).flatMap((p) => p.tabs);
  const showStaged = !editing && !!origin && stagedChanges.length > 0;
  const focusedFloat = floating.find((w) => w.key === floatFocus) || null;
  const focusedTab = focusedFloat?.id ?? (focusedFloat ? null : activeTabOf(focus));
  // The floating windows with a state of their own are windows as the tabs are: compared, in the Rules panel, in focus
  const floatIds = floating.filter((w) => w.id).map((w) => w.id);
  const windowIds = [...allTabs, ...floatIds];
  const compareTabs = windowIds.filter((id) => states.current[id]?.root).map((id) => ({ id, state: states.current[id], title: titles[id] }));
  // The right sidebar is Edit mode's alone (the right sidebar): in View mode a process tab's window has what it held
  const rightVisible = rightOpen && editing;
  const leftShown = leftWidthFor(leftWidth, rightVisible), rightShown = rightWidthFor(rightWidth, leftOpen ? leftShown : 0);
  // The Tabs panel lists the flow and model tabs too (with their icon; they are not compared)
  const flowTabs = windowIds.filter(treeless).map((id) => ({ id, flow: flowOf(id), model: modelOf(id), title: titles[id] }));
  // The Rules panel is filled by process tabs (their slots groups-<id>): with a flow or model tab in focus it shows the
  // process tab last in focus (else the first open one), and says so (PanelsFollow)
  const panelsFollow = !!focusedTab && treeless(focusedTab);
  if (focusedTab && !panelsFollow) processFocus.current = [focusedTab, ...processFocus.current.filter((id) => id !== focusedTab)];
  processFocus.current = processFocus.current.filter((id) => windowIds.includes(id));
  const panelTab = !panelsFollow ? focusedTab : processFocus.current[0] ?? windowIds.find((id) => !treeless(id)) ?? null;
  const followNote = panelsFollow && html`<${PanelsFollow} title=${panelTab ? titles[panelTab] ?? null : undefined} />`;
  function startRightResize(e) {
    e.preventDefault();
    const start = e.clientX, width = rightShown;
    const move = (ev) => setRightWidth(rightWidthFor(width + start - ev.clientX, leftOpen ? leftShown : 0));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  function startLeftResize(e) {
    e.preventDefault();
    const start = e.clientX, width = leftShown;
    // Not wider than what the right sidebar leaves, at the width it has (dragging one panel does not shrink the other)
    const move = (ev) => setLeftWidth(clampWidth(width + ev.clientX - start, PANEL_MIN.left,
      panelRoom(true, rightVisible) - (rightVisible ? rightShown : 0)));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  // The search of the top bar: the process becomes the process of the tab in focus, or opens in a new tab
  const pickRoot = (r, inTab) => {
    if (inTab || !ROOT_SETTERS[focusedTab] || treeless(focusedTab)) openTab(focus, startFrom(focusedTab, r));
    else ROOT_SETTERS[focusedTab](r);
  };
  // A new tab opened from window ``from`` (a tab: in its pane; a floating window: in the pane in focus)
  const openTabFrom = (from, root, place) => openTab(place?.pane ?? (layout && paneOfTab(layout, from)?.id) ?? focus, startFrom(from, root), place?.zone);
  // One floating window: a window with a state of its own (``TabTree``, ``FlowTab``, ``ModelTab``, floating), or an exchange
  function renderFloating(w) {
    const win = { rect: w.rect, pinned: w.pinned, onPin: () => pinWindow(w.key), onRect: (rect) => moveWindow(w.key, rect),
      onFocus: () => setFloatFocus(w.key), raise: raised.current === w.key, onRaised: () => { raised.current = null; } };
    const float = { key: w.key, win, target: w.at, onClose: () => closeWindow(w.key), onBack: w.back.length ? () => backWindow(w.key) : null,
      onDock: w.id ? (place) => dockWindow(w.key, place) : null, follow: (next) => followWindow(w.key, next),
      openTab: (found) => openTab(focus, startFrom(null, found)),
      // Use in this tab: the process of the tab of the pane in focus
      useInTab: (found) => { const tab = activeTabOf(focus); if (ROOT_SETTERS[tab] && !treeless(tab)) ROOT_SETTERS[tab](found); else openTab(focus, startFrom(tab, found)); } };
    if (!w.id) return html`<${ExchangeWindow} key=${w.key} target=${w.target} info=${info} method=${picks.method} float=${float} />`;
    const id = w.id;
    const props = { key: id, id, info, initial: initialOf(id), visible: true, onSave, onTitle, float, onOpenTab: openTabFrom };
    return flowOf(id) ? h(FlowTab, props) : modelOf(id) ? h(ModelTab, props)
      : h(TabTree, { ...props, onNewTab: () => actions.add(focus), onCloseTab: () => closeWindow(w.key) });
  }
  // A tab dragged over a floating window is undocked there when dropped (see PaneView; not an empty tab)
  const undocking = dragging && titles[dragging];
  const undockOver = {
    onDragOver: (e) => {
      if (!undocking) return;
      e.preventDefault();
      showUndock(e.clientX, e.clientY);
      if (drop?.zone !== "float" || drop.pane !== null) setDrop({ pane: null, zone: "float", before: null });
    },
    onDragLeave: (e) => { if (drop?.pane === null && !e.currentTarget.contains(e.relatedTarget)) setDrop(null); },
    onDrop: (e) => { if (!undocking) return; e.preventDefault(); actions.float(dragging, e.clientX, e.clientY); },
  };
  const renderPane = (pane) => html`
    <${PaneView} key=${pane.id} pane=${pane} focused=${pane.id === focus} multiple=${allTabs.length > 1 && panesOf(layout).length > 1}
      titles=${titles} dragging=${dragging} drop=${drop} setDrop=${setDrop} actions=${actions}>
      ${pane.tabs.map((id) => flowOf(id) ? html`
        <${FlowTab} key=${id} id=${id} info=${info} initial=${initialOf(id)} visible=${id === pane.active} onSave=${onSave} onTitle=${onTitle}
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />` : modelOf(id) ? html`
        <${ModelTab} key=${id} id=${id} info=${info} initial=${initialOf(id)} visible=${id === pane.active} onSave=${onSave} onTitle=${onTitle}
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />` : html`
        <${TabTree} key=${id} id=${id} info=${info} initial=${initialOf(id)} visible=${id === pane.active}
          onSave=${onSave} onTitle=${onTitle}
          onNewTab=${(from) => actions.add(paneOfTab(layout, from).id)} onCloseTab=${(from) => actions.close(from)}
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />`)}
    <//>`;
  return html`
    <${EditorContext.Provider} value=${editor}>
    <${PicksContext.Provider} value=${picksApi}>
    <${WindowsContext.Provider} value=${windowsApi}>
    <div class=${`app ${stale ? "stale" : ""} ${editing ? "editing" : ""} ${comparing ? "comparing" : ""} ${showStaged ? "has-staged" : ""}`}>
      ${topBar(comparing ? null : html`<${ProcessSearch} root=${focusedRoot?.index === undefined ? null : focusedRoot} fields=${info.query_fields} onSelect=${pickRoot} />`)}
      ${showStaged && html`
        <div class="staged-warning" role="status">
          <span>⚠ ${stagedChanges.length} staged change${stagedChanges.length === 1 ? "" : "s"} not applied to the project yet.</span>
          <button onClick=${() => { setMode("edit"); setRightOpen(true); }}>Review and apply in Edit mode</button>
        </div>`}
      <div class="body">
        ${!leftOpen && html`<button class="sidebar-reopen left" onClick=${() => setLeftOpen(true)} title="Show the left sidebar: Tabs, Methods and Rules (Ctrl/⌘ + ←)" aria-label="Show the left sidebar"><${SidebarIcon} left /></button>`}
        <aside class="left-sidebar" style=${{ width: `${leftShown}px`, display: leftOpen ? "" : "none" }}>
          <${LeftSidebar} info=${info} picks=${picksApi} tab=${leftTab} setTab=${setLeftTab} tabs=${allTabs} focusedTab=${panelTab} follow=${followNote} comparing=${comparing}
            view=${TAB_API[focusedTab] || Object.values(TAB_API)[0]} compareTabs=${compareTabs} flowTabs=${flowTabs} compare=${compare} setCompare=${setCompare} onCollapse=${() => setLeftOpen(false)}
            adder=${origin && DATABASE ? { origin, onAdded: () => request("/api/info").then((i) => { clearAnswers(); setInfo(i); }).catch((e) => setError(e.message)) } : null}
            onModel=${(category, x, y) => MODEL_WINDOW_OPENERS[focusedTab]?.(category, x, y)}
            floatApi=${{ windows: floating.map((w) => ({ key: w.key, id: w.id, target: w.target, pinned: w.pinned })), current: floatFocus,
              focus: (key) => setFloatFocus(key), close: closeWindow, pin: pinWindow }}
            paneApi=${{ panes: panesOf(layout), current: floatFocus ? null : focus, select: actions.select, focus: actions.focus, close: actions.close, drag: actions.drag, move: actions.move,
              closePane: actions.closePane, openProcess: actions.openProcess, reopen: actions.reopen, dragging,
              history: closedStack.current.map((list, at) => {
                const roots = list.map((snap) => snap.state?.root || (snap.state?.flow && { name: snap.state.flow.name, location: snap.state.flow.place })
                  || (snap.state?.model && { name: modelTitle(info, snap.state.model.method).name, location: "model" })).filter(Boolean);
                return { at, label: list.length > 1 ? `${list.length} tabs: ${roots.map((r) => r.name).join(", ")}` : roots[0] ? `${roots[0].name} (${roots[0].location})` : "An empty tab" };
              }).reverse() }} />
        </aside>
        ${leftOpen && html`<div class="sidebar-resizer" onPointerDown=${startLeftResize} title="Drag to resize"></div>`}
        <div class="workspace" style=${{ display: comparing ? "none" : "" }}><${LayoutView} node=${layout} renderPane=${renderPane}
          onResize=${(id, sizes) => setLayout((l) => resizeSplit(l, id, sizes))} /></div>
        <div class="floating-layer" style=${{ display: comparing ? "none" : "" }} ...${undockOver}>${floating.map(renderFloating)}</div>
        ${dragging && drop?.zone === "float" && html`<div class="window-dock window-undock" style=${undockStyle(undockedRect(undockPoint.x, undockPoint.y))}><span>Float here</span></div>`}
        ${comparing && html`<${ComparisonView} info=${info} compare=${compare} setCompare=${setCompare}
          tabs=${compareTabs} />`}
        ${editing && (rightOpen
          ? html`<div class="sidebar-resizer" onPointerDown=${startRightResize} title="Drag to resize"></div>`
          : html`<button class="sidebar-reopen" onClick=${() => setRightOpen(true)} title="Show the right sidebar (Ctrl/⌘ + →)" aria-label="Show the right sidebar"><${SidebarIcon} /></button>`)}
        ${editing && html`<aside class="right-sidebar" style=${{ width: `${rightShown}px`, display: rightOpen ? "" : "none" }}>
          <${EditSidebar} origin=${origin} dataset=${dataset} stagedChanges=${stagedChanges} affected=${stagedView.affected}
            locked=${stagedView.locked} outdated=${outdated} onForm=${setDatasetOpen} stage=${stage} unstage=${unstage} unstageAll=${unstageAll}
            onApplied=${() => { refreshEditor(); refreshDatabases(); }} onRebuild=${rebuild} onCollapse=${() => setRightOpen(false)} />
        </aside>`}
      </div>
      <div class="bottom">
      ${notice && html`<${Notice} place="page" message=${notice.message} action="Undo" onAction=${() => reopenClosed()} onDismiss=${() => setNotice(null)} />`}
      <footer class="status-bar">
        <${FocusField} info=${info} title=${titles[focusedTab]} />
        <button class="status-field" onClick=${() => picksApi.show("methods")} title=${methodLabel(info.methods[picks.method])}>
          <span class="status-label">Model</span><span class="status-text">${methodSummary(info, picks.method, picks.chartMethods)}</span></button>
        <button class="status-field" onClick=${() => picksApi.show("groups")} title="The rule set shared by all tabs">
          <span class="status-label">Rules</span><span class="status-text">${picks.set} · ${picksApi.rules.filter((r) => !r.disabled).length}</span></button>
        <span class="spacer"></span>
        <button class="status-button" onClick=${() => setSettingsOpen(true)} aria-label="Settings" title="Settings: the colours (rules, types, locations…)"><${PaletteIcon} /></button>
        <button class="status-button" onClick=${() => setShortcutsOpen(true)} aria-label="Shortcuts" title="Keyboard shortcuts"><${KeyboardIcon} /></button>
        <a class="status-button" href=${SOURCE_URL} target="_blank" rel="noopener noreferrer" aria-label="Source code"
          title="Source code of LCA Explorer, free software under the GNU AGPL 3.0 or later"><${SourceIcon} /></a>
      </footer>
      </div>
    </div>
    <//>
    <//>
    <//>`;
}

render(html`<${App} />`, document.getElementById("app"));
