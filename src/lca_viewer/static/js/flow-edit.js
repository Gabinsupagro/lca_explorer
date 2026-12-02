// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Edit mode of a flow window: its *Information* takes fields (written into its biosphere database), the factors of models of the methods library on it too; both staged.
import { useContext, useEffect, useState } from "preact/hooks";
import { html } from "./html.js";
import { serverRequest } from "./api.js";
import { fmt } from "./format.js";
import { EditorContext } from "./state.js";
import { bwQuery, editButton, Field, useEditKey, useObjectWorking } from "./edit.js";
import { flowBase } from "./object-forms.js";
import { AddField, FieldRows } from "./fields.js";
import { FactorField, isLibraryName } from "./model-edit.js";

export {
  FlowForm, useFlowEdit
};

// The factor of the flow in a model of the library (``held``: that model, its factors on this flow only)
function LibraryFactor({ held, name }) {
  const ctx = useContext(EditorContext);
  const working = useObjectWorking(ctx, { kind: "model", database: "library", code: held.id,
    base: { name: held.name, unit: held.unit, description: held.description }, open: { model: name } });
  return working && html`<${FactorField} factor=${held.factors[0]} working=${working} />`;
}

// ``info``: the flow (``/api/flow``); ``windowKey``: the window, for its pencil; ``methods``: those of the model.
// Returns { button, editing, locked, working (the flow's staged change, while editing), factor(row) (the cell of a row
// of *Factors*; null: read as built), error }
function useFlowEdit(info, windowKey, methods) {
  const ctx = useContext(EditorContext);
  const origin = ctx.origin;
  const [read, setRead] = useState(null);  // { of, record } | { of, error }: the flow as its database holds it
  const node = info?.id;
  const of = JSON.stringify([node, origin?.folder, origin?.project, ctx.applied]);
  useEffect(() => {
    if (!origin || !node) return;
    let live = true;
    serverRequest(`/api/brightway/flow?${bwQuery(origin)}&id=${node}`)
      .then((record) => live && setRead({ of, record })).catch((e) => live && setRead({ of, error: e.message }));
    return () => { live = false; };
  }, [of]);
  const record = read?.of === of ? read.record : null;
  const locked = !!record && (ctx.locked.includes(record.database) || record.locked);
  const blocked = !origin ? "Open a Brightway project to edit it" : info && !node ? "Build the project again to edit its flows"
    : read?.of === of && read.error ? read.error : locked ? `Its database (${record.database}) is locked: unlock it in Projects` : null;
  const button = info ? editButton(ctx, windowKey, blocked) : null;
  const editing = !!button?.on && !!record;
  useEditKey(windowKey, button);
  const working = useObjectWorking(ctx, editing ? { kind: "flow", database: record.database, code: record.code,
    base: flowBase(record), open: { flow: info.index } } : null);
  const staged = !!record && ctx.staged.some((c) => c.kind === "flow" && c.database === record.database && c.code === record.code);

  // its factors in the models of the library
  const names = editing ? (info.factors || []).map((f) => methods[f.method].name).filter(isLibraryName) : [];
  const [library, setLibrary] = useState(null);  // { of, models }
  const asked = JSON.stringify([of, names]);
  useEffect(() => {
    if (!names.length) return;
    let live = true;
    serverRequest("/api/brightway/flow-factors", { folder: origin.folder, project: origin.project, node, names })
      .then((r) => live && setLibrary({ of: asked, models: r.models })).catch(() => live && setLibrary({ of: asked, models: [] }));
    return () => { live = false; };
  }, [asked]);
  const factor = !editing ? null : (row) => {
    const name = methods[row.method].name;
    const readOnly = (why) => html`<span class="muted" title=${why}>${fmt(row.cf)}</span>`;
    if (!isLibraryName(name)) return readOnly("A method of the project is not edited in place: its impact model window › ⋯ › Edit a copy…");
    const found = library?.of === asked ? library.models.find((m) => m.model_name.join("|") === name.join("|")) : null;
    if (!found) return readOnly("Reading the model of the library…");
    if (found.factors.length !== 1) return readOnly(found.factors.length ? "The sum of several factors of the model: edit them in Settings › Methods library"
      : "Not a factor of the library's model any more: build the project again");
    return html`<${LibraryFactor} key=${found.id} held=${found} name=${name} />`;
  };
  return { button, editing, locked, staged, working, factor, record };
}

// The *Information* of a flow being edited (``working``: its staged change; ``info``: the flow as built)
function FlowForm({ working, info }) {
  const { form, base } = working;
  const row = (key, label, props = {}) => html`<tr class=${form[key] !== base[key] ? "changed" : ""}><th>${label}</th>
    <td><${Field} value=${form[key]} label=${label} onValue=${(v) => working.change((f) => { f[key] = v; })} ...${props} /></td></tr>`;
  const entries = Object.entries(form.fields || {});
  const setField = (name, value) => working.change((f) => { f.fields[name] = value; });
  return html`
    <section>
      ${working.problem && html`<div class="edit-state warn">Not staged: ${working.problem}.</div>`}
      <table class="kv">
        ${row("name", "Name")}
        ${row("cas", "CAS number", { className: "mono" })}
        ${row("formula", "Formula", { className: "mono" })}
        ${row("synonyms", "Synonyms", { placeholder: "separated by ;" })}
        ${row("compartment", "Compartment")}
        ${row("subcompartment", "Subcompartment")}
        ${row("location", "Location", { placeholder: "none" })}
        <tr><th>Unit</th><td title="Not edited: the amounts of the datasets are in this unit">${info.unit}</td></tr>
        <tr><th>Type</th><td title="Not edited here">${info.resource ? "Resource (from nature)" : "Emission (to nature)"}</td></tr>
        ${row("comment", "Comment", { multiline: true })}
        <${FieldRows} entries=${entries} was=${base.fields} editing=${true} set=${setField} />
      </table>
      <${AddField} label="+ Add a field" names=${[]} taken=${[...entries.map(([k]) => k.toLowerCase()), "name", "unit", "categories", "location", "comment", "synonyms", "type"]}
        onAdd=${(name) => setField(name, "")} />
      <p class="muted small">Written into the biosphere database ${working.database}, used by every process that exchanges this flow. Build the project again to see it.</p>
    </section>`;
}
