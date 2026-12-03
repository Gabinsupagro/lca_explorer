// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Edit mode of an impact model window: its fields and factors, staged, of a model of the methods library or an impact method of the project (which can also be copied into the library).
import { useContext, useEffect, useState } from "preact/hooks";
import { html } from "./html.js";
import { PROJECT, serverRequest } from "./api.js";
import { fmt, unit } from "./format.js";
import { EditorContext } from "./state.js";
import { bwQuery, editButton, Field, useEditKey, useObjectWorking } from "./edit.js";
import { modelFactorKey } from "./object-forms.js";
import { NodePicker } from "./search.js";

export {
  FactorField, isLibraryName, useModelEdit
};

const isLibraryName = (name) => !!name && (name[0] === "library" || String(name[0]).startsWith("library/"));

// The factor of one flow of the model, in its field: ``factor`` as the model holds it
function FactorField({ factor, working }) {
  const key = modelFactorKey(factor);
  const typed = working.form.factors[key];
  const removed = !!typed && typed.cf === null;
  const changed = !!typed && (removed || Number(String(typed.cf).replace(",", ".")) !== typed.was);
  const set = (cf) => working.change((form) => {
    const { database, code, name, categories, unit: of } = factor;
    const was = form.factors[key] ? form.factors[key].was : factor.cf;
    form.factors[key] = { database, code, name, categories, unit: of, cf, was };
  });
  return html`<span class=${`factor-edit ${changed ? "changed" : ""}`}>
    <${Field} className="short" value=${removed ? "" : typed ? typed.cf : factor.cf} disabled=${removed} placeholder=${removed ? "removed" : ""}
      label=${`Factor of ${factor.name}`} onValue=${set} />
    ${changed ? html`<button type="button" class="factor-act" title=${`Back to ${typed.was}`} aria-label="Undo the change of this factor"
        onClick=${(e) => { e.stopPropagation(); working.change((form) => { delete form.factors[key]; }); }}>↺</button>`
      : html`<button type="button" class="factor-act" title="Remove this factor from the model" aria-label="Remove this factor"
        onClick=${(e) => { e.stopPropagation(); set(null); }}>×</button>`}</span>`;
}

// ``method``: the impact model of the window (of ``info.methods``); ``windowKey``: the window, for its pencil.
// Returns { button (its pencil), editing, cell(item) (the factor of a row of the table; null: read as built), panel
// (above the table while editing), menu (of ⋯), status (a copy being made) }
function useModelEdit(method, windowKey) {
  const ctx = useContext(EditorContext);
  const name = method?.name;
  const library = isLibraryName(name);
  const origin = ctx.origin;
  const blocked = !origin ? "Open a Brightway project to edit it" : null;
  const button = editButton(ctx, windowKey, blocked);
  const editing = !!button?.on;
  useEditKey(windowKey, button);
  const [read, setRead] = useState(null);  // { of, held } | { of, error }: the model as it is kept
  const [adding, setAdding] = useState("emission");
  const [copy, setCopy] = useState(null);  // { message } | { error }
  const of = JSON.stringify([name, origin?.folder, origin?.project, ctx.applied]);
  useEffect(() => {
    if (!editing) return;
    let live = true;
    serverRequest(`/api/brightway/model-edit?${bwQuery(origin)}&name=${encodeURIComponent(JSON.stringify(name))}`)
      .then((held) => live && setRead({ of, held })).catch((e) => live && setRead({ of, error: e.message }));
    return () => { live = false; };
  }, [editing, of]);
  const held = editing && read?.of === of ? read.held : null;
  const working = useObjectWorking(ctx, held ? { kind: "model", database: library ? "library" : "methods", code: held.id,
    base: { name: held.name, unit: held.unit, description: held.description, ...(library ? {} : { project_method: true }) },
    open: { model: name } } : null);
  useEffect(() => setCopy(null), [name?.join("|")]);

  const byNode = new Map();
  for (const factor of held?.factors || []) {
    for (const node of factor.nodes) byNode.set(node, [...(byNode.get(node) || []), factor]);
  }
  const cell = !working ? null : (item) => {
    const found = byNode.get(item.node) || [];
    if (found.length === 1) return html`<${FactorField} factor=${found[0]} working=${working} />`;
    return html`<span class="muted" title=${found.length ? "The sum of several factors of the model: not edited here"
      : "Not a factor of the model any more: build the project again"}>${fmt(item.a.max)}</span>`;
  };

  const add = (node) => working.change((form) => {
    const key = modelFactorKey(node);
    if (held.factors.some((f) => modelFactorKey(f) === key)) {
      if (form.factors[key]?.cf === null) delete form.factors[key];  // asked for again: not removed any more
      return;
    }
    const { database, code, name: flow, categories, unit: u } = node;
    form.factors[key] ||= { database, code, name: flow, categories, unit: u, cf: "", was: null };
  });

  async function editCopy() {
    if (!window.confirm(`Edit a copy of “${name.join(" | ")}”?\n\nThe impact method of the project is not changed. A copy goes into the methods library (shared by all projects) and is added to this build, where you edit it.`)) return;
    try {
      setCopy({ message: "Copying it into the methods library…" });
      const made = await serverRequest("/api/library/methods/copy",
        { folder: origin.folder, project: origin.project, methods: [name], on_conflict: "skip" });
      const skipped = made.skipped[0];
      if (!made.added[0] && !skipped?.taken) throw new Error(skipped?.reason || "It was not copied");
      // the library may hold it already, from an earlier copy: that one is edited
      const wanted = made.added[0] ? made.added[0].model_name
        : [skipped.source ? `library/${skipped.source}` : "library", ...skipped.name];
      let info = await ctx.refreshInfo();
      const has = () => info.methods.some((m) => m.name.join("|") === wanted.join("|"));
      if (!has()) {
        let job = await serverRequest("/api/methods/add", { key: PROJECT, methods: [wanted] });
        while (job.status === "running") {
          setCopy({ message: job.message });
          await new Promise((done) => setTimeout(done, 700));
          job = await serverRequest(`/api/jobs/${job.id}`);
        }
        if (job.status === "failed") throw new Error(job.error);
        info = await ctx.refreshInfo();
      }
      if (!has()) throw new Error("The copy is in the methods library but not in this build");
      setCopy(null);
      ctx.openObject({ model: wanted }, null, info);
    } catch (e) { setCopy({ error: e.message }); }
  }
  const menu = !library && origin ? [{ label: "Edit a copy…", run: editCopy, disabled: !!copy?.message,
    title: "Copy it into the methods library, add the copy to this build and edit it" }] : [];

  const status = copy && html`<div class=${copy.error ? "error" : "edit-state"}>${copy.error || copy.message}</div>`;
  const added = Object.entries(working?.form.factors || {}).filter(([, f]) => f.was === null);
  const meta = working?.form.meta;
  const row = (label, changed, field) => html`<tr class=${changed ? "changed" : ""}><th>${label}</th><td>${field}</td></tr>`;
  const panel = !editing ? null : read?.of === of && read.error ? html`<div class="edit-state warn">Not editable: ${read.error}</div>`
    : !working ? html`<div class="edit-state">Reading the model…</div>` : html`
    <div class="model-edit">
      <table class="kv">
        ${row("Name", meta.name !== undefined, !library ? working.base.name.join(" | ")
          : html`<${Field} value=${meta.name ? meta.name.join("|") : working.base.name.join(" | ")} label="Name of the model, its parts separated by |"
            onValue=${(text) => working.change((form) => { form.meta.name = text.split("|"); })} />`)}
        ${row("Unit", meta.unit !== undefined, html`<${Field} value=${meta.unit ?? working.base.unit} label="Unit of the model"
          onValue=${(text) => working.change((form) => { form.meta.unit = text; })} />`)}
        ${row("Description", meta.description !== undefined, html`<${Field} multiline value=${meta.description ?? working.base.description} label="Description of the model"
          onValue=${(text) => working.change((form) => { form.meta.description = text; })} />`)}
      </table>
      <div class="model-add">
        <span class="view-group-label">Add a factor</span>
        <span class="segmented">${[["emission", "Emission"], ["resource", "Resource"]].map(([k, label]) => html`
          <button class=${adding === k ? "primary" : ""} aria-pressed=${adding === k} onClick=${() => setAdding(k)}>${label}</button>`)}</span>
        <${NodePicker} key=${adding} folder=${origin.folder} project=${origin.project} kind=${adding} placeholder="Search an elementary flow…" onPick=${add} />
      </div>
      ${added.length > 0 && html`<table class="kv model-added">
        ${added.map(([key, f]) => html`<tr class="added" key=${key}>
          <th>${f.name} <span class="muted">${(f.categories || []).join(", ")}</span></th>
          <td><span class="factor-edit changed">
            <${Field} className="short" value=${f.cf} label=${`Factor of ${f.name}`} placeholder="factor"
              onValue=${(text) => working.change((form) => { form.factors[key].cf = text; })} />
            <span class="muted">${working.base.unit} / ${unit(f.unit)}</span>
            <button type="button" class="factor-act" title="Not added" aria-label=${`Do not add ${f.name}`}
              onClick=${() => working.change((form) => { delete form.factors[key]; })}>×</button></span></td></tr>`)}
      </table>`}
      ${working.problem && html`<div class="edit-state warn">Not staged: ${working.problem}.</div>`}
      <p class="muted small">${library ? html`A model of the methods library, used by every build that has it. The factors of the table are on this project's flows; those on other flows are edited in <i>Settings › Methods library</i>.`
        : "An impact method of the project: Update Brightway changes it in the project. To keep it as it is, discard and use ⋯ › Edit a copy…"}</p>
    </div>`;
  return { button, editing, changed: !!working?.changed, cell: cell, panel, menu, status };
}
