// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The methods library (glossary 4.4): `MethodsLibrary`, `LibraryForm`, `AddReport`, `CurateNames`, `MethodEditor`.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { serverRequest } from "./api.js";
import { count, plural, unit } from "./format.js";
import { loadPreference, savePreference } from "./prefs.js";
import { familyKey } from "./names.js";
import { GearIcon, PlusIcon } from "./icons.js";
import { EmptyState, Popover } from "./overlays.js";
import { MenuButton, MenuSelect } from "./menus.js";
import { Fold } from "./controls.js";
import { ListView } from "./list.js";
import { NodePicker } from "./search.js";
import { ImpactModelList, methodKey } from "./picks.js";
import { PathInput, uploadFile } from "./projects.js";

export {
  MethodsLibrary
};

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
