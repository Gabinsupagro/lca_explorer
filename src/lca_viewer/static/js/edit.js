// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Editing (glossary 4.4 staged change): the working copies of datasets (`useWorking`, staged as they are edited), their diff, the fields of the windows being edited (`Field`, `EditState`, `AddExchange`), the *New process* dialog, the *Changes* panel of the left sidebar.
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { openProject, serverRequest } from "./api.js";
import { unit } from "./format.js";
import { EditorContext } from "./state.js";
import { Chevron } from "./icons.js";
import { EmptyState, Modal, Popover } from "./overlays.js";
import { MenuSelect } from "./menus.js";
import { nodeLabel, NodePicker } from "./search.js";
import { LocationField } from "./suggest.js";
import { pedigreeText, uncertaintyProblem, uncertaintySummary, UNCERTAINTY_FIELDS } from "./uncertainty.js";
import { OBJECT_KINDS } from "./object-forms.js";

export {
  AddExchange, bwQuery, ChangesPanel, DATASET_SECTIONS, datasetMenu, datasetUrl, diffMarks, Editable,
  editButton, editKeys, EditState, exchangeKeys, Field, NewProcessDialog, notNumber, patchExchange, quickEdit,
  stageDeletion, usersOf, useEditKey, useObjectWorking, useWorking
};

// ---------------------------------------------------------------- a dataset as it is edited
// A process of a Brightway project, entered as in SimaPro (lca_viewer.editing)
const DATASET_SECTIONS = [
  ["technosphere", "Inputs from technosphere", "process", "Add an input: search a process"],
  ["resource", "Inputs from nature", "resource", "Add a resource: search it"],
  ["emission", "Emissions", "emission", "Add an emission: search it and its compartment"],
  ["waste", "Waste to treatment", "waste", "Add a waste: search the process treating it"],
  ["avoided", "Avoided products", "process", "Add an avoided product: search the process it replaces"],
];
const KIND = { create: "New", edit: "Edit", delete: "Delete", flow: "Flow", model: "Model" };
const bwQuery = (o) => `folder=${encodeURIComponent(o.folder)}&project=${encodeURIComponent(o.project)}`;
const datasetUrl = (o, database, code) => `/api/brightway/dataset?${bwQuery(o)}&database=${encodeURIComponent(database)}&code=${encodeURIComponent(code)}`;

// A dataset as it is edited (its *form*): amounts are text. ``fields``: what the database records besides, whatever it
// is, as stored (what is typed over becomes text; the server gives it back its type). A copy has no identity: no ids,
// no product codes. ``id`` (of an exchange, of a product's exchange) lets the server change what is there instead of
// rewriting it.
const asText = (v) => (v === null || v === undefined ? "" : String(v));
const mapValues = (object, change) => Object.fromEntries(Object.entries(object || {}).map(([k, v]) => [k, change(v)]));
// The uncertainty, pedigree and formula of an exchange as typed
const exchangeExtras = (e) => ({ uncertainty: mapValues(e.uncertainty || { type: 0 }, asText),
  pedigree: e.pedigree ? mapValues(e.pedigree, asText) : null, formula: e.formula || "", variable: e.variable || "" });
function formOf(read, copy = false) {
  return {
    ...(copy ? {} : { database: read.database }),
    process: { name: copy ? `${read.process.name} (copy)` : read.process.name, location: read.process.location || "GLO",
      comment: read.process.comment || "", fields: read.process.fields || {} },
    products: read.products.map((p) => ({ ...(copy ? {} : { code: p.code, id: p.id, processCode: p.process_code }), name: p.name,
      amount: String(p.amount), unit: p.unit, allocation: String(p.allocation), comment: p.comment || "", fields: p.fields || {} })),
    exchanges: read.exchanges.map((e) => ({ ...(copy ? {} : { id: e.id }), section: e.section, node: e.node, amount: String(e.amount),
      comment: e.comment || "", ...exchangeExtras(e) })),
  };
}
// A form staged by an earlier version of the app says less than one does now: what it does not say is as the project
// holds it (``base``), but what it typed
function completed(form, base) {
  if (!form || (form.process.fields && form.exchanges.every((e) => e.uncertainty))) return form;
  const held = (e) => base?.exchanges.find((x) => e.id && x.id === e.id);
  const { documentation, ...process } = form.process;
  return { ...form, process: { ...process, fields: process.fields
      || { ...(base?.process.fields || {}), ...(Object.values(documentation || {}).some(Boolean) ? { documentation } : {}) } },
    products: form.products.map((p) => ({ fields: base?.products.find((x) => x.code && x.code === p.code)?.fields || {}, ...p })),
    exchanges: form.exchanges.map(({ sd2, ...e }) => {
      if (e.uncertainty) return e;
      const was = held(e);
      return { ...exchangeExtras(was || {}), ...(sd2 ? { uncertainty: { ...(was?.uncertainty || {}), type: "2", sd2 } } : {}), ...e };
    }) };
}

// The database a form writes into
const targetOf = (form) => (form.database === "__new__" ? (form.newDatabase || "").trim() : form.database);

// What the server writes for a form (``code``: the dataset it replaces, if any)
// The uncertainty typed, as numbers: only the parameters of its type
const uncertaintySpec = (u) => {
  const type = Number(u?.type) || 0;
  return { type, ...Object.fromEntries((UNCERTAINTY_FIELDS[type] || []).filter(([k]) => asText(u[k]) !== "").map(([k]) => [k, Number(u[k])])) };
};
function specOf(form, code) {
  const several = form.products.length > 1;
  return {
    database: targetOf(form), new_database: form.database === "__new__", ...(code ? { code } : {}),
    process: form.process,
    products: form.products.map((p) => ({ code: p.code, name: p.name, unit: p.unit, comment: p.comment,
      amount: Number(p.amount), allocation: several ? Number(p.allocation) : 100, fields: p.fields })),
    exchanges: form.exchanges.map((e) => ({ id: e.id, section: e.section, database: e.node.database, code: e.node.code,
      amount: Number(e.amount), comment: e.comment,
      ...(e.uncertainty ? { uncertainty: uncertaintySpec(e.uncertainty), formula: e.formula || "", variable: e.variable || "",
        pedigree: e.pedigree && mapValues(e.pedigree, Number) } : { sd2: e.sd2 ? Number(e.sd2) : null }) })),
  };
}

// A text typed over a number of ``was`` that is none: the name of its field, else null
function notNumber(now, was, name) {
  if (typeof was === "number") return asText(now).trim() !== "" && !Number.isFinite(Number(now)) ? name : null;
  if (!was || typeof was !== "object" || !now || typeof now !== "object") return null;
  for (const [key, value] of Object.entries(now)) {
    const found = notNumber(value, was[key], Array.isArray(now) ? name : key);
    if (found) return found;
  }
  return null;
}
// What keeps a form from being staged (``base``: what the project holds)
function problemsOf(form, base) {
  const wrong = notNumber(form.process.fields, base?.process.fields, "fields")
    || form.products.map((p) => notNumber(p.fields, base?.products.find((x) => x.code === p.code)?.fields, p.name)).find(Boolean);
  const several = form.products.length > 1;
  const shares = form.products.reduce((s, p) => s + (Number(p.allocation) || 0), 0);
  return [
    !targetOf(form) && "choose a database",
    !form.process.name.trim() && "name the process",
    form.products.some((p) => !p.name.trim() || !Number(p.amount)) && "give each product a name and an amount",
    several && Math.abs(shares - 100) > 1e-6 && `the allocation percentages add up to ${shares}, not 100`,
    form.exchanges.some((e) => String(e.amount).trim() === "" || Number.isNaN(Number(e.amount))) && "give each exchange an amount",
    form.exchanges.map(uncertaintyProblem).find(Boolean),
    wrong && `${wrong} is a number`,
  ].filter(Boolean);
}

// What keeps a draft from being staged: of a dataset, or of a flow or an impact model
const problemsFor = (draft) => (OBJECT_KINDS[draft.kind]?.problems ?? problemsOf)(draft.form, draft.base);

// ---------------------------------------------------------------- the diff of a dataset
// A form as lines of text, as the lines of a file git would track: key -> { section, text, link: what it points to }
const asNumber = (v) => (String(v).trim() !== "" && Number.isFinite(Number(v)) ? String(Number(v)) : String(v));
const oneLine = (v) => String(v ?? "").replace(/\r?\n/g, " ⏎ ");
// The uncertainty, pedigree and formula of an exchange, after its line
function extrasText(e) {
  return [uncertaintySummary(e.uncertainty), e.pedigree && `pedigree ${pedigreeText(e.pedigree)}`,
    e.formula && `formula ${oneLine(e.formula)}`, e.variable && `variable ${e.variable}`].filter(Boolean).map((t) => `  ${t}`).join("");
}
// The lines of a value nested as it is: one per part, named by the path to it. An empty one has its line too: a field
// just added is a difference, kept while it is typed (written, it is none)
function flatten(add, key, section, name, value) {
  if (value === null || value === undefined) return;
  const pair = (x) => Array.isArray(x) && x.length === 2 && typeof x[0] === "string" && (x[1] === null || typeof x[1] !== "object");
  if (Array.isArray(value) && value.every((x) => x === null || typeof x !== "object")) add(key, section, `${name}: ${oneLine(value.join("; "))}`);
  else if (Array.isArray(value) && value.every(pair)) value.forEach(([n, v], i) => add(`${key}/${i}`, section, `${name} › ${n}: ${oneLine(v)}`));
  else if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) flatten(add, `${key}/${k}`, section, `${name} › ${Array.isArray(value) ? Number(k) + 1 : k.replace(/_/g, " ")}`, v);
  } else add(key, section, `${name}: ${oneLine(value)}`);
}
function linesOf(form) {
  const lines = new Map();
  if (!form) return lines;
  const add = (key, section, text, link = "") => lines.set(key, { section, text, link });
  const p = form.process;
  add("name", "Process", `name: ${p.name}`);
  add("location", "Process", `location: ${p.location}`);
  if (p.comment) flatten(add, "comment", "Process", "comment", p.comment);
  for (const [k, v] of Object.entries(p.fields || {})) flatten(add, `field:${k}`, "Process", k.replace(/_/g, " "), v);
  const several = form.products.length > 1;
  form.products.forEach((x, i) => {
    add(`product:${x.code || i}`, "Products",
      `${asNumber(x.amount)} ${unit(x.unit)}  ${x.name}${several ? `  (${asNumber(x.allocation)} %)` : ""}${x.comment ? `  # ${oneLine(x.comment)}` : ""}`);
    for (const [k, v] of Object.entries(x.fields || {})) flatten(add, `product:${x.code || i}/${k}`, "Products", k.replace(/_/g, " "), v);
  });
  const seen = {};
  for (const [section, title] of DATASET_SECTIONS) {
    for (const e of form.exchanges.filter((x) => x.section === section)) {
      const link = `${e.node.database}/${e.node.code}`;
      seen[link] = (seen[link] || 0) + 1;
      add(e.id ? `exchange:${e.id}` : `added:${section}:${link}:${seen[link]}`, title,
        `${e.amount === "" ? "?" : asNumber(e.amount)} ${unit(e.node.unit || "")}  ${e.node.name} (${nodeLabel(e.node)})${extrasText(e)}${e.comment ? `  # ${oneLine(e.comment)}` : ""}`, link);
    }
  }
  return lines;
}
// What changed from ``base`` to ``form`` (either may be missing: a new dataset, a deleted one), by section:
// [{ section, rows: [["-" | "+", text]] }]
function diffForms(base, form) {
  const a = linesOf(base), b = linesOf(form);
  const sections = ["Process", "Products", ...DATASET_SECTIONS.map(([, title]) => title)];
  return sections.map((section) => {
    const rows = [];
    for (const [key, line] of a) {
      if (line.section !== section) continue;
      const now = b.get(key);
      if (!now) rows.push(["-", line.text]);
      else if (now.text !== line.text || now.link !== line.link || now.section !== section) rows.push(["-", line.text], ["+", now.text]);
    }
    for (const [key, line] of b) if (line.section === section && !a.has(key)) rows.push(["+", line.text]);
    return { section, rows };
  }).filter((s) => s.rows.length);
}

// The key of each exchange of a form among its lines (see ``linesOf``)
function exchangeKeys(form) {
  const keys = [], seen = {};
  for (const [section] of DATASET_SECTIONS) {
    form.exchanges.forEach((e, i) => {
      if (e.section !== section) return;
      const link = `${e.node.database}/${e.node.code}`;
      seen[link] = (seen[link] || 0) + 1;
      keys[i] = e.id ? `exchange:${e.id}` : `added:${section}:${link}:${seen[link]}`;
    });
  }
  return keys;
}
// How a line of a form stands against what the project holds: "added", "changed" or "" (for a new dataset, "": all
// of it is)
function diffMarks(base, form) {
  const before = linesOf(base), now = linesOf(form);
  return (key) => {
    const was = before.get(key), is = now.get(key);
    return !base ? "" : !was ? "added" : was.text !== is?.text || was.link !== is.link ? "changed" : "";
  };
}

// ---------------------------------------------------------------- the working copies
// What is being typed is ahead of what the server has staged: ``drafts`` holds it (key -> { key, kind, id, database,
// code, base, form, ctx, error }) until it is staged. A draft that cannot be staged (an amount missing, allocations
// not adding up) stays here, and the last version staged stays staged.
const drafts = new Map();
const draftListeners = new Set();
const timers = new Map();
let staging = Promise.resolve();  // one request at a time, in the order of the edits
const STAGE_DELAY = 600;
const draftsChanged = () => draftListeners.forEach((listen) => listen());
function useDrafts() {
  const [, setStamp] = useState(0);
  useEffect(() => {
    const listen = () => setStamp((n) => n + 1);
    draftListeners.add(listen);
    return () => draftListeners.delete(listen);
  }, []);
  return drafts;
}
const scopeOf = (ctx) => `${ctx.origin.folder}\n${ctx.origin.project}\n`;
const keyOf = (ctx, { kind, id, database, code }) => scopeOf(ctx) + (kind === "create" ? `new\n${id}` : `${database}\n${code}`);
const stagedOf = (ctx, entry) => ctx.findStaged((c) => (entry.kind === "create" ? c.id === entry.id
  : c.kind !== "create" && c.database === entry.database && c.code === entry.code));

// Change a working copy by ``patch(form)`` (``entry``: what it is, with the form to start from); it is staged shortly after
function editDraft(ctx, entry, patch) {
  const form = structuredClone(drafts.get(entry.key)?.form ?? entry.form);
  patch(form);
  drafts.set(entry.key, { ...entry, form, ctx, error: null });
  draftsChanged();
  clearTimeout(timers.get(entry.key));
  timers.set(entry.key, setTimeout(() => flushDraft(entry.key), STAGE_DELAY));
}
// Stage a draft now; resolves with what keeps it from being staged, else null
function flushDraft(key) {
  clearTimeout(timers.get(key));
  timers.delete(key);
  staging = staging.then(() => send(key));
  return staging;
}
async function send(key) {
  const draft = drafts.get(key);
  if (!draft) return null;
  try {
    const problem = problemsFor(draft)[0];
    if (problem) return problem;
    const { ctx, kind, form } = draft;
    const staged = stagedOf(ctx, draft);
    const type = OBJECT_KINDS[kind];
    // an edit back to what the project holds is no change any more
    if (type ? type.empty(draft.base, form) : kind === "edit" && !diffForms(draft.base, form).length) { if (staged) await ctx.unstage(staged.id); }
    else if (type) {
      await ctx.stage({ id: staged?.id, kind, title: type.title(form, draft.base), database: draft.database, code: draft.code,
        spec: type.spec(form, draft.base, draft), form, base: draft.base, open: draft.open });
    } else {
      await ctx.stage({ id: kind === "create" ? draft.id : staged?.id, kind, title: `${KIND[kind]} ${form.process.name.trim()}`,
        database: targetOf(form), ...(kind === "edit" ? { code: draft.code } : {}),
        spec: specOf(form, kind === "edit" ? draft.code : null), form, base: draft.base });
    }
  } catch (err) {
    const now = drafts.get(key);
    if (now?.form === draft.form) { drafts.set(key, { ...now, error: err.message }); draftsChanged(); }
    return err.message;
  }
  if (drafts.get(key)?.form === draft.form) { drafts.delete(key); draftsChanged(); }
  return null;
}
function dropDraft(key) {
  clearTimeout(timers.get(key));
  timers.delete(key);
  if (drafts.delete(key)) draftsChanged();
}
// Take a change back, as typed and as staged (``entry``: { kind, id, database, code })
function discard(ctx, entry) {
  dropDraft(keyOf(ctx, entry));
  staging = staging.then(() => { const staged = stagedOf(ctx, entry); return staged && ctx.unstage(staged.id); }).catch((e) => window.alert(e.message));
  return staging;
}

// A flow or an impact model of the library being edited. ``target``: { kind: "flow" | "model", database, code (a
// flow's; "library" and the method's id for a model), base (what is held, as its form takes it), open (what opens its
// window from the *Changes* panel) }; null: nothing to edit. As ``useWorking``: { form, base, locked, staged, changed,
// problem, change(patch), discard() }
function useObjectWorking(ctx, target) {
  const all = useDrafts();
  if (!target || !ctx.origin) return null;
  const { kind, database, code, base, open } = target;
  const key = keyOf(ctx, { kind, database, code });
  const staged = ctx.staged.find((c) => c.kind === kind && c.database === database && c.code === code);
  const draft = all.get(key);
  const type = OBJECT_KINDS[kind];
  const held = draft?.base ?? staged?.base ?? base;
  const entry = { kind, key, database, code, base: held, open, form: draft?.form ?? staged?.form ?? type.form(held) };
  const locked = ctx.locked.includes(database);
  return { form: entry.form, base: held, database, locked, staged, changed: !!(staged || draft),
    problem: draft ? draft.error || type.problems(draft.form, draft.base)[0] || null : null,
    change: (patch) => { if (!locked) editDraft(ctx, entry, patch); }, discard: () => discard(ctx, entry) };
}

// The pencil of a flow or impact model window (``windowKey``: its tab's id, or a floating window's key): its edit
// mode, as a process window's. ``blocked``: why it cannot be edited (null: it can)
function editButton(ctx, windowKey, blocked) {
  if (!windowKey) return null;
  const on = ctx.isEditing(windowKey) && !!ctx.origin && !blocked;
  return {
    on, disabled: !on && !!blocked,
    title: blocked || (on ? "Stop editing (e). What you changed stays staged" : "Edit (e): its fields, changed in place and staged"),
    toggle: () => { ctx.setEditing(windowKey, !on); if (!on) ctx.showChanges(); },
  };
}
// The keys of a window with e for its pencil
const editKeys = (button, handler) => (e) => {
  if (e.key === "e" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && button && !button.disabled
    && !e.target.closest("input, textarea, select, [contenteditable]")) {
    e.preventDefault();
    button.toggle();
  } else handler?.(e);
};
// e on the tab in focus, pressed outside its window (App sends it)
function useEditKey(windowKey, button) {
  const current = useRef(button);
  current.current = button;
  useEffect(() => {
    const on = (e) => { if (e.detail?.id === windowKey && current.current && !current.current.disabled) current.current.toggle(); };
    document.addEventListener("lca:edit", on);
    return () => document.removeEventListener("lca:edit", on);
  }, [windowKey]);
}

// The dataset the project holds, read again once changes are applied
function useDataset(ctx, database, code) {
  const key = ctx.origin && database && code ? `${ctx.origin.folder}\n${ctx.origin.project}\n${database}\n${code}` : null;
  const [state, setState] = useState({});
  useEffect(() => {
    if (!key) return;
    let live = true;
    serverRequest(datasetUrl(ctx.origin, database, code))
      .then((read) => live && setState({ key, read }))
      .catch((e) => live && setState({ key, error: e.message }));
    return () => { live = false; };
  }, [key, ctx.applied, ctx.locked?.join("|")]);
  return state.key === key ? state : {};
}

// A dataset being edited. ``target``: { database, code } (any process of a dataset of the project) or { id } (a new
// process, staged); null: nothing to edit. Returns { loading, error, gone } until it is there, else { read, base (what
// the project holds), form (what is edited), locked, deleted, changed, problem (why it is not staged), entry,
// change(patch), discard() }.
function useWorking(ctx, target) {
  const all = useDrafts();
  const create = !!target?.id;
  const { read, error } = useDataset(ctx, create ? null : target?.database, create ? null : target?.code);
  if (!target || !ctx.origin) return null;
  let entry, staged, draft;
  if (create) {
    const found = { kind: "create", id: target.id };
    entry = { ...found, key: keyOf(ctx, found), base: null };
    staged = ctx.staged.find((c) => c.id === target.id);
    draft = all.get(entry.key);
    const form = completed(draft?.form ?? staged?.form, null);
    if (!form) return { gone: true };
    entry.form = form;
    entry.database = targetOf(form);
  } else {
    if (!read) return { loading: !error, error };
    const found = { kind: "edit", database: read.database, code: read.code };
    entry = { ...found, key: keyOf(ctx, found), base: formOf(read) };
    staged = ctx.staged.find((c) => c.kind !== "create" && c.database === read.database && c.code === read.code);
    draft = all.get(entry.key);
    entry.form = completed(draft?.form || (staged?.kind === "edit" && staged.form) || entry.base, entry.base);
  }
  const deleted = staged?.kind === "delete";
  const locked = ctx.locked.includes(entry.database) || !!read?.locked;
  return { read, base: entry.base, form: entry.form, entry, locked, deleted, staged, changed: !!(staged || draft),
    problem: draft ? draft.error || problemsOf(draft.form, draft.base)[0] || null : null,
    change: (patch) => { if (!locked && !deleted) editDraft(ctx, entry, patch); }, discard: () => discard(ctx, entry) };
}

// Change one thing in a dataset (any process of it) from outside its panels (an exchange window).
// Rejects when the database is locked, or when the change cannot be staged.
async function quickEdit(ctx, database, code, patch) {
  const read = await serverRequest(datasetUrl(ctx.origin, database, code));
  if (read.locked) throw new Error(`${read.database} is locked: unlock it in Projects to change what it contains`);
  const found = { kind: "edit", database: read.database, code: read.code };
  const staged = stagedOf(ctx, found);
  if (staged?.kind === "delete") throw new Error(`The deletion of ${read.process.name} is staged: undo it first`);
  const base = formOf(read), key = keyOf(ctx, found);
  editDraft(ctx, { ...found, key, base, form: completed(staged?.form || base, base) }, (form) => patch(form, read));
  const problem = await flushDraft(key);
  if (problem) throw new Error(problem);
}

// What uses a dataset, apart from the datasets staged for deletion
function usersOf(ctx, read) {
  const deleted = new Set(ctx.staged.filter((c) => c.kind === "delete").map((c) => `${c.database}/${c.code}`));
  return (read?.used_by || []).filter((u) => !deleted.has(`${u.database}/${u.code}`));
}
async function stageDeletion(ctx, database, code) {
  const read = await serverRequest(datasetUrl(ctx.origin, database, code));
  if (read.locked) throw new Error(`${read.database} is locked: unlock it in Projects to change what it contains`);
  const users = usersOf(ctx, read);
  if (users.length) {
    throw new Error(`${read.process.name} cannot be deleted, other processes use it: ${users.slice(0, 5).map((u) => u.name).join(", ")}${users.length > 5 ? "…" : ""}`);
  }
  dropDraft(keyOf(ctx, { kind: "edit", database: read.database, code: read.code }));
  await staging;
  await ctx.stage({ kind: "delete", title: `Delete ${read.process.name}`, database: read.database, code: read.code, base: formOf(read) });
}

// The ⋯ menu items of a process window that act on its dataset: a copy as a new process and, while the window is
// being edited (``editing``), its deletion. ``target``: { database, code }
function datasetMenu(ctx, target, { editing, deleted, locked } = {}) {
  if (!ctx.origin || !editing) return [];
  const attempt = (promise) => promise.catch((e) => window.alert(e.message));
  return deleted
    ? [{ label: "Undo delete", run: () => discard(ctx, { kind: "edit", ...target }) }]
    : [{ label: "Delete", disabled: locked, title: locked ? "Its database is locked" : "Stage the deletion of this process and its products",
      run: () => attempt(stageDeletion(ctx, target.database, target.code)) }];
}

// The exchange of a dataset's form that a row of a window stands for: the one linked to the same node
// (``input``: [database, code]). ``shown`` is the amount the window shows (the built database's), which for a process
// allocated from a multi-output one is its share of the dataset's: the ratio of the two (``read``: the dataset the
// project holds) is kept when the amount is changed.
function patchExchange(input, shown, text) {
  return (draft, read) => {
    const value = Number(text);
    if (text.trim() === "" || !Number.isFinite(value)) throw new Error("Give a number");
    const linked = (x) => x.node.database === input[0] && x.node.code === input[1];
    const closest = (list) => list.reduce((best, x) => (Math.abs(Math.abs(Number(x.amount)) - Math.abs(shown)) < Math.abs(Math.abs(Number(best.amount)) - Math.abs(shown)) ? x : best));
    const held = read.exchanges.filter(linked);
    const was = held.length ? closest(held) : null;
    const exchange = draft.exchanges.find((x) => was && x.id === was.id) || draft.exchanges.find(linked);
    if (!exchange) throw new Error("This exchange is not in the dataset any more: reopen it");
    const ratio = was && Number(was.amount) ? Math.abs(shown) / Math.abs(Number(was.amount)) || 1 : 1;
    exchange.amount = String((Number(exchange.amount) < 0 ? -1 : 1) * Math.abs(value) / ratio);
  };
}
// ---------------------------------------------------------------- the fields of a window being edited
// The keys typed in a field are the field's: not the window's (arrows, Esc), nor the tree's or the list's
const fieldKeys = (e) => {
  if (!e.target.closest("input, textarea, select")) return;
  e.stopPropagation();
  if (e.key === "Escape") e.target.blur();
};
const keep = (e) => e.stopPropagation();  // a click in a field is no gesture of its row

// A value typed in place, where View mode shows it: ``onValue(text)`` at each keystroke; ``inputRef``: the element's
function Field({ value, onValue, label, className = "", multiline = false, inputRef, ...props }) {
  const all = { ...props, ref: inputRef, class: `field ${className}`, value: value ?? "", "aria-label": label, onInput: (e) => onValue(e.target.value),
    onClick: keep, onDblClick: keep, onMouseDown: keep, onContextMenu: keep, onKeyDown: fieldKeys };
  return multiline
    ? html`<textarea rows=${String(value ?? "").split("\n").length} ...${all}></textarea>`
    : html`<input ...${all} />`;
}

// An amount of an exchange window being edited: staged on Enter or on leaving it (``onCommit(text)``: a promise)
function Editable({ value, onCommit, label }) {
  const [text, setText] = useState(String(value));
  const staged = useRef(String(value));
  useEffect(() => { setText(String(value)); staged.current = String(value); }, [value]);
  const commit = () => {
    if (text === staged.current) return;
    onCommit(text).then(() => { staged.current = text; }).catch((e) => { window.alert(e.message); setText(staged.current); });
  };
  return html`<input class="field short" value=${text} aria-label=${label} onInput=${(e) => setText(e.target.value)} onBlur=${commit}
    onClick=${keep} onKeyDown=${(e) => { if (e.key === "Enter") commit(); fieldKeys(e); }} />`;
}

// The projects of the Brightway folder (their databases: to know which can hold co-products, which can be written)
function useProject(ctx) {
  const [projects, setProjects] = useState(null);
  useEffect(() => {
    if (!ctx.origin) return;
    serverRequest(`/api/brightway?folder=${encodeURIComponent(ctx.origin.folder)}`).then(setProjects).catch(() => setProjects(null));
  }, [ctx.origin?.folder, ctx.origin?.project, ctx.applied]);
  return (projects?.projects || []).find((p) => p.name === ctx.origin?.project) || null;
}

// The line at the foot of a panel being edited, only when there is something to say: locked, its deletion staged, or
// why what is typed is not staged
function EditState({ working }) {
  const ctx = useContext(EditorContext);
  const { locked, deleted, problem, entry } = working;
  if (locked) return html`<p class="edit-state">🔒 ${entry.database} is locked: unlock it in Projects to change it.</p>`;
  if (deleted) return html`<p class="edit-state warn">Its deletion is staged.
    <button class="link" onClick=${() => discard(ctx, entry)}>Undo delete</button></p>`;
  if (problem) return html`<p class="edit-state warn">Not staged yet: ${problem}.
    <button class="link" onClick=${() => discard(ctx, entry)}>Discard changes</button></p>`;
  return null;
}

// Under the exchanges of a dataset being edited: one more of a section (a process or a flow searched in the project),
// or a co-product. ``onAdd()``: a row is added. Each section has a picker of its own (``key``): its filters are those
// of processes or of flows.
function AddExchange({ working, onAdd }) {
  const ctx = useContext(EditorContext);
  const project = useProject(ctx);
  const [section, setSection] = useState("technosphere");
  const { form, entry, change } = working;
  const backend = project?.databases.find((d) => d.name === entry.database)?.backend;
  const coproducts = form.products.length > 1 || form.database === "__new__" || backend === "multifunctional";
  const options = [...DATASET_SECTIONS.map(([value, label]) => ({ value, label })), ...(coproducts ? [{ value: "product", label: "Co-product" }] : [])];
  const chosen = DATASET_SECTIONS.find(([key]) => key === section);
  return html`
    <div class="add-exchange" onKeyDown=${fieldKeys}>
      <${MenuSelect} label="What to add" value=${section} options=${options} onChange=${setSection} />
      ${chosen
        ? html`<${NodePicker} key=${section} folder=${ctx.origin.folder} project=${ctx.origin.project} kind=${chosen[2]} placeholder=${chosen[3]}
            onPick=${(node) => { onAdd(); change((f) => f.exchanges.push({ section, node, amount: "", comment: "", ...exchangeExtras({}) })); }} />`
        : html`<button onClick=${() => change((f) => f.products.push({ name: "", amount: "1", unit: f.products[0].unit, allocation: "0", comment: "", fields: {} }))}>+ Co-product</button>`}
    </div>`;
}

// ---------------------------------------------------------------- a new process
// A new process, empty or made from an existing one as its template (any process of the project): named and given its
// database here, then staged and opened in its window, in edit mode, where it is filled in. ``from``: { database,
// code } the template to start with, if any; ``pickTemplate``: it opens on the search of one.
function NewProcessDialog({ from, pickTemplate, onClose }) {
  const ctx = useContext(EditorContext);
  const project = useProject(ctx);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("GLO");
  const [database, setDatabase] = useState("");
  const [newDatabase, setNewDatabase] = useState("");
  const [template, setTemplate] = useState(null);  // the process it starts as a copy of
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  function takeTemplate(node) {
    setError(null);
    serverRequest(datasetUrl(ctx.origin, node.database, node.code)).then((read) => {
      const form = formOf(read, true);
      setTemplate({ form, name: read.process.name, database: read.database, warnings: read.warnings });
      setName((typed) => typed.trim() || form.process.name);
      setLocation(form.process.location);
    }).catch((e) => setError(e.message));
  }
  function dropTemplate() {
    if (name === template.form.process.name) setName("");
    setTemplate(null);
  }
  useEffect(() => {
    if (from) takeTemplate(from);
    box.current?.querySelector(pickTemplate ? ".template input" : "input.process-name")?.focus();
  }, []);
  const several = (template?.form.products.length || 0) > 1;  // co-products need Brightway's multifunctional backend
  const writable = (project?.databases || []).filter((d) => (d.processes || d.backend === "multifunctional")
    && !ctx.locked.includes(d.name) && (!several || d.backend === "multifunctional"));
  const target = database === "__new__" ? newDatabase.trim() : database;
  const missing = !name.trim() ? "name it" : !target ? "choose its database" : ctx.locked.includes(target) ? `${target} is locked` : null;
  async function create() {
    if (missing || busy) return;
    setBusy(true);
    setError(null);
    const id = Math.random().toString(36).slice(2, 12);
    const copy = template?.form;
    const form = { project: ctx.origin.project, database, newDatabase,
      process: { ...(copy?.process || { comment: "", fields: {} }), name: name.trim(), location: location.trim() || "GLO" },
      products: copy?.products || [{ name: name.trim(), amount: "1", unit: "kilogram", allocation: "100", comment: "", fields: {} }],
      exchanges: copy?.exchanges || [] };
    const found = { kind: "create", id };
    const key = keyOf(ctx, found);
    editDraft(ctx, { ...found, key, base: null, form }, () => {});
    const problem = await flushDraft(key);
    if (problem) { dropDraft(key); setBusy(false); setError(problem); return; }
    onClose();
    ctx.openDataset({ id });
  }
  const footer = html`
    <div class="form-actions">
      <span class="muted small">${missing ? `To create it: ${missing}.` : "It is staged: nothing is written until you apply it."}</span>
      <span class="spacer"></span>
      <button onClick=${onClose}>Cancel</button>
      <button class="primary" disabled=${!!missing || busy} onClick=${create}>Create</button>
    </div>`;
  // Enter creates it and Esc closes the dialog, unless the template's search takes them
  const inPicker = (e) => !!e.target.closest?.(".node-picker, .suggest-open");
  return html`
    <${Modal} title="New process" className="new-process-dialog" onClose=${onClose} footer=${footer} escapes=${(e) => !inPicker(e)}>
      <div class="new-process" ref=${box} onKeyDown=${(e) => { if (e.key === "Enter" && e.target.matches("input") && !inPicker(e)) create(); }}>
        <label>Name <input class="process-name" value=${name} onInput=${(e) => setName(e.target.value)} placeholder="Name" /></label>
        <label>Location <${LocationField} value=${location} onValue=${setLocation} placeholder="GLO, FR, RER…" /></label>
        <label>Database
          <select value=${database} onChange=${(e) => setDatabase(e.target.value)} disabled=${!project}>
            <option value="">Choose…</option>
            ${writable.map((d) => html`<option value=${d.name}>${d.name}${d.backend === "multifunctional" ? "" : " (single-output only)"}</option>`)}
            <option value="__new__">New database…</option>
          </select></label>
        ${database === "__new__" && html`<label>Name of the new database <input value=${newDatabase} placeholder="Name"
          onInput=${(e) => setNewDatabase(e.target.value)} /></label>`}
        <div class="template">
          <span class="muted small">Template (optional): an existing process the new one starts as a copy of</span>
          ${template
            ? html`<p><b>${template.name}</b> <span class="muted">(${template.database}; it is not changed)</span>
                <button class="link" onClick=${dropTemplate}>remove</button></p>`
            : html`<${NodePicker} folder=${ctx.origin.folder} project=${ctx.origin.project} kind="process"
                placeholder="Search a process to start from, ecoinvent included…" onPick=${takeTemplate} />`}
          ${template?.warnings.length > 0 && html`<ul class="dataset-warnings">${template.warnings.map((w) => html`<li>${w}</li>`)}</ul>`}
        </div>
        ${error && html`<div class="error">${error}</div>`}
      </div>
    <//>`;
}

// ---------------------------------------------------------------- the Changes panel of the left sidebar
// The diff of a change, by section
const Diff = ({ diff }) => html`
  <div class="diff">
    ${diff.map((s) => html`
      <div class="diff-section">${s.section}</div>
      ${s.rows.map(([sign, text]) => html`<div class=${`diff-line ${sign === "+" ? "add" : "del"}`}><span class="diff-sign">${sign}</span><span>${text}</span></div>`)}`)}
  </div>`;

// A change of a flow or of an impact model of the library
function ObjectChange({ item }) {
  const ctx = useContext(EditorContext);
  const [open, setOpen] = useState(true);
  const { entry, staged, draft } = item;
  const form = draft?.form ?? staged?.form, base = draft?.base ?? staged?.base;
  const type = OBJECT_KINDS[entry.kind];
  const name = entry.kind === "flow" ? form.name : (form.meta.name || base.name).join(" | ");
  const problem = draft ? draft.error || type.problems(draft.form, draft.base)[0] : null;
  const where = draft?.open ?? staged?.open;
  return html`
    <li class="change edit">
      <div class="change-head">
        <button class="change-fold" aria-expanded=${open} aria-label=${open ? "Hide the changes" : "Show the changes"} onClick=${() => setOpen(!open)}><${Chevron} open=${open} /></button>
        <span class="staged-kind edit">${KIND[entry.kind]}</span>
        <button class="change-name" title="Open its window" onClick=${(e) => ctx.openObject?.(where, e)}>${name}</button>
        <button class="change-discard" aria-label=${`Discard the change of ${name}`} title="Discard this change" onClick=${() => discard(ctx, entry)}>×</button>
      </div>
      <div class="muted small change-database">${entry.kind !== "model" ? entry.database : base.project_method ? "impact method of the project" : "methods library"}</div>
      ${problem && html`<div class="edit-state warn">Not staged: ${problem}.</div>`}
      ${open && html`<${Diff} diff=${type.diff(base, form)} />`}
    </li>`;
}

// One change of the list: its kind and name (a click opens its window) and its diff, as git shows one
function Change({ item }) {
  const ctx = useContext(EditorContext);
  const [open, setOpen] = useState(true);
  const { entry, staged, draft } = item;
  const kind = staged?.kind || entry.kind;
  const typed = kind === "delete" ? null : draft?.form ?? staged?.form;
  const known = draft?.base ?? staged?.base;
  const flow = !!staged?.flow;  // the deletion of an elementary flow: no dataset to compare
  // a change staged by an earlier version of the app does not say what it started from: read again
  const { read } = useDataset(ctx, !known && !flow && kind !== "create" ? entry.database : null, entry.code);
  const base = kind === "create" ? null : known ?? (read && formOf(read));
  const form = completed(typed, base);
  const diff = kind !== "create" && !base ? null : kind === "edit" && !form ? null : diffForms(base, form);
  const name = form?.process.name || base?.process.name || staged?.title.replace(/^(New|Edit|Delete) /, "") || "";
  const problem = draft ? draft.error || problemsOf(draft.form, draft.base)[0] : null;
  const target = kind === "create" ? { id: entry.id } : { database: entry.database, code: entry.code };
  return html`
    <li class=${`change ${kind}`}>
      <div class="change-head">
        <button class="change-fold" aria-expanded=${open} aria-label=${open ? "Hide the changes" : "Show the changes"} onClick=${() => setOpen(!open)}><${Chevron} open=${open} /></button>
        <span class=${`staged-kind ${kind}`}>${KIND[kind]}</span>
        ${flow ? html`<span class="change-name">${name} <span class="muted small">(elementary flow)</span></span>`
          : html`<button class="change-name" title="Open its window" onClick=${(e) => ctx.openDataset(target, e)}>${name}</button>`}
        <button class="change-discard" aria-label=${`Discard the change of ${name}`} title="Discard this change" onClick=${() => discard(ctx, entry)}>×</button>
      </div>
      <div class="muted small change-database">${draft ? targetOf(draft.form) : staged?.database}</div>
      ${problem && html`<div class="edit-state warn">Not staged: ${problem}.</div>`}
      ${open && diff && html`<${Diff} diff=${diff} />`}
    </li>`;
}

// The changes of the project, staged and typed, one per dataset
function changesOf(ctx, all) {
  const list = new Map();
  for (const staged of ctx.staged) {
    const entry = { kind: staged.kind === "create" || OBJECT_KINDS[staged.kind] ? staged.kind : "edit", id: staged.id, database: staged.database, code: staged.code };
    const key = keyOf(ctx, entry);
    list.set(key, { key, entry, staged });
  }
  for (const [key, draft] of all) {
    if (!key.startsWith(scopeOf(ctx))) continue;
    const entry = { kind: draft.kind, id: draft.id, database: draft.database, code: draft.code };
    list.set(key, { key, entry, ...list.get(key), draft });
  }
  return [...list.values()];
}

// The *Changes* panel: a new process, empty or from a template, and what is staged, tracked as git shows changes, with
// *Apply*, which writes it all together into the project.
function ChangesPanel() {
  const ctx = useContext(EditorContext);
  const all = useDrafts();
  const [job, setJob] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!job || job.status !== "running") return;
    const timer = setTimeout(() => serverRequest(`/api/jobs/${job.id}`).then((j) => {
      setJob(j);
      if ((j.status === "done" || j.ready) && j.key) openProject(j.key);  // the results of what was written
      else if (j.status !== "running") ctx.onApplied();  // made, not rebuilt: what is out of date now shows
    }).catch((e) => setJob({ ...job, status: "failed", error: e.message })), 700);
    return () => clearTimeout(timer);
  }, [job]);
  const origin = ctx.origin;
  if (!origin) return html`<${EmptyState}>Open a Brightway project (<em>Browse projects…</em>) to edit its processes, flows and impact models: their changes show here.<//>`;
  const changes = changesOf(ctx, all);
  const blocked = changes.filter((c) => c.draft && (c.draft.error || problemsFor(c.draft).length));
  const running = job?.status === "running";
  async function apply(rebuild) {
    setError(null);
    setShowLog(false);
    for (const c of changes.filter((x) => x.draft)) await flushDraft(c.key);
    await staging;
    if (changesOf(ctx, drafts).some((c) => c.draft)) { setError("Finish or discard the changes that are not staged first."); return; }
    serverRequest("/api/brightway/apply", { folder: origin.folder, project: origin.project, rebuild })
      .then(setJob).catch((e) => setJob({ status: "failed", error: e.message, log: [] }));
  }
  async function discardAll() {
    if (!window.confirm(`Discard the ${changes.length} change${changes.length > 1 ? "s" : ""}?`)) return;
    setError(null);
    for (const c of changes) dropDraft(c.key);
    await staging;
    ctx.unstageAll().catch((e) => setError(e.message));
  }
  return html`
    <div class="changes-panel">
      <h3>Changes <span class="muted">· ${origin.project}</span>
        <${Popover} text="Edit a process, a flow or an impact model in its window (the pencil at its top right; ⋯ to delete a process), or make a process with the buttons below: each change is staged and listed here. Apply writes them together, into the project and the methods library. Impacts are those of the last build." label="About the changes" /></h3>
      <div class="new-process-buttons">
        <button onClick=${() => ctx.newProcess()} title="A new process, empty: named, then filled in in its window">+ New process</button>
        <button onClick=${() => ctx.newProcess(undefined, true)} title="A new process that starts as a copy of an existing one, searched in the project">New from template…</button>
      </div>
      ${error && html`<div class="error">${error}</div>`}
      ${ctx.outdated && html`
        <div class="edit-warning">
          <b>Rebuild required.</b> ${ctx.outdated}: the results shown may be wrong.
          <button class="primary" onClick=${ctx.rebuild}>Rebuild and reopen</button>
        </div>`}
      <div class="changes-head">
        <h4>Staged changes <span class="muted">${changes.length}</span></h4>
        ${changes.length > 0 && html`<button class="link" disabled=${running} onClick=${discardAll}>Discard all</button>`}
      </div>
      ${changes.length === 0 && html`<p class="muted small">No change. Edit a process, flow or impact model in its window: the pencil at its top right (e).</p>`}
      <ul class="change-list">${changes.map((c) => (OBJECT_KINDS[c.entry.kind] ? html`<${ObjectChange} key=${c.key} item=${c} />`
        : html`<${Change} key=${c.key} item=${c} />`))}</ul>
      ${ctx.affected.length > 0 && html`<p class="muted small">Databases to build again once these are applied: ${ctx.affected.join(", ")}.</p>`}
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
          <button disabled=${!changes.length || !!blocked.length || running} onClick=${() => apply(false)}
            title="Write the staged changes into the project (those of models of the methods library: into the library). It is then out of date: build it again when you want to see the new results">Apply</button>
          <button class="primary" disabled=${!changes.length || !!blocked.length || running} onClick=${() => apply(true)}
            title="Write the staged changes into the project in one go, then build it again (the databases they affect) and show it">
            Apply ${changes.length || ""} and rebuild</button>
        </div>
      </div>
    </div>`;
}
