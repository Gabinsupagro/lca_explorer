// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The manage dialogs of the panels of the left sidebar, on the project open: *Manage methods* (`ManageMethodsDialog`:
// impact models added, renamed, edited, removed), *Manage processes* and *Manage flows* (`ManageNodesDialog`:
// processes and elementary flows deleted, through the staged changes).
import { useContext, useEffect, useMemo, useState } from "preact/hooks";
import { html } from "./html.js";
import { PROJECT, serverRequest } from "./api.js";
import { count, plural, unit } from "./format.js";
import { flowTitleNames, processNames } from "./names.js";
import { emptyQuery, fieldLabel, toPredicate } from "./query.js";
import { EditorContext, SETTINGS } from "./state.js";
import { savePreference } from "./prefs.js";
import { EmptyState, Modal, Popover } from "./overlays.js";
import { MenuButton, MenuSelect } from "./menus.js";
import { ListView, toggled } from "./list.js";
import { FoundName, NodePicker, PanelSearch, useFilterShown } from "./search.js";
import { ImpactModelList, LibraryCoverage, methodKey, NameDisplay } from "./picks.js";
import { PathInput } from "./projects.js";
import { MappingMenu, useMappingFiles } from "./mapping-files.js";
import { FolderTree } from "./folder-tree.js";
import { cleanParts, FactorInput, NameParts, PathsInput, UnmatchedRows } from "./methods-library.js";
import { stageDeletion } from "./edit.js";

export {
  ManageMethodsDialog, ManageNodesDialog
};

const METHODS_API = "/api/brightway/impact-methods";
const named = (name) => name.join(" | ");
const key = (m) => m.name.join("\u001f");
const under = (path) => (m) => m.name.length > path.length && path.every((part, i) => m.name[i] === part);
const query = (origin, more = {}) => new URLSearchParams({ folder: origin.folder, project: origin.project, ...more });

// The databases of the project open: [{ name, processes, flows, … }] (null while read)
function useDatabases(origin, open) {
  const [databases, setDatabases] = useState(null);
  const [projects, setProjects] = useState(null);
  useEffect(() => {
    if (!open || !origin) return;
    serverRequest(`/api/brightway?folder=${encodeURIComponent(origin.folder)}`).then((r) => {
      setProjects(r);
      setDatabases(r.projects.find((p) => p.name === origin.project)?.databases || []);
    }).catch(() => setDatabases([]));
  }, [open, origin?.folder, origin?.project]);
  return [databases, projects];
}

// ---------------------------------------------------------------- manage methods

// Models added to the project: from the methods library, CSV files, another project of the folder, or empty (``kind``).
// ``onDone``: the project has them (the list is read again)
function AddModels({ kind, origin, onDone, onCancel }) {
  const [listing, setListing] = useState(null);  // of the library, or of the other project
  const [biosphere, setBiosphere] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  const [source, setSource] = useState("");  // the other project
  const [files, setFiles] = useState([]);
  const [parts, setParts] = useState(["", "", ""]);
  const [unitText, setUnit] = useState("");
  const [description, setDescription] = useState("");
  const [mappings, setMappings] = useState([]);
  const [mappingFiles] = useMappingFiles(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [report, setReport] = useState(null);
  const [, projects] = useDatabases(origin, kind === "project");
  const others = (projects?.projects || []).filter((p) => p.name !== origin.project);
  useEffect(() => {
    const read = kind === "library" ? origin.project : kind === "project" ? source : "";
    setListing(null); setChosen(new Set());
    if (!read) return;
    serverRequest(`/api/brightway/methods?${new URLSearchParams({ folder: origin.folder, project: read, ...(mappings.length ? { mappings: mappings.join(",") } : {}) })}`)
      .then((r) => { setBiosphere(r.biosphere); setListing(kind === "library" ? r.library || [] : r.methods); })
      .catch((e) => setError(e.message));
  }, [kind, source, mappings.join(",")]);
  const picked = (listing || []).filter((m) => chosen.has(methodKey(m.name)));
  const body = () => ({
    folder: origin.folder, project: origin.project, mappings,
    ...(kind === "library" ? { library: picked.map((m) => m.library) }
      : kind === "project" ? { source: { project: source, methods: picked.map((m) => m.name) } }
      : kind === "csv" ? { csv: { paths: files.map((f) => f.path), names: files.map((f) => f.name), unit: unitText } }
      : { new: { name: cleanParts(parts), unit: unitText, description } }),
  });
  const missing = kind === "library" || kind === "project" ? !picked.length && "Tick the models to add"
    : kind === "csv" ? !files.length && "Give the CSV files" : !cleanParts(parts).length && "Give the model a name";
  const submit = (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    serverRequest(`${METHODS_API}/add`, body()).then((r) => { setReport(r); if (r.added.length) onDone(); })
      .catch((err) => setError(err.message)).finally(() => setBusy(false));
  };
  const title = { library: "Add from the methods library", csv: "Add from CSV files", project: "Add from another project", new: "New empty model" }[kind];
  if (report) return html`
    <div class="project-form add-report">
      <h4>${report.added.length ? `${plural(report.added.length, "model")} added to ${origin.project}` : "No model added"}</h4>
      ${report.skipped.length > 0 && html`<ul class="small">${report.skipped.map((s) => html`<li>${named(s.name)}: <span class="muted">${s.reason}</span></li>`)}</ul>`}
      ${report.unmatched.length > 0 && html`<p class="small">${count(report.unmatched.length)} rows left out:</p><${UnmatchedRows} rows=${report.unmatched} />`}
      <div class="form-actions"><button type="button" onClick=${onCancel}>Close</button></div>
    </div>`;
  return html`
    <form class="project-form" onSubmit=${submit}>
      <h4>${title}</h4>
      ${kind === "project" && html`<div class="menu-field"><span>From the project</span>
        <${MenuSelect} label="From the project" value=${source} placeholder="Choose a project" onChange=${setSource}
          options=${others.map((p) => ({ value: p.name, label: p.name }))} /></div>`}
      ${(kind === "library" || (kind === "project" && source)) && (!listing ? !error && html`<${EmptyState} busy>Reading the impact models…<//>`
        : !listing.length ? html`<p class="muted small">${kind === "library" ? "The methods library is empty (Settings › Methods library)." : `${source} has no impact method.`}</p>`
        : html`<div class="manage-pick"><${ImpactModelList} methods=${listing} chosen=${chosen} setChosen=${setChosen} /></div>
          ${kind === "library" && html`<${LibraryCoverage} methods=${listing} chosen=${chosen} biosphere=${biosphere} />`}`)}
      ${kind === "csv" && html`<label>CSV files <${PathsInput} files=${files} setFiles=${setFiles} accept=".csv,.CSV,.txt" /></label>
        <p class="muted small">One factor per row: flow name, compartment, subcompartment, unit, factor; a method column puts several models in one file.</p>`}
      ${kind === "new" && html`<${NameParts} parts=${parts} setParts=${setParts} />`}
      ${(kind === "csv" || kind === "new") && html`<label>Unit <input value=${unitText} onInput=${(e) => setUnit(e.target.value)} placeholder="e.g. kg CO2-eq" /></label>`}
      ${kind === "new" && html`<label>Description <textarea rows="2" value=${description} onInput=${(e) => setDescription(e.target.value)} /></label>`}
      ${kind !== "new" && mappingFiles?.length > 0 && html`<div class="row"><${MappingMenu} files=${mappingFiles} chosen=${mappings} setChosen=${setMappings}
        onManage=${() => { savePreference("libraryPanel", "mappings"); SETTINGS.open?.("library"); }} /></div>`}
      ${error && html`<div class="error">${error}</div>`}
      <div class="form-actions">
        <button type="submit" class="primary" disabled=${!!missing || busy}>${busy ? "Writing…" : "Add to the project"}</button>
        <button type="button" onClick=${onCancel}>Cancel</button>
        ${missing && html`<span class="muted small">${missing}</span>`}
      </div>
    </form>`;
}

// A model of the project, edited: its name, unit and description (saved together), its factors (each change written at
// once into the project), factors added from the flows of the project or from a CSV file
function ModelEditor({ name, origin, onClose, onChanged, onRenamed }) {
  const [model, setModel] = useState(null);
  const [parts, setParts] = useState(name);
  const [unitText, setUnit] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState("emission");
  const [value, setValue] = useState("1");
  const [csv, setCsv] = useState(null);  // the path of a CSV file to import into the model (null: closed)
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const read = () => serverRequest(`${METHODS_API}/model?${query(origin, { name: JSON.stringify(name) })}`).then((m) => {
    setModel(m); setUnit(m.unit); setDescription(m.description || "");
  }).catch((e) => setError(e.message));
  useEffect(() => { read(); }, [name.join("\u001f")]);
  const write = (op) => {
    setBusy(true); setError(null);
    return serverRequest(`${METHODS_API}/change`, { folder: origin.folder, project: origin.project, ops: [op] })
      .then(() => { onChanged(); return true; }).catch((e) => { setError(e.message); return false; }).finally(() => setBusy(false));
  };
  const factors = (change) => write({ op: "update", name, ...change }).then((done) => done && read());
  const renamed = model && cleanParts(parts).join("\u001f") !== name.join("\u001f");
  const edited = model && (renamed || unitText !== model.unit || description !== (model.description || ""));
  const save = async (e) => {
    e.preventDefault();
    if (unitText !== model.unit || description !== (model.description || "")) {
      if (!await write({ op: "update", name, unit: unitText, description })) return;
    }
    if (renamed) { if (await write({ op: "rename", name, new: cleanParts(parts) })) onRenamed(cleanParts(parts)); }
    else read();
  };
  const importCsv = () => {
    setBusy(true); setError(null);
    serverRequest(`${METHODS_API}/import`, { folder: origin.folder, project: origin.project, name, path: csv })
      .then((r) => { setReport(r); setCsv(null); onChanged(); read(); }).catch((e) => setError(e.message)).finally(() => setBusy(false));
  };
  if (!model) return error ? html`<div class="error">${error}</div>` : html`<${EmptyState} busy>Reading the model…<//>`;
  const added = (n) => factors({ set: [[n.database, n.code, Number(value.replace(",", ".")) || 0]] });
  return html`
    <div class="project-form method-editor">
      <h4>${named(name)}${busy && html` <span class="spinner" aria-hidden="true"></span>`}
        <button class="link close" onClick=${onClose} aria-label="Close the editor">×</button></h4>
      <form class="source-form" onSubmit=${save}>
        <${NameParts} parts=${parts} setParts=${setParts} />
        <label>Unit <input value=${unitText} onInput=${(e) => setUnit(e.target.value)} placeholder="e.g. kg CO2-eq" /></label>
        <label>Description <textarea rows="2" value=${description} onInput=${(e) => setDescription(e.target.value)} /></label>
        ${edited && html`<div class="form-actions"><button type="submit" class="primary" disabled=${busy || !cleanParts(parts).length}>Save</button>
          <button type="button" onClick=${() => { setParts(name); setUnit(model.unit); setDescription(model.description || ""); }}>Undo</button></div>`}
      </form>
      ${error && html`<div class="error">${error}</div>`}
      <fieldset disabled=${busy}>
        <legend>Factors <${Popover} label="About the factors" text="One factor per elementary flow of the project. A change is written at once into the project; its results show after a rebuild." /></legend>
        <div class="row library-add">
          <select value=${kind} onChange=${(e) => setKind(e.target.value)} aria-label="Kind of flow">
            <option value="emission">Emission</option><option value="resource">Resource</option></select>
          <input class="factor-input" value=${value} onInput=${(e) => setValue(e.target.value)} aria-label="Factor of the flow to add" title="The factor of the flow picked" />
          <${NodePicker} key=${kind} folder=${origin.folder} project=${origin.project} kind=${kind}
            placeholder=${`Add a factor: search the ${kind === "resource" ? "resources" : "emissions"}`} onPick=${added} />
        </div>
        ${model.left_out > 0 && html`<p class="muted small">${count(model.left_out)} factors on flows the project does not have are not shown.</p>`}
        ${!model.factors.length ? html`<p class="muted small">No factor yet: search a flow above to add one, or import a CSV file.</p>` : html`
          <${ListView} columnsKey="projectFactorColumns" className="factor-list" noun="factor" rows=${model.factors} rowKey=${(f) => `${f.database}/${f.code}`} limit=${200}
            filter=${model.factors.length > 10} filterLabel="Filter the factors" match=${(f) => `${f.name} ${f.categories.join(" ")} ${f.database} ${f.unit}`}
            columns=${[
              { key: "name", label: "Flow", value: (f) => f.name || f.code },
              { key: "compartment", label: "Compartment", value: (f) => f.categories.join(", ") },
              { key: "unit", label: "Unit", kind: "unit", width: 60, value: (f) => unit(f.unit) },
              { key: "database", label: "Database", kind: "text", width: 120, value: (f) => f.database },
              { key: "cf", label: "Factor", kind: "num", width: 96, value: (f) => f.cf,
                cell: (f) => html`<${FactorInput} value=${f.cf} label=${`Factor of ${f.name}`} onCommit=${(cf) => factors({ set: [[f.database, f.code, cf]] })} />` },
              { key: "remove", label: "", kind: "actions", sort: false, width: 30, value: () => "", cell: (f) => html`<button class="link" aria-label=${`Remove the factor of ${f.name}`}
                title="Remove this factor" onClick=${(e) => { e.stopPropagation(); factors({ remove: [[f.database, f.code]] }); }}>×</button>` },
            ]} />`}
      </fieldset>
      ${csv !== null && html`
        <div class="library-csv">
          <label>CSV file: its factors are set in this model
            <${PathInput} value=${csv} onChange=${setCsv} accept=".csv,.CSV,.txt" placeholder="Path of the CSV file" /></label>
          <div class="form-actions"><button class="primary" disabled=${!csv || busy} onClick=${importCsv}>Import</button>
            <button onClick=${() => setCsv(null)}>Cancel</button></div>
        </div>`}
      ${report && html`<div class="library-csv">
        <p>${plural(report.matched, "factor")} set${report.unmatched.length ? `; ${count(report.unmatched.length)} rows left out:` : "."}
          <button class="link" onClick=${() => setReport(null)}>Dismiss</button></p>
        ${report.unmatched.length > 0 && html`<${UnmatchedRows} rows=${report.unmatched} />`}</div>`}
      <div class="form-actions"><button onClick=${() => { setCsv(""); setReport(null); }}>Import CSV…</button></div>
    </div>`;
}

// A folder of models renamed: the parts of the names that make it, replaced in all of them
function RenameFolder({ models, depth, onRename, onCancel }) {
  const [path, setPath] = useState(() => models[0].name.slice(0, depth).join(" | "));
  const parts = cleanParts(path.split("|"));
  const submit = (e) => {
    e.preventDefault();
    onRename(models.map((m) => ({ op: "rename", name: m.name, new: [...parts, ...m.name.slice(depth)] })));
  };
  return html`
    <form class="project-form" onSubmit=${submit}>
      <h4>Rename: ${plural(models.length, "model")} <${Popover} label="About renaming" text="A method (a folder) is the first parts of its models' names, parts separated by |. Changing it renames those parts of every model in it." /></h4>
      <label>Name <input value=${path} onInput=${(e) => setPath(e.target.value)} autofocus /></label>
      <div class="form-actions"><button type="submit" class="primary" disabled=${!parts.length}>Rename</button><button type="button" onClick=${onCancel}>Cancel</button></div>
    </form>`;
}

// Models removed from the project, a copy kept in the methods library unless unticked
function RemoveModels({ models, origin, onRemove, onCancel }) {
  const own = models.filter((m) => m.project);
  const [keep, setKeep] = useState(own.length > 0);
  return html`
    <form class="project-form danger" onSubmit=${(e) => { e.preventDefault(); onRemove(keep); }}>
      <h4>Remove ${models.length === 1 ? named(models[0].name) : plural(models.length, "model")} from ${origin.project}</h4>
      ${own.length > 0 ? html`
        <p>${own.length === 1 ? "The model and its factors are" : `${count(own.length)} models and their factors are`} deleted from the Brightway project.
          This cannot be undone.</p>
        <label class="check"><input type="checkbox" checked=${keep} onChange=${(e) => setKeep(e.target.checked)} /> Keep a copy in the methods library
          <span class="muted small">(one the library has under the same name is left as it is)</span></label>` : html`
        <p>A model of the methods library: it leaves the project at its next build, and stays in the library.</p>`}
      <div class="form-actions"><button type="submit" class="danger">Remove</button><button type="button" onClick=${onCancel}>Cancel</button></div>
    </form>`;
}

// The *Manage methods* dialog (*Methods* panel): the impact methods of the project open, in folders by their names.
// Added, renamed, edited and removed in the Brightway project; the results follow at the next build (*Rebuild*), and a
// model of the project that it was not built with is computed alone (*Compute*). It stays mounted while closed, so that
// a computation running is followed. ``onAdded``: the server's model has new methods, the page reads its info again;
// ``onWritten``: the project changed, what is out of date is asked again.
function ManageMethodsDialog({ origin, onAdded, onWritten, open, onClose }) {
  const ctx = useContext(EditorContext);
  const [listing, setListing] = useState(null);  // { methods, pending }
  const [stamp, setStamp] = useState(0);
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(null);  // the kind of AddModels open
  const [form, setForm] = useState(null);  // { kind: "rename" | "edit", at: a row's key, models }
  const [chosen, setChosen] = useState(() => new Set());  // the keys of the models ticked, to be removed
  const [confirming, setConfirming] = useState(false);  // their removal asked
  const [job, setJob] = useState(null);  // models being computed
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    serverRequest(`${METHODS_API}?${query(origin)}`).then(setListing).catch((e) => setError(e.message));
  }, [open, stamp, origin.folder, origin.project]);
  useEffect(() => {
    if (job?.status !== "running" || !job.id) return;
    const timer = setTimeout(() => serverRequest(`/api/jobs/${job.id}`).then((j) => {
      setJob(j);
      if (j.status === "done") { onAdded(); setStamp((n) => n + 1); }
    }).catch((e) => setJob({ status: "failed", error: e.message })), 700);
    return () => clearTimeout(timer);
  }, [job]);
  if (!open) return null;
  const changed = () => { setStamp((n) => n + 1); onWritten?.(); };
  const rebuildNeeded = Boolean(listing?.pending || ctx.outdated);
  const running = job?.status === "running";
  const compute = (models) => {
    setJob({ status: "running", message: "Starting…" });
    serverRequest("/api/methods/add", { key: PROJECT, methods: models.map((m) => m.name) }).then(setJob).catch((e) => setJob({ status: "failed", error: e.message }));
  };
  const change = (ops) => {
    setBusy(true); setError(null);
    return serverRequest(`${METHODS_API}/change`, { folder: origin.folder, project: origin.project, ops })
      .then(() => { setForm(null); changed(); }).catch((e) => setError(e.message)).finally(() => setBusy(false));
  };
  const remove = async (models, keep) => {
    setBusy(true); setError(null);
    try {
      const own = models.filter((m) => m.project);
      if (keep && own.length) await serverRequest("/api/library/methods/copy", { folder: origin.folder, project: origin.project, methods: own.map((m) => m.name) });
      await change(models.map((m) => ({ op: "remove", name: m.name })));
      setChosen(new Set()); setConfirming(false);
    } catch (e) { setError(e.message); setBusy(false); }
  };
  const methods = listing?.methods || [];
  const toCompute = (models) => models.filter((m) => m.project && !m.built);
  const picked = methods.filter((m) => chosen.has(key(m)));
  const check = { has: (m) => chosen.has(key(m)), set: (models, on) => setChosen((now) => {
    const next = new Set(now);
    for (const m of models) { if (on) next.add(key(m)); else next.delete(key(m)); }
    return next;
  }) };
  const below = (at) => form?.at === at && html`<tr class="form-row" key=${`form:${at}`}><td colspan=${columns.length + 1}>
    ${form.kind === "rename" ? html`<${RenameFolder} models=${form.models} depth=${form.depth} onRename=${change} onCancel=${() => setForm(null)} />`
      : html`<${ModelEditor} name=${form.models[0].name} origin=${origin} onClose=${() => setForm(null)} onChanged=${changed}
          onRenamed=${(name) => setForm({ kind: "edit", at: name.join("\u001f"), models: [{ name, project: true }] })} />`}</td></tr>`;
  const edit = (m) => {
    if (!m.project) { savePreference("libraryPanel", "library"); SETTINGS.open?.("library"); return; }  // edited where it is kept
    setForm(form?.kind === "edit" && form.at === key(m) ? null : { kind: "edit", at: key(m), models: [m] });
  };
  const cell = (children) => html`<span class="row-actions-cell" onClick=${(e) => e.stopPropagation()} onDblClick=${(e) => e.stopPropagation()}>${children}</span>`;
  const columns = [
    { key: "unit", label: "Unit", kind: "unit", width: 90, cell: (m) => (m.unit ? unit(m.unit) : "") },
    { key: "state", label: "In the app", width: 120, title: "Whether the project open shows the model",
      cell: (m) => (!m.project ? html`<span class="muted small" title="A model of the methods library the project was built with">from library</span>`
        : m.built ? "✓" : cell(html`<button class="link" disabled=${running || rebuildNeeded} onClick=${() => compute([m])}
            title=${rebuildNeeded ? "The rebuild computes it" : "Compute its impacts and show it, without building again"}>Compute</button>`)),
      folder: (node) => {
        const left = toCompute(methods.filter(under(node.path)));
        return left.length > 0 && cell(html`<button class="link" disabled=${running || rebuildNeeded} onClick=${() => compute(left)}
          title=${rebuildNeeded ? "The rebuild computes them" : "Compute the impacts of those not shown, without building again"}>Compute ${count(left.length)}</button>`);
      } },
    { key: "actions", label: "", kind: "actions", width: 72,
      cell: (m) => cell(html`<button disabled=${busy} onClick=${() => edit(m)}
        title=${m.project ? "Its name, unit, description and factors" : "Edit it in the methods library"}>Edit</button>`),
      folder: (node, rowKey) => {
        const own = methods.filter(under(node.path)).filter((m) => m.project);
        return own.length > 0 && cell(html`<button disabled=${busy} title="Rename the folder: the first parts of the names of its models"
          onClick=${() => setForm(form?.at === rowKey ? null : { kind: "rename", at: rowKey, models: own, depth: node.path.length })}>Rename</button>`);
      } },
  ];
  const footer = confirming && picked.length ? html`
    <${RemoveModels} models=${picked} origin=${origin} onRemove=${(keep) => remove(picked, keep)} onCancel=${() => setConfirming(false)} />` : html`
    <div class="row">
      <button class="danger" disabled=${!picked.length || busy} onClick=${() => setConfirming(true)}
        title="Remove the models ticked from the project">${`Remove ${picked.length || ""} ${picked.length === 1 ? "model" : "models"}`}</button>
      ${picked.length > 0 && html`<button class="link" onClick=${() => setChosen(new Set())}>Untick all</button>`}
      ${rebuildNeeded && html`<button class="primary" onClick=${() => { ctx.rebuild(); onClose(); }}>Rebuild and reopen</button>
        <span class="muted small">The changes of the project show once it is built again.</span>`}
      ${running && html`<span class="spinner" aria-hidden="true"></span><span class="muted small">${job.message}</span>`}
      ${job?.status === "done" && html`<span class="muted small">${job.message}</span>`}
      ${job?.status === "failed" && html`<span class="error">${job.error}</span>`}
    </div>`;
  return html`
    <${Modal} title="Manage methods" className="manage-dialog" onClose=${onClose} footer=${footer}>
      <p class="muted small">The impact methods of the project ${origin.project}. Tick models to remove them; <i>Edit</i> renames a model
        and changes its unit and factors. Changes are written into the Brightway project.</p>
      <div class="row">
        <${MenuButton} label="Add models ▾" className="" title="Add impact models to the project" items=${[
          { label: "From the methods library…", title: "Models kept by the app (Settings › Methods library)", run: () => setAdding("library") },
          { label: "From CSV files…", title: "Factors by flow name, compartment, unit, matched to the flows of the project", run: () => setAdding("csv") },
          { label: "From another project…", title: "Models of another project of the Brightway data folder", run: () => setAdding("project") },
          { label: "New empty model…", title: "A model with no factors yet", run: () => setAdding("new") }]} />
      </div>
      ${adding && html`<${AddModels} key=${adding} kind=${adding} origin=${origin} onDone=${changed} onCancel=${() => setAdding(null)} />`}
      ${error && html`<div class="error">${error}</div>`}
      ${!listing ? !error && html`<${EmptyState} busy>Reading the impact methods of the project…<//>` : html`
        <${FolderTree} items=${methods} pathOf=${(m) => m.name} itemKey=${key} openKey="manageMethodsFolders" columns=${columns} check=${check}
          match=${(m) => `${m.name.join(" ")} ${m.unit}`} below=${(m) => below(key(m))} folderBelow=${(node, rowKey) => below(rowKey)} onUse=${edit}
          tip=${(m) => named(m.name)} hint="Double-click or Enter: edit it (its name, unit and factors)" />`}
    <//>`;
}

// ---------------------------------------------------------------- manage processes and flows

const NODE_LIMIT = 200;
// What the filters can test (what /api/brightway/search reads without opening the datasets; the database has its menu)
const FILTER_FIELDS = { process: ["location", "reference_product", "name"], flow: ["compartment", "subcompartment", "name", "unit"] };
const flowNames = (n) => flowTitleNames({ name: n.name, place: (n.categories || []).join(", ") });
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const text_ = (v) => (Array.isArray(v) ? v.join(", ") : v || "");
// The columns after the name: [key, label, value, shown at first, width]; the others chosen by a right-click on the headers
const column = ([key, label, value, shown, width = 110]) => ({ key, label, width, hidden: !shown, value: (n) => text_(value(n)),
  ...(key === "unit" ? { kind: "unit", value: (n) => (n.unit ? unit(n.unit) : "") } : {}) });
const field = (f, shown, width) => [f, capital(fieldLabel(f)), (n) => n[f], shown, width];
const NODE_COLUMNS = {
  process: [field("location", true, 90), ["unit", "Unit", (n) => n.unit, true, 60], field("reference_product", false, 140),
    ["activity_type", "Activity type", (n) => n.activity_type], field("database"), ["code", "Code", (n) => n.code]].map(column),
  flow: [["compartment", "Compartment", (n) => n.categories?.[0], true], ["subcompartment", "Subcompartment", (n) => n.categories?.slice(1), true],
    ["unit", "Unit", (n) => n.unit, true, 60], ["type", "Type", (n) => n.type], ["database", "Biosphere database", (n) => n.database],
    ["cas", "CAS number", (n) => n.cas], ["formula", "Formula", (n) => n.formula], ["synonyms", "Synonyms", (n) => n.synonyms],
    ["code", "Code", (n) => n.code]].map(column),
};

// The *Manage processes* and *Manage flows* (``flows``) dialogs: those of one database of the project, ticked and
// deleted. A deletion is a staged change (*Changes*): nothing is written until *Update Brightway*. What a process still uses
// cannot be deleted; a locked database cannot be changed.
function ManageNodesDialog({ flows = false, info, origin, open, onClose, onShowChanges }) {
  const ctx = useContext(EditorContext);
  const noun = flows ? "flow" : "process";
  const [databases] = useDatabases(origin, open);
  const listed = useMemo(() => (databases || []).filter((d) => (flows ? !d.processes : d.processes)), [databases, flows]);
  const [database, setDatabase] = useState("");
  const [text, setText] = useState("");
  const noFilter = () => emptyQuery(flows ? "compartment" : "location", "contains");
  const [filters, setFilters] = useState(noFilter);
  const [filterOn, toggleFilter] = useFilterShown(flows ? "manageFlows" : "manageProcesses");
  const predicate = useMemo(() => (filterOn ? toPredicate(filters) : null), [filters, filterOn]);
  const kind = flows ? "flow" : "process";
  const [rows, setRows] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState([]);
  const current = listed.some((d) => d.name === database) ? database : listed[0]?.name || "";
  useEffect(() => { setChosen(new Set()); setProblems([]); }, [current]);
  const source = useMemo(() => ({  // the values of a filter field (its (?))
    options: (name, q, limit) => serverRequest(`/api/brightway/options?${query(origin, { kind, field: name, q, limit: String(limit), database: current })}`),
  }), [origin?.folder, origin?.project, kind, current]);
  useEffect(() => {
    if (!open || !current) return;
    let live = true;
    const timer = setTimeout(() => {
      serverRequest(`/api/brightway/search?${query(origin, { kind, database: current, q: text.trim(), limit: String(NODE_LIMIT),
        ...(predicate ? { filters: JSON.stringify(predicate) } : {}) })}`)
        .then((r) => live && setRows(r)).catch((e) => live && (setRows([]), setProblems([e.message])));
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [open, current, text, predicate, ctx.applied]);
  if (!open) return null;
  const id = (n) => `${n.database}\u001f${n.code}`;
  const stagedFor = (n) => ctx.staged.find((c) => c.kind === "delete" && c.database === n.database && c.code === n.code);
  const locked = ctx.locked.includes(current);
  const shown = rows && rows.filter((r) => r.database === current);
  const picked = (shown || []).filter((n) => chosen.has(id(n)) && !stagedFor(n));
  const toggle = (n) => setChosen((now) => toggled(now, id(n)));
  const stageAll = async () => {
    setBusy(true); setProblems([]);
    const failed = [];
    // Those used by another of those ticked can go once it is staged: tried again while some are staged
    const staged = [...ctx.staged];  // kept up to date here: this render's does not follow what is staged below
    const now = { ...ctx, staged };
    let left = picked, more = true;
    while (left.length && more) {
      const again = [];
      failed.length = 0;
      for (const n of left) {
        try {
          if (flows) await ctx.stage({ kind: "delete", flow: true, title: `Delete ${n.name}`, database: n.database, code: n.code });
          else await stageDeletion(now, n.database, n.code);
          staged.push({ kind: "delete", database: n.database, code: n.code });
        } catch (e) { failed.push(e.message); again.push(n); }
      }
      more = again.length < left.length;
      left = again;
    }
    setChosen(new Set(left.map(id)));
    setProblems(failed);
    setBusy(false);
  };
  const deletions = ctx.staged.filter((c) => c.kind === "delete" && Boolean(c.flow) === flows);
  const footer = html`
    <div class="row">
      <button class="danger" disabled=${!picked.length || busy || locked} onClick=${stageAll}>
        ${busy ? "Staging…" : `Delete ${picked.length || ""} ${picked.length === 1 ? noun : flows ? "flows" : "processes"}`}</button>
      ${deletions.length > 0 && html`<span class="muted small">${plural(deletions.length, "deletion")} staged: written by <i>Update Brightway</i>.</span>
        <button onClick=${() => { onShowChanges(); onClose(); }}>Open Changes</button>`}
    </div>`;
  return html`
    <${Modal} title=${flows ? "Manage flows" : "Manage processes"} className="manage-dialog" onClose=${onClose} footer=${footer}>
      <p class="muted small">Delete ${flows ? "elementary flows from a biosphere database" : "processes from a database"} of ${origin.project}.
        A deletion is staged: nothing is written until <i>Update Brightway</i>, in the <i>Changes</i> panel.${" "}
        ${flows ? "A flow a process exchanges cannot be deleted; impact models keep their factor on a deleted flow, which then counts for nothing."
          : "A process another process uses cannot be deleted."}</p>
      <div class="row">
        <div class="menu-field"><span>Database</span>
          <${MenuSelect} label="Database" value=${current} placeholder=${databases ? "None" : "Reading…"} onChange=${setDatabase}
            options=${listed.map((d) => ({ value: d.name, label: d.name }))} /></div>
        ${!flows && html`<button onClick=${() => { onClose(); ctx.newProcess(); }} title="A new process, then filled in in its window">+ New process</button>`}
      </div>
      <${PanelSearch} text=${text} setText=${setText} label=${flows ? "Search the flows" : "Search the processes"}
        placeholder=${flows ? "Search the flows: name, compartment…" : "Search the processes: name, product, location…"}
        query=${filters} setQuery=${setFilters} empty=${noFilter} fields=${FILTER_FIELDS[kind]} flows=${flows} source=${source}
        heading=${flows ? "Elementary flows" : "Processes"} names=${html`<${NameDisplay} kind=${kind} info=${info} />`}
        filterOn=${filterOn} toggleFilter=${toggleFilter} />
      ${locked && html`<p class="note">${current} is locked: unlock it in Projects to change what it contains.</p>`}
      ${problems.length > 0 && html`<div class="error">${problems.slice(0, 5).map((p) => html`<div>${p}</div>`)}
        ${problems.length > 5 && html`<div>and ${problems.length - 5} more</div>`}</div>`}
      ${databases && !listed.length ? html`<p class="muted small">The project has no ${flows ? "biosphere" : "process"} database.</p>`
        : !shown ? html`<${EmptyState} busy>Reading the ${flows ? "flows" : "processes"}…<//>` : html`
        <${ListView} className="manage-list" noun=${noun} columnsKey=${flows ? "manageFlowColumns" : "manageProcessColumns"} rows=${shown} rowKey=${id}
          filter=${false} infoButton=${false} empty="Nothing matches." onUse=${(n) => !stagedFor(n) && toggle(n)}
          rowClass=${(n) => (stagedFor(n) ? "muted" : "")}
          more=${shown.length >= NODE_LIMIT && `The first ${NODE_LIMIT}: type words to find the others`}
          columns=${[
            // the box in the name's cell: the first column takes the room left
            { key: "name", label: flows ? "Flow" : "Process", value: (n) => (flows ? flowNames(n) : processNames(n)).main,
              cell: (n) => html`<label class="manage-pick-name" onClick=${(e) => e.stopPropagation()}><input type="checkbox" disabled=${locked || !!stagedFor(n)}
                checked=${chosen.has(id(n)) || !!stagedFor(n)} onChange=${() => toggle(n)} /> <${FoundName} names=${flows ? flowNames(n) : processNames(n)} /></label>` },
            ...NODE_COLUMNS[kind],
            { key: "staged", label: "", kind: "actions", sort: false, width: 90, value: () => "",
              cell: (n) => stagedFor(n) && html`<button class="link" title="To be deleted by Update Brightway" onClick=${(e) => { e.stopPropagation(); ctx.unstage(stagedFor(n).id); }}>Undo</button>` },
          ]} />`}
    <//>`;
}
