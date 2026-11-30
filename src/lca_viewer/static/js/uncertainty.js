// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The uncertainty and pedigree of an exchange: Brightway's types and their parameters, their words, what a typed one lacks.
import { fmt } from "./format.js";

export {
  PEDIGREE, pedigreeText, pedigreeTip, UNCERTAINTY_FIELDS, UNCERTAINTY_TYPES, uncertaintyProblem, uncertaintySummary, uncertaintyText
};

// Brightway's uncertainty type ids (stats_arrays)
const UNCERTAINTY_TYPES = ["undefined", "none", "lognormal", "normal", "uniform", "triangular", "Bernoulli",
  "discrete uniform", "Weibull", "gamma", "beta", "generalized extreme value", "Student's t"];
// The parameters typed for each type: [key, label] (lca_viewer.sources.UNCERTAINTY_PARAMETERS; a lognormal: its SD², and
// the one before the pedigree where the exchange records it)
const UNCERTAINTY_FIELDS = {
  2: [["sd2", "SD²"], ["sd2_basic", "SD² before pedigree"]],
  3: [["scale", "Standard deviation"]],
  4: [["minimum", "Minimum"], ["maximum", "Maximum"]],
  5: [["minimum", "Minimum"], ["loc", "Mode"], ["maximum", "Maximum"]],
  6: [["loc", "Probability"]],
  7: [["minimum", "Minimum"], ["maximum", "Maximum"]],
  8: [["scale", "Scale"], ["shape", "Shape"], ["loc", "Offset"]],
  9: [["scale", "Scale"], ["shape", "Shape"], ["loc", "Offset"]],
  10: [["loc", "α"], ["shape", "β"], ["minimum", "Minimum"], ["maximum", "Maximum"]],
  11: [["loc", "Location"], ["scale", "Scale"], ["shape", "Shape"]],
  12: [["shape", "Degrees of freedom"], ["loc", "Location"], ["scale", "Scale"]],
};
// May be left empty: the mean of a normal and the mode of a triangular are the amount, an offset is zero
const OPTIONAL = { 3: ["loc"], 5: ["loc"], 8: ["loc"], 9: ["loc"], 10: [], 11: ["loc"], 12: ["loc"] };
// The data quality scores of the pedigree matrix, [key, label]: what *+ Add pedigree scores* starts with, and the order
// the scores are read in. An exchange can record others: they show by their names
const PEDIGREE = [
  ["reliability", "reliability"], ["completeness", "completeness"], ["temporal correlation", "time"],
  ["geographical correlation", "geography"], ["further technological correlation", "technology"],
];
// The scores of a pedigree as [label, score], those of the matrix first
function scores(pedigree) {
  const known = PEDIGREE.map(([k]) => k);
  return [...PEDIGREE.map(([k, label]) => [label, pedigree[k]]),
    ...Object.keys(pedigree).filter((k) => !known.includes(k)).map((k) => [k, pedigree[k]])];
}
const pedigreeText = (pedigree) => (pedigree ? scores(pedigree).map(([, v]) => v ?? "–").join(",") : "");
const pedigreeTip = (pedigree) => (pedigree ? scores(pedigree).map(([label, v]) => `${label} ${v ?? "–"}`).join(" · ") : undefined);

// The uncertainty an exchange of the built database records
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
// The uncertainty of an exchange as typed ({ type, sd2 | parameters }), in a few words; "" for none
function uncertaintySummary(u) {
  const type = Number(u?.type) || 0;
  if (type <= 1) return "";
  const values = (UNCERTAINTY_FIELDS[type] || []).filter(([k]) => u[k] !== undefined && u[k] !== "")
    .map(([k, label]) => `${label.replace(/^Standard deviation$/, "sd").replace(/^(Minimum|Maximum)$/, (w) => w.slice(0, 3).toLowerCase())} ${u[k]}`);
  return `${UNCERTAINTY_TYPES[type] ?? `type ${type}`}${values.length ? `, ${values.join(", ")}` : ""}`;
}
// What keeps the uncertainty of an exchange from being written, else null
function uncertaintyProblem(e) {
  const u = e.uncertainty, type = Number(u?.type) || 0;
  if (type <= 1) return null;
  const empty = (v) => v === undefined || String(v).trim() === "";
  if (type === 2) {
    if (!empty(u.sd2_basic) && !(Number(u.sd2_basic) >= 1)) return "SD² before pedigree is at least 1";
    return Number(u.sd2) > 1 ? null : "SD² must be greater than 1";
  }
  for (const [key, label] of UNCERTAINTY_FIELDS[type] || []) {
    if (empty(u[key]) && !(OPTIONAL[type] || []).includes(key)) return `give the ${label.toLowerCase()} of each uncertainty`;
    if (!empty(u[key]) && !Number.isFinite(Number(u[key]))) return "the parameters of an uncertainty are numbers";
  }
  if (!empty(u.minimum) && !empty(u.maximum) && !(Number(u.minimum) < Number(u.maximum))) return "the minimum of an uncertainty is less than its maximum";
  return null;
}
