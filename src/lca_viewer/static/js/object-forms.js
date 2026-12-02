// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The staged changes of elementary flows and of impact models of the methods library (`OBJECT_KINDS`): what is typed, its problems, its diff and what the server writes (those of processes are in js/edit.js).
import { notNumber } from "./edit.js";

export {
  FLOW_FIELD_KEYS, flowBase, modelFactorKey, OBJECT_KINDS
};

const same = (a, b) => JSON.stringify(a ?? "") === JSON.stringify(b ?? "");
const changedRows = (rows, label, was, now) => {
  if (same(was, now)) return;
  const text = (v) => String(typeof v === "object" && v !== null ? JSON.stringify(v) : v ?? "").replace(/\r?\n/g, " ⏎ ");
  if (was !== undefined && was !== "") rows.push(["-", `${label}: ${text(was)}`]);
  if (now !== undefined && now !== "") rows.push(["+", `${label}: ${text(now)}`]);
};
const sections = (pairs) => pairs.map(([section, rows]) => ({ section, rows })).filter((s) => s.rows.length);

// ---------------------------------------------------------------- elementary flows
// The fields of a flow with names of their own, as its Information panel edits them: [key of the form, label]. Its unit
// and its type are not edited: every amount of it in the datasets is in that unit
const FLOW_FIELD_KEYS = [["name", "name"], ["compartment", "compartment"], ["subcompartment", "subcompartment"], ["location", "location"],
  ["cas", "CAS number"], ["formula", "formula"], ["synonyms", "synonyms"], ["comment", "comment"]];
// What the project holds of a flow (``/api/brightway/flow``) as the form takes it
function flowBase(read) {
  const [compartment = "", ...rest] = read.categories || [];
  return { name: read.name || "", compartment, subcompartment: rest.join("; "), location: read.location || "", cas: read.cas || "",
    formula: read.formula || "", synonyms: (read.synonyms || []).join("; "), comment: read.comment || "", fields: read.fields || {} };
}
const list = (text) => String(text || "").split(";").map((s) => s.trim()).filter(Boolean);
const flowDiff = (base, form) => {
  const rows = [], fields = [];
  for (const [key, label] of FLOW_FIELD_KEYS) changedRows(rows, label, base[key], form[key]);
  for (const name of new Set([...Object.keys(base.fields || {}), ...Object.keys(form.fields || {})])) {
    changedRows(fields, name.replace(/_/g, " "), base.fields?.[name], form.fields?.[name]);
  }
  return sections([["Flow", rows], ["Fields", fields]]);
};
const FLOW = {
  form: (base) => structuredClone(base),
  diff: flowDiff,
  empty: (base, form) => !flowDiff(base, form).length,
  title: (form) => `Edit flow ${form.name.trim()}`,
  problems: (form, base) => [
    !form.name.trim() && "name the flow",
    !form.compartment.trim() && !!form.subcompartment.trim() && "give the compartment of its subcompartment",
    notNumber(form.fields, base?.fields, "fields") && "a field that holds a number is a number",
  ].filter(Boolean),
  // only what was changed is written
  spec: (form, base, { database, code }) => {
    const set = {};
    for (const key of ["name", "location", "cas", "formula", "comment"]) if (!same(base[key], form[key])) set[key] = form[key].trim();
    if (!same(base.synonyms, form.synonyms)) set.synonyms = list(form.synonyms);
    if (!same(base.compartment, form.compartment) || !same(base.subcompartment, form.subcompartment)) {
      set.categories = [form.compartment.trim(), ...list(form.subcompartment)].filter(Boolean);
    }
    return { database, code, set, fields: form.fields, was_fields: base.fields };
  },
};

// ---------------------------------------------------------------- impact models, of the library or the project
// A change of a model is what is changed, not the model: { meta: { name?, unit?, description? }, factors:
// { key: { database, code, name, categories, unit, cf (typed text; null: removed), was (null: added) } } }
const modelFactorKey = (f) => `${f.database}\u001f${f.code}`;
const number = (text) => Number(String(text).trim().replace(",", "."));
const flowName = (f) => `${f.name || f.code}${f.categories?.length ? ` (${f.categories.join(", ")})` : ""}`;
const parts = (name) => name.map((p) => p.trim()).filter(Boolean);
const modelDiff = (base, form) => {
  const meta = [], factors = [];
  if (form.meta.name) changedRows(meta, "name", base.name.join(" | "), parts(form.meta.name).join(" | "));
  for (const key of ["unit", "description"]) if (form.meta[key] !== undefined) changedRows(meta, key, base[key], form.meta[key]);
  for (const f of Object.values(form.factors)) {
    const changed = f.cf === null || f.was === null || number(f.cf) !== f.was;
    if (!changed) continue;
    if (f.was !== null) factors.push(["-", `${f.was}  ${flowName(f)}`]);
    if (f.cf !== null) factors.push(["+", `${f.cf === "" ? "?" : f.cf}  ${flowName(f)}`]);
  }
  return sections([["Impact model", meta], ["Factors", factors]]);
};
const MODEL = {
  form: () => ({ meta: {}, factors: {} }),
  diff: modelDiff,
  empty: (base, form) => !modelDiff(base, form).length,
  title: (form, base) => `Edit model ${(form.meta.name || base.name).join(" | ")}`,
  problems: (form) => [
    form.meta.name && !parts(form.meta.name).length && "name the model",
    Object.values(form.factors).some((f) => f.cf !== null && (String(f.cf).trim() === "" || !Number.isFinite(number(f.cf)))) && "give each factor a number",
  ].filter(Boolean),
  spec: (form, base, { code }) => ({
    ...(base.project_method ? { project_method: base.name } : { id: code }),
    ...(form.meta.name && !same(parts(form.meta.name), base.name) ? { name: parts(form.meta.name) } : {}),
    ...(form.meta.unit !== undefined && form.meta.unit !== base.unit ? { unit: form.meta.unit } : {}),
    ...(form.meta.description !== undefined && form.meta.description !== base.description ? { description: form.meta.description } : {}),
    set: Object.values(form.factors).filter((f) => f.cf !== null && (f.was === null || number(f.cf) !== f.was))
      .map(({ database, code: flow, name, categories, unit, cf }) => ({ database, code: flow, name, categories, unit, cf: number(cf) })),
    remove: Object.values(form.factors).filter((f) => f.cf === null && f.was !== null).map((f) => [f.database, f.code]),
  }),
};

const OBJECT_KINDS = { flow: FLOW, model: MODEL };
