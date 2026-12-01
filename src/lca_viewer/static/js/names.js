// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Name display (glossary 3.2): the names of impact models, processes and flows; recipes; chart labels.
import { useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { count, unit } from "./format.js";
import { loadPreference } from "./prefs.js";
import { colorKeyOf, colorModeOf, cssVar } from "./colors.js";
import { frontier, pick, shortLabel } from "./rows.js";
import { RECIPE_PREFERENCES } from "./picks.js";

export {
  applyNaming, baseRowNames, chartItems, DEFAULT_NAME_FORMAT, DEFAULT_NAMING, DEFAULT_RECIPE, familyKey, fitLabel,
  flowHeaderLine, flowTitleNames, LABEL_WIDTH, legendOf, METHOD_TOKENS, methodLabel, methodPath, methodRow, methodTitle,
  nameFormat, nameItems, nameStamp, namingOf, namingRecipe, processCell, processHeaderLine, processLabel, processNames,
  processTitle, productNameOf,
  productOf, RecipeEditor, richSafe, rowNames, sameRecipe, secondaryName, textWidth, viewNaming
};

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
const compartmentOf = (flow) => [flow.compartment, flow.subcompartment].filter(Boolean).join(", ");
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
// a process by its reference product, its location in grey; a flow by its substance, its compartments in grey. And the
// **header line** of their windows, under the name (``header``, ``flowHeader``: see ``headerLine``)
const DEFAULT_RECIPE = { main: "{product}", secondary: "{location}", flowMain: "{substance}", flowSecondary: "{compartment}, {subcompartment}",
  header: "{type} · {product} · {unit}", flowHeader: "Flow · {kind} · {unit}" };
const NAME_PARTS = ["main", "secondary", "flowMain", "flowSecondary"];  // those that make a name (not the header line)

function joinValues(values, limit = 3) {
  const unique = [...new Set(values.filter(Boolean))];
  return unique.length <= limit ? unique.join(", ") : `${unique.slice(0, limit).join(", ")} +${unique.length - limit}`;
}
// The field a token stands for: one of RECIPE_TOKENS, or a classification the processes record, under its own name
const tokenField = (key, metas) => RECIPE_TOKENS[key]
  || (metas.some((m) => `classification.${key}` in m) ? `classification.${key}` : null);
function applyRecipe(recipe, metas, limit = 3) {
  return recipe
    .replace(/\{([^{}]+)\}/g, (token, key) => (tokenField(key, metas) ? joinValues(metas.map((m) => m[tokenField(key, metas)]), limit) : token))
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
// Tabs panel and the compare windows): the *Name display* (Settings › Names), one setting of the app, the same for every
// database, kept in the picks: ``{ recipe }``, a main part and a secondary part in grey for the processes (``main``,
// ``secondary``, with the tokens of RECIPE_TOKENS) and for the flows (``flowMain``, ``flowSecondary``, with those of
// FLOW_RECIPE_TOKENS). Its Default settings (Settings › Names) set DEFAULT_RECIPE.
const DEFAULT_NAMING = { recipe: { ...DEFAULT_RECIPE } };
// The formats it had before, as buttons: kept by name in a picks saved then ({ process, flow, recipe }), read as recipes
const PROCESS_NAMINGS = { product: { main: "{product}", secondary: "{location}" }, activity: { main: "{name}", secondary: "{location}" } };
const FLOW_NAMINGS = { full: { flowMain: "{substance}", flowSecondary: "{compartment}, {subcompartment}" }, short: { flowMain: "{substance}", flowSecondary: "" } };
// The full names of before (``view.naming`` "full"): the activity name, the location; the flow's compartments
const FULL_RECIPE = { ...PROCESS_NAMINGS.activity, ...FLOW_NAMINGS.full };
let nameDisplay = DEFAULT_NAMING;  // the picks's, set by App
// The names of impact models, processes and flows, from the picks (App sets them at each render)
function applyNaming(picks) {
  nameFormat = picks?.nameFormat || DEFAULT_NAME_FORMAT;
  nameDisplay = picks?.naming || DEFAULT_NAMING;
  nameStamp = JSON.stringify([nameFormat, nameDisplay]);  // the memos that hold names follow the recipe too
}
// The recipe of a name display (one of a picks saved with the former buttons: their parts in place of its own)
function namingRecipe(n = nameDisplay) {
  return { ...DEFAULT_RECIPE, ...(n?.recipe || {}), ...(PROCESS_NAMINGS[n?.process] || {}), ...(FLOW_NAMINGS[n?.flow] || {}) };
}
// Whether two recipes name alike (the header line, of the windows only, does not count)
const sameRecipe = (a, b) => NAME_PARTS.every((k) => (a[k] || "") === (b[k] || ""));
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
// The secondary part of a name (``qual``: the location of a process, the compartment of a flow, as the name display
// says), in grey after it
const secondaryName = (qual) => (qual ? html`<span class="loc-chip">${qual}</span>` : "");
// A flow ({ name, compartment, subcompartment } or { name, place: "air, urban air…" }) named by the name display: { main, qual }
function flowTitleNames(f, n = nameDisplay) {
  const split = f.subcompartment === undefined;
  const [compartment, ...sub] = String((split ? f.place ?? f.compartment : f.compartment) || "").split(", ");
  const flow = { name: f.name, compartment: split ? compartment : f.compartment, subcompartment: split ? sub.join(", ") : f.subcompartment };
  return flowNames(flow, "custom", namingRecipe(n));
}

// ---------------------------------------------------------------- the header line of a window
// Under the name of a process or a flow window, a recipe of parts separated by ·, with a token for any field the database
// records. A part whose tokens are all empty is left out (with its words), as is the separator an empty token leaves.
// Process tokens: those of the names (``RECIPE_TOKENS``), the classifications, and any other field of the process, of its
// dataset (``details``) or of its reference product exchange, by its name. Flow tokens: ``FLOW_HEADER_TOKENS``, then any
// other field of its record, by its name
const HEADER_TOKENS = { ...RECIPE_TOKENS, "location name": "location_name" };
const FLOW_HEADER_TOKENS = { ...FLOW_RECIPE_TOKENS, kind: "kind", unit: "unit", location: "location", type: "type",
  "CAS number": "cas", formula: "formula", synonyms: "synonyms", comment: "comment", id: "id" };
// A value of a field as one line of text, whatever it is, nested as stored
function headerText(v) {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(6)));
  if (Array.isArray(v)) {
    const pair = (x) => Array.isArray(x) && x.length === 2 && typeof x[0] === "string";  // as a classification
    return v.map((x) => (pair(x) ? [x[0], headerText(x[1])].filter(Boolean).join(": ") : headerText(x))).filter(Boolean).join(", ");
  }
  if (typeof v === "object") {
    return Object.entries(v).map(([k, x]) => [k, headerText(x)]).filter(([, t]) => t).map(([k, t]) => `${k}: ${t}`).join(", ");
  }
  return String(v).replace(/\s+/g, " ").trim();
}
// What an empty token leaves in a part: empty brackets, doubled and dangling separators
const tidyPart = (text) => text.replace(/\(\s*\)|\[\s*\]/g, "").replace(/([|,;/-])(\s*\1)+/g, "$1").replace(/\s+/g, " ")
  .replace(/^[\s|,;:/-]+|[\s|,;:/-]+$/g, "");
function headerLine(recipe, value) {
  return recipe.split("·").map((part) => {
    let tokens = 0, empty = 0;
    const text = part.replace(/\{([^{}]+)\}/g, (token, key) => {
      const found = headerText(value(key));
      tokens += 1;
      if (!found) empty += 1;
      return found;
    });
    if (tokens && empty === tokens) return "";
    return (empty ? tidyPart(text) : text).trim();
  }).filter(Boolean).join(" · ");
}
// A field ``key`` of an object (its own: a token such as {constructor} finds nothing)
const fieldOf = (object, key) => (object && Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined);
const filled = (v) => v !== undefined && v !== null && v !== "";
// The header line of a process (``info``: as ``/api/activity`` gives it, with its ``details``; ``production``: its
// reference product exchange, once read)
function processHeaderLine(info, production, n = nameDisplay) {
  return headerLine(namingRecipe(n).header, (key) => {
    const field = fieldOf(HEADER_TOKENS, key) || (fieldOf(info, `classification.${key}`) !== undefined ? `classification.${key}` : key);
    const found = [fieldOf(info, field), fieldOf(info.details, field), fieldOf(production, field)].find(filled);
    return field === "unit" ? unit(found) : found;
  });
}
// The header line of a flow (``info``: as ``/api/flow`` gives it, ``fields``: the others of its record)
function flowHeaderLine(info, n = nameDisplay) {
  const record = { ...info, ...info.description, kind: info.resource ? "resource" : "emission" };
  return headerLine(namingRecipe(n).flowHeader, (key) => {
    const field = fieldOf(FLOW_HEADER_TOKENS, key) || key;
    const found = [fieldOf(record, field), fieldOf(info.fields, field)].find(filled);
    return field === "unit" ? unit(found) : found;
  });
}
// The tokens a header line offers (``recorded``: the names of the fields the database records, ``/api/header-fields``;
// none: no database open). A field with a token of its own goes by it
const TOKEN_NAMES = { process: { reference_product: "product", activity_type: "type", location_name: "location name" },
  flow: { name: "substance", cas: "CAS number" } };
const HEADER_BASE = { process: ["type", "product", "unit", "name", "location", "database"],
  flow: ["substance", "compartment", "subcompartment", "kind", "unit"] };
function headerTokens(kind, recorded) {
  const found = (recorded || []).map((f) => fieldOf(TOKEN_NAMES[kind], f) || f.replace(/^classification\./, ""));
  return [...new Set([...HEADER_BASE[kind], ...found])].filter((t) => !/[{}·]/.test(t));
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

// The recipe of the names: its main part, grey part and header line for processes and for flows (``kinds``), the tokens
// inserted in the field last focused. The Names section of Settings shows it, with its Default settings.
// ``fields``: the fields of the database open (none: no database): the tokens offered are of what it records.
// ``recorded``: every field it records ({ process, flow }, ``/api/header-fields``), the tokens of the header lines
function RecipeEditor({ recipe, setRecipe, example, fields, recorded, kinds = ["process", "flow"] }) {
  const processTokens = [...Object.keys(RECIPE_TOKENS).filter((t) => !["type", "isic", "cpc"].includes(t) || !fields
    || fields.includes(RECIPE_TOKENS[t])), ...(fields || []).filter((f) => f.startsWith("classification.")).map((f) => f.slice(15))];
  const inputs = { main: useRef(null), secondary: useRef(null), header: useRef(null), flowMain: useRef(null),
    flowSecondary: useRef(null), flowHeader: useRef(null) };
  const [chosen, setTarget] = useState(kinds[0] === "flow" ? "flowMain" : "main");  // field receiving inserted tokens
  const target = kinds.includes(chosen.startsWith("flow") ? "flow" : "process") ? chosen : kinds[0] === "flow" ? "flowMain" : "main";
  const kind = target.startsWith("flow") ? "flow" : "process";
  const part = /header$/i.test(target) ? "header line" : /main$/i.test(target) ? "main" : "secondary";
  const offered = part === "header line" ? headerTokens(kind, recorded?.[kind])
    : kind === "flow" ? Object.keys(FLOW_RECIPE_TOKENS) : processTokens;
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
        ${field("header", "Header line")}
      </div>`}
      ${kinds.includes("flow") && html`<div class="row">
        <span class="recipe-kind">Flows</span>
        ${field("flowMain", "Main")}
        ${field("flowSecondary", "Secondary (grey)")}
        ${field("flowHeader", "Header line")}
      </div>`}
      <div class="row tokens">Insert in ${kind} ${part}:
        ${offered.map((t) => html`<button class="token" onClick=${() => insert(t)}>{${t}}</button>`)}
      </div>
      ${example && html`<p class="note">e.g. <span class="example-main">${example.main}</span>${example.qual && html` <span class="muted">${example.qual}</span>`}${" — when items are combined, their values are listed comma-separated"}</p>`}
    </div>`;
}
