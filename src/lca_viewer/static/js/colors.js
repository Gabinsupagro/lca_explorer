// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Colours: the rule palette (`applyPalette`), `colorOf`, *Color by* modes, legends, `PALETTE`, `cssVar`.
import { h } from "preact";
import { FLOW_TYPES, flowTypeOf, isFlowRow, organizeLabel } from "./rows.js";

export {
  applyPalette, COLOR_HINTS, COLOR_MODES, colorFor, colorHex, colorKeyOf, colorLegend, colorModeLabel, colorModeOf, colorOf, cssVar,
  groupColors, PALETTE, paletteStamp, RULE_PALETTES, textOn
};

// Colour per group: a group row and the rows below it (the nearest group wins) share one
// hue, derived from the rule that made the group (its name, or the field of a group-by
// rule) so that a group keeps its colour when others change, and matches its rule's swatch
const hueOf = (key) => [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
// The colours of the rules (the Settings dialog, kept by the workspace with its rules): ``keys`` are the rules of the set
// in use, in order; the palette gives its colours in that order ("auto": a hue derived from the name), a colour picked for
// a rule (``picked``: key -> "#rrggbb") wins. ``paletteStamp`` changes with any of them, for the memos that hold colours.
let rulePalette = { name: "auto", keys: [], own: {}, picked: {} };
let paletteStamp = "auto";
// The palette of the rule colours, from the picks (App sets it at each render)
function applyPalette(picks) {
  rulePalette = { name: picks?.palette || "auto", keys: [...new Set([picks?.defaultSet, ...Object.keys(picks?.sets || {})].flatMap((n) => picks?.sets[n] || []).map((r) => r.by || r.name))], own: picks?.palettes || {},
    picked: picks?.ruleColors || {} };
  paletteStamp = `${rulePalette.name}|${rulePalette.keys.join("|")}|${JSON.stringify(rulePalette.own[rulePalette.name] || "")}|${JSON.stringify(rulePalette.picked)}`;
}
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
// Color by (one mode at a time): "group" (the rules of the Rules panel), "type" (of exchange), or a value of the row:
// "location", a field the database records (activity type, a classification: processes), "compartment" (elementary
// flows). ``view.groupColors`` false: none.
const COLOR_MODES = { group: "Rules", type: "Type", location: "Location", activity_type: "Activity type", compartment: "Compartment" };
const colorModeLabel = (mode) => COLOR_MODES[mode] || organizeLabel(mode);  // else a field the database records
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
