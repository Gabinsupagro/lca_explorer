// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The methods library (glossary 4.4), the page of *Settings*: `MethodsLibrary`, `LibraryPanel`, `ProjectsPanel`, coverage, `DatabaseFlowsPanel`, `LibraryForm`, `AddReport`, `CurateNames`, `MethodEditor`.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { serverRequest } from "./api.js";
import { count, downloadCsv, fmt, pct, plural, unit } from "./format.js";
import { loadPreference, savePreference } from "./prefs.js";
import { familyKey, methodPath } from "./names.js";
import { GearIcon } from "./icons.js";
import { EmptyState, Popover } from "./overlays.js";
import { MenuButton, MenuSelect } from "./menus.js";
import { PanelBar } from "./controls.js";
import { ListView, ShareGauge } from "./list.js";
import { NodePicker } from "./search.js";
import { ImpactModelList, methodKey } from "./picks.js";
import { PathInput, uploadFile } from "./projects.js";
import { MappingFiles, MappingMenu, useMappingFiles } from "./mapping-files.js";
import { FolderTree } from "./folder-tree.js";

export {
  cleanParts, FactorInput, MethodsLibrary, NameParts, PathsInput, UnmatchedRows
};

// ---------------------------------------------------------------- methods library
// Impact models kept by the app (data/methods), not by a Brightway project: copied from a project, made empty or
// imported from a CSV file, edited here, and offered at build next to the project's methods (their source: "library").
// Their factors are keyed by flow (database, code) and found in the project of a build by key, by code, else by name
// and compartments (lca_viewer.methods_library).
const LIBRARY_API = "/api/library/methods";
const PART_LABELS = ["Family", "Category", "Indicator"];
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
function LibraryForm({ form, folder, projects, files: mappingFiles, onCancel, onDone, onListed, onCurate }) {
  const listed = flowProjects(projects);
  const method = form.method;
  const [parts, setParts] = useState(() => (form.kind === "duplicate" ? [...method.name.slice(0, -1), `${method.name.at(-1)} (copy)`] : ["", "", ""]));
  const [unitText, setUnit] = useState("");
  const [description, setDescription] = useState("");
  const [project, setProject] = useState(listed[0]?.name || "");
  const [files, setFiles] = useState([]);  // the CSV files of an import: [{ path, name }]
  const [mappings, setMappings] = useState([]);  // the mapping files that help its rows find flows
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
  const importBody = { folder, project, paths: files.map((f) => f.path), names: files.map((f) => f.name), unit: unitText, mappings };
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
        <label>Unit <input value=${unitText} onInput=${(e) => setUnit(e.target.value)} placeholder="Of the methods the files give no unit for (method unit column), e.g. kg CO2-eq" /></label>
        <div class="row"><${MappingMenu} files=${mappingFiles} chosen=${mappings} setChosen=${setMappings} /></div>`}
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

// ---------------------------------------------------------------- Settings › Methods library
// Three panels: *Library* (the impact models kept by the app, in folders by their names: added, edited, curated),
// *In projects* (every impact model of the Brightway projects, in the same folders, copied to the library from there)
// and *Mapping files*. Above the first two, the database their coverage is counted on, with the mapping files that help.
const PANELS = [["library", "Library", "methods", "The impact models kept by the app, in folders by their names"],
  ["projects", "In projects", "explore", "Every impact model of the Brightway projects"],
  ["database", "Database flows", "flow", "How much of a database's elementary flows an impact method captures, all its models together"],
  ["mappings", "Mapping files", "alternatives", "Correspondences between elementary flows, which help models find their flows"]];
const readList = (key) => { try { return JSON.parse(loadPreference(key, "[]")); } catch { return []; } };

// The projects of the Brightway data folder chosen in *Projects*: [folder, projects or null, error]
function useBrightway() {
  const [folder, setFolder] = useState(() => loadPreference("brightwayFolder", ""));
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!folder) serverRequest("/api/sources").then((s) => setFolder(s.brightway[0]?.path || "")).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (folder) serverRequest(`/api/brightway?folder=${encodeURIComponent(folder)}`).then(setProjects).catch((e) => setError(e.message));
  }, [folder]);
  return [projects?.folder || folder, projects, error];
}

// The coverage of models on a database, asked for a few at a time (all of them are, so that folders add up):
// { values: Map key -> { total, matched, mapped, used } or { error }, progress: { done, total } | null, error }
const COVERAGE_CHUNK = 50;
const COVERAGE_ALL = 1000;  // up to this many models, all are counted; more, those shown
function useCoverage(folder, target, mappings, refs, stamp) {
  const of = JSON.stringify([folder, target, mappings, stamp]);
  const kept = useRef({ of: null, values: new Map() });
  if (kept.current.of !== of) kept.current = { of, values: new Map() };
  const [, redraw] = useState(0);
  const [error, setError] = useState(null);
  const all = refs.map((r) => r.key).join("\u001e");
  useEffect(() => {
    setError(null);
    if (!target || !folder) return;
    let stop = false;
    const store = kept.current;
    const missing = refs.filter((r) => !store.values.has(r.key));
    (async () => {
      for (let k = 0; k < missing.length && !stop; k += COVERAGE_CHUNK) {
        const part = missing.slice(k, k + COVERAGE_CHUNK);
        const r = await serverRequest("/api/library/coverage", { folder, ...target, mappings, models: part.map((p) => p.ref) });
        part.forEach((p, i) => store.values.set(p.key, r.models[i]));
        redraw((n) => n + 1);
      }
    })().catch((e) => !stop && setError(e.message));
    return () => { stop = true; };
  }, [of, all]);
  const done = refs.filter((r) => kept.current.values.has(r.key)).length;
  return { values: kept.current.values, progress: target && done < refs.length ? { done, total: refs.length } : null, error };
}

// The database the coverage is counted on, and the mapping files that help
function CoverageBar({ projects, database, setDatabase, files, chosen, setChosen, onManage, coverage }) {
  const options = (projects?.projects || []).filter((p) => p.twofive).flatMap((p) => p.databases.filter((d) => d.processes)
    .map((d) => ({ value: `${p.name}\n${d.name}`, label: `${d.name} · ${p.name}` })));
  return html`
    <div class="row library-bar coverage-bar">
      <span class="menu-field"><span class="view-group-label">Coverage on</span>
        <${MenuSelect} label="Database the coverage is counted on" value=${database} onChange=${setDatabase} placeholder="no database"
          options=${[{ value: "", label: "no database" }, ...options]} /></span>
      <${Popover} label="About the coverage" text="How much of each impact model maps to a database. Coverage: the share of its factors that find an elementary flow of the database's project (by database and code, by code, by name and compartments, or through a mapping file). Flows used: the elementary flows that the database, or a database it uses, exchanges and get a factor: only they change a result. A mapping file gives factors to flows renamed from one biosphere to another. A folder adds up its models. Click a coverage to list the factors with no flow." />
      ${database && html`<${MappingMenu} files=${files} chosen=${chosen} setChosen=${setChosen} onManage=${onManage} />`}
      ${coverage.progress && html`<span class="copy-progress"><progress max=${coverage.progress.total} value=${coverage.progress.done} />
        <span class="muted small">${count(coverage.progress.done)} of ${count(coverage.progress.total)} counted</span></span>`}
      ${coverage.error && html`<span class="error small">${coverage.error}</span>`}
    </div>`;
}

// The columns of the coverage, of a model (a click lists its factors with no flow) and of a folder (summed)
function coverageColumns(values, keyOf, onDetail) {
  const sum = (items) => {
    const known = items.map((m) => values.get(keyOf(m))).filter((v) => v && !v.error);
    if (!known.length) return null;
    return { ...Object.fromEntries(["total", "matched", "mapped", "used"].map((k) => [k, known.reduce((a, v) => a + v[k], 0)])),
      partly: known.length < items.length };
  };
  const said = (v) => `${count(v.matched)} of ${count(v.total)} factors find an elementary flow${v.mapped ? `, ${count(v.mapped)} of them with the help of a mapping file` : ""}; ${count(v.used)} elementary flows the database exchanges get a factor${v.partly ? " (of the models counted so far)" : ""}`;
  const gauge = (v) => html`<${ShareGauge} value=${v.total ? v.matched / v.total : 0} />${v.partly ? html`<span class="muted" aria-label="partly counted">*</span>` : ""}`;
  return [
    { key: "coverage", label: "Coverage", kind: "share", width: 120, title: "Factors that find an elementary flow of the database's project",
      cell: (m) => {
        const v = values.get(keyOf(m));
        if (!v) return html`<span class="muted">…</span>`;
        if (v.error) return html`<span class="muted" title=${v.error}>–</span>`;
        return html`<button class="link coverage-cell" title=${`${said(v)}. Click: the factors with no flow, and the database's flows with no factor.`}
          onClick=${(e) => { e.stopPropagation(); onDetail(m); }} onDblClick=${(e) => e.stopPropagation()}>${gauge(v)}</button>`;
      },
      folder: (node) => { const v = sum(node.items); return v ? html`<span class="coverage-sum" title=${said(v)}>${gauge(v)}</span>` : ""; } },
    { key: "used", label: "Flows used", kind: "num", width: 80, title: "Elementary flows that the database, or a database it uses, exchanges and the model has a factor for",
      cell: (m) => {
        const v = values.get(keyOf(m));
        return v && !v.error ? html`<button class="link" title="Click: the factors with no flow, and the database's flows with no factor"
          onClick=${(e) => { e.stopPropagation(); onDetail(m); }} onDblClick=${(e) => e.stopPropagation()}>${count(v.used)}</button>` : "";
      },
      folder: (node) => { const v = sum(node.items); return v ? count(v.used) : ""; } },
  ];
}

const flowText = (f) => [f.name || f.code, (f.categories || []).join(", "), f.unit].filter(Boolean).join(" · ");
function saveText(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: filename }).click();
  URL.revokeObjectURL(url);
}

// Flows a database exchanges that have no factor (``rows``), as a list and a CSV file: those of a substance that has a
// factor in another compartment first (likely gaps), then the most exchanged. ``biosphere``: with their biosphere
// database
function FlowsWithoutFactor({ rows, filename, columnsKey, biosphere = false }) {
  const compartment = (f) => (f.categories || []).join(", ");
  const save = () => downloadCsv(filename,
    ["name", "compartment", "unit", "exchanges", "substance characterised in another compartment", "biosphere database", "code"],
    rows.map((f) => [f.name, compartment(f), f.unit, f.exchanges, f.elsewhere ? "yes" : "no", f.database, f.code]));
  return html`
    <${ListView} columnsKey=${columnsKey} className="uncharacterised-list" noun="flow" rows=${rows} rowKey=${(f) => `${f.database}/${f.code}`} limit=${100}
      filterLabel="Filter the flows" match=${(f) => `${f.name} ${compartment(f)} ${f.unit} ${f.database}`} selectable=${false}
      columns=${[
        { key: "name", label: "Flow", value: (f) => f.name || f.code },
        { key: "compartment", label: "Compartment", width: 190, value: compartment },
        ...(biosphere ? [{ key: "database", label: "Biosphere database", width: 170, value: (f) => f.database }] : []),
        { key: "unit", label: "Unit", kind: "unit", width: 70, value: (f) => unit(f.unit) },
        { key: "elsewhere", label: "Likely gap", width: 80, title: "There is a factor for this substance in another compartment", value: (f) => (f.elsewhere ? "yes" : "") },
        { key: "exchanges", label: "Exchanges", kind: "num", format: count, width: 84, value: (f) => f.exchanges },
      ]} />
    <div class="form-actions"><button onClick=${save}>Export them as CSV</button></div>`;
}

// The flows the database exchanges that the model has no factor for
function UncharacterisedFlows({ found, database }) {
  const rows = found.uncharacterised;
  const likely = rows.filter((f) => f.elsewhere).length;
  if (!rows.length) return html`<p>Every elementary flow ${database} exchanges has a factor.</p>`;
  return html`
    <p><b>${count(rows.length)}</b> of the ${count(found.flows)} elementary flows ${database} exchanges (with the databases it uses) have no factor in this model.
      ${likely ? html` <b>${count(likely)}</b> are of a substance it characterises in another compartment: likely gaps, listed first.` : ""}
      ${" "}<${Popover} label="About uncharacterised flows" text="Their amounts add nothing to the score. Most are expected: an impact model only characterises the substances that matter to it (a climate model, greenhouse gases). A substance it has a factor for in one compartment and not in another may be a gap, or a choice of the method. Exchanges: how many exchanges of these databases are of the flow (not their amount). Flows a database lost when it was imported are not in it, and are not listed." /></p>
    <${FlowsWithoutFactor} rows=${rows} filename="uncharacterised flows.csv" columnsKey="uncharacterisedColumns" />`;
}

// The impact methods to count on a database: those of the library (by the first folder of their models), then those of
// the projects (as the method lists group them): [{ key, label, group, models: [{ name, ref }] }]
function impactMethods(methods, inventory) {
  const out = new Map();
  const add = (key, label, group, model) => {
    if (!out.has(key)) out.set(key, { key, label, group, models: [] });
    out.get(key).models.push(model);
  };
  (methods || []).forEach((m) => add(`library\u001f${libraryPath(m)[0]}`, libraryPath(m)[0], "library",
    { name: m.name.slice(1).join(" | ") || m.name[0], ref: { id: m.id } }));
  (inventory?.models || []).forEach((m) => add(`projects\u001f${familyKey(m)}`, familyKey(m), "projects",
    { name: methodPath(m).rest.slice(1).join(" | ") || familyKey(m), ref: { method: m.name, from: m.projects } }));
  return [...out.values()].sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label, undefined, { numeric: true }));
}

const share = (part, whole) => (whole ? part / whole : 0);

// *Database flows*: how much of the elementary flows a database exchanges an impact method captures (all its models
// together), by biosphere database, and the flows none of them captures despite the mapping files chosen
function DatabaseFlowsPanel({ folder, target, mappings, bar, methods, inventory, stamp }) {
  const [chosen, setChosenState] = useState(() => loadPreference("coverageMethod", ""));
  const setChosen = (key) => { setChosenState(key); savePreference("coverageMethod", key); };
  const all = useMemo(() => impactMethods(methods, inventory), [methods, inventory]);
  const method = all.find((m) => m.key === chosen);
  const [result, setResult] = useState(null);  // { of, found } or { of, error }
  const of = target && method ? JSON.stringify([folder, target, method.key, method.models.length, mappings, stamp]) : null;
  useEffect(() => {
    if (!of) return;
    let stale = false;
    serverRequest("/api/library/coverage/method", { folder, ...target, mappings, models: method.models.map((m) => m.ref) })
      .then((found) => !stale && setResult({ of, found })).catch((e) => !stale && setResult({ of, error: e.message }));
    return () => { stale = true; };
  }, [of]);
  const current = result && result.of === of ? result : null;
  const found = current?.found;
  const group = (name, label) => html`<optgroup label=${label}>${all.filter((m) => m.group === name).map((m) => html`
    <option key=${m.key} value=${m.key}>${m.label} (${plural(m.models.length, "model")})</option>`)}</optgroup>`;
  const percent = (key, label, title, part, whole) => ({ key, label, title, kind: "num", format: pct, width: 130, value: (r) => share(r[part], r[whole]) });
  const number = (key, label, title, value, width = 84) => ({ key, label, title, kind: "num", format: count, width, value });
  const failed = found ? found.models.map((m, i) => ({ ...m, name: method.models[i].name })).filter((m) => m.error) : [];
  const likely = found ? found.missed.filter((f) => f.elsewhere).length : 0;
  return html`
    <div class="library-panel database-flows">
      <${CoverageBar} ...${bar} coverage=${{ progress: null, error: null }} />
      <div class="row library-bar">
        <label class="method-choice"><span class="view-group-label">Impact method</span>
          <select value=${method ? chosen : ""} onChange=${(e) => setChosen(e.target.value)}>
            <option value="">Choose an impact method…</option>
            ${group("library", "Methods library")}${group("projects", "Projects")}
          </select></label>
        <${Popover} label="About the database flows" text="Of the elementary flows that the database, and the databases it uses, exchange: those that at least one model of the impact method has a factor for (captured), and those none has (missed), after the mapping files chosen. Counted by flow and by exchange, not by amount. Expect misses: a method only characterises the substances that matter to its models. A project's method is read from the database's project when it has it, else from another one, and its factors matched by code, by name and compartments, or through the mapping files." />
      </div>
      ${!target ? html`<p class="muted">Choose a database above.</p>` : !method ? html`<p class="muted">Choose an impact method.</p>`
        : current?.error ? html`<div class="error">${current.error}</div>`
        : !found ? html`<${EmptyState} busy>Matching the ${plural(method.models.length, "model")} of ${method.label}…<//>` : html`
        <p><b>${method.label}</b> captures <b>${count(found.captured)}</b> of the ${count(found.flows)} elementary flows ${target.database} exchanges
          (${pct(share(found.captured, found.flows))}), in ${count(found.captured_exchanges)} of ${count(found.exchanges)} exchanges (${pct(share(found.captured_exchanges, found.exchanges))}).
          ${found.mappings.length ? html` ${count(found.mapped)} of them only thanks to the mapping files.` : ""}</p>
        ${failed.length > 0 && html`<div class="error">${plural(failed.length, "model")} could not be counted: ${failed.slice(0, 3).map((m) => `${m.name}: ${m.error}`).join("; ")}</div>`}
        <h5>By biosphere database</h5>
        <${ListView} columnsKey="biosphereColumns" className="biosphere-list" noun="biosphere database" rows=${found.biospheres} rowKey=${(r) => r.database}
          filter=${false} selectable=${false} empty="The database exchanges no elementary flow."
          columns=${[
            { key: "database", label: "Biosphere database", value: (r) => r.database },
            number("flows", "Flows", "Elementary flows of this biosphere database that are exchanged", (r) => r.flows),
            number("captured", "Captured", "Those a model of the method has a factor for", (r) => r.captured),
            number("missed", "Missed", "Those no model has a factor for", (r) => r.flows - r.captured),
            percent("share", "Flows captured", "Share of the flows exchanged", "captured", "flows"),
            percent("exchanges", "Exchanges captured", "Share of the exchanges of these flows", "captured_exchanges", "exchanges"),
            ...(found.mappings.length ? [number("mapped", "By mapping", "Captured only thanks to the mapping files", (r) => r.mapped)] : []),
          ]} />
        <details class="method-models">
          <summary>Flows captured by each model</summary>
          <${ListView} columnsKey="methodModelColumns" noun="model" rows=${found.models.map((m, i) => ({ ...m, name: method.models[i].name, i }))} rowKey=${(r) => r.i}
            selectable=${false} columns=${[
              { key: "name", label: "Impact model", value: (r) => r.name },
              number("used", "Flows captured", "Elementary flows exchanged that the model has a factor for", (r) => r.used, 110),
            ]} />
        </details>
        <h5>Missed flows</h5>
        ${!found.missed.length ? html`<p>No flow is missed.</p>` : html`
          <p><b>${count(found.missed.length)}</b> flows have no factor in any model of the method${found.mappings.length ? ", the mapping files chosen applied" : ""}.
            ${likely ? html` <b>${count(likely)}</b> are of a substance it characterises in another compartment: likely gaps, listed first.` : ""}</p>
          <${FlowsWithoutFactor} key=${of} rows=${found.missed} biosphere filename="missed flows.csv" columnsKey="missedColumns" />`}`}
    </div>`;
}

// Under a model: its factors that find no flow on the database, those found through a mapping file, and the first as a
// mapping file to fill; then the database's flows the model has no factor for
function CoverageDetail({ folder, target, mappings, reference, name, onClose }) {
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    setFound(null);
    serverRequest("/api/library/coverage/factors", { folder, ...target, mappings, models: [reference] }).then(setFound).catch((e) => setError(e.message));
  }, [target.project, target.database, mappings.join(",")]);
  const table = (rows, mapped) => html`
    <div class="unlinked-list"><table class="load-table">
      <tr><th>Flow of the factor</th><th class="num">Factor</th><th>${mapped ? "Mapped to" : "Why"}</th></tr>
      ${rows.slice(0, 200).map((f) => html`<tr key=${`${f.database}/${f.code}`}><td title=${`${f.database} · ${f.code}`}>${flowText(f)}</td><td class="num">${fmt(f.cf)}</td>
        <td class="muted small">${mapped ? f.to.map((t) => `${flowText(t)}${t.used ? "" : " (not exchanged)"}`).join("; ") : f.reason}</td></tr>`)}
    </table>${rows.length > 200 && html`<p class="muted small">and ${count(rows.length - 200)} more</p>`}</div>`;
  return html`
    <div class="project-form coverage-detail">
      <h4>${name} on ${target.database} <button class="link close" onClick=${onClose} aria-label="Close">×</button></h4>
      ${error && html`<div class="error">${error}</div>`}
      ${!found ? !error && html`<${EmptyState} busy>Matching its factors…<//>` : html`
        <h5>Factors of the model</h5>
        ${found.unmatched.length ? html`<p><b>${plural(found.unmatched.length, "factor")}</b> ${found.unmatched.length === 1 ? "finds" : "find"} no elementary flow of ${target.project}: a build of ${target.database} leaves them out.</p>
          ${table(found.unmatched, false)}
          <div class="form-actions"><button onClick=${() => saveText("mapping to fill.csv", found.template)}
            title="These flows as the sources of a mapping file: fill their targets, then import it in Mapping files">Export them as a mapping file to fill</button></div>`
          : html`<p>Every factor finds an elementary flow of ${target.project}.</p>`}
        ${found.mapped.length > 0 && html`<p>${plural(found.mapped.length, "factor")} given to more flows, or to their only one, by the mapping files:</p>${table(found.mapped, true)}`}
        <h5>Flows of the database</h5>
        <${UncharacterisedFlows} found=${found} database=${target.database} />`}
    </div>`;
}

// The page of *Settings › Methods library*
function MethodsLibrary() {
  const [folder, projects, projectsError] = useBrightway();
  const [panel, setPanelState] = useState(() => (PANELS.some(([k]) => k === loadPreference("libraryPanel", "")) ? loadPreference("libraryPanel", "") : "library"));
  const setPanel = (p) => { setPanelState(p); savePreference("libraryPanel", p); };
  const [methods, setMethods] = useState(null);
  const [inventory, setInventory] = useState(null);
  const [error, setError] = useState(null);
  const [stamp, setStamp] = useState(0);  // counts the changes: the lists and the coverage are read again
  const changed = () => setStamp((n) => n + 1);
  useEffect(() => { serverRequest(LIBRARY_API).then(setMethods).catch((e) => setError(e.message)); }, [stamp]);
  useEffect(() => {
    if (folder) serverRequest(`/api/library/inventory?folder=${encodeURIComponent(folder)}`).then(setInventory).catch((e) => setError(e.message));
  }, [folder, stamp]);
  const [files] = useMappingFiles(stamp);
  const [database, setDatabaseState] = useState(() => loadPreference("coverageDatabase", ""));
  const setDatabase = (d) => { setDatabaseState(d); savePreference("coverageDatabase", d); };
  const [chosen, setChosenState] = useState(() => readList("coverageMappings"));
  const setChosen = (ids) => { setChosenState(ids); savePreference("coverageMappings", JSON.stringify(ids)); };
  const mappings = chosen.filter((id) => files?.some((f) => f.id === id));
  // The database chosen, when the folder has it
  const [project, name] = database.split("\n");
  const target = projects?.projects.some((p) => p.name === project && p.databases.some((d) => d.name === name)) && files
    ? { project, database: name } : null;
  const [request, setRequest] = useState(null);  // what the Library panel is asked to show, from the other panel
  const goLibrary = (what) => { setRequest({ ...what, at: Date.now() }); setPanel("library"); };
  const bar = { folder, projects, database: target ? database : "", setDatabase, files, chosen: mappings, setChosen, onManage: () => setPanel("mappings") };
  const shared = { folder, projects, files, target, mappings, bar, inventory, stamp, onChanged: changed };
  return html`
    <div class="methods-library">
      <${PanelBar} className="sub-panel-bar" label="Panels of the methods library" current=${panel} setCurrent=${setPanel}
        panels=${PANELS.map(([id, label, icon, tip]) => ({ id, label, icon, tip,
          count: id === "library" ? methods?.length : id === "projects" ? inventory?.models.length : id === "mappings" ? files?.length : undefined }))} />
      ${(error || projectsError) && html`<div class="error">${error || projectsError}</div>`}
      ${panel === "library" ? html`<${LibraryPanel} ...${shared} methods=${methods} setMethods=${setMethods} request=${request} />`
        : panel === "projects" ? html`<${ProjectsPanel} ...${shared} onLibrary=${goLibrary} />`
        : panel === "database" ? html`<${DatabaseFlowsPanel} ...${shared} methods=${methods} />`
        : html`<${MappingFiles} files=${files} onChanged=${changed} />`}
    </div>`;
}

// Under a folder of the library: its models moved to another folder (the parts of their names it stands for changed),
// all at once; those built with them are shown as to rebuild
function MoveFolder({ models, depth, onDone, onCancel }) {
  const sources = [...new Set(models.map((m) => m.source || ""))];
  const [path, setPath] = useState(() => models[0].name.slice(0, depth).join(" | "));
  const [source, setSource] = useState(sources.length === 1 ? sources[0] : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const parts = cleanParts(path.split("|"));
  const submit = (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const changes = models.map((m) => ({ id: m.id, name: [...parts, ...m.name.slice(depth)], ...(sources.length === 1 ? { source } : {}) }));
    serverRequest(`${LIBRARY_API}/names`, { changes }).then(onDone).catch((err) => { setError(err.message); setBusy(false); });
  };
  return html`
    <form class="project-form" onSubmit=${submit}>
      <h4>Move or rename the folder: ${plural(models.length, "model")} <${Popover} label="About folders" text="A folder is the first parts of the models' names: its path, parts separated by |. Changing it renames those parts of every model in it; add a part to move the folder into another one, remove one to move it up. Databases built with the models find them under their former names and are shown as to rebuild." /></h4>
      <label>Folder <input value=${path} onInput=${(e) => setPath(e.target.value)} autofocus placeholder="Family | Category" /></label>
      ${sources.length === 1 && html`<label>Source <input value=${source} onInput=${(e) => setSource(e.target.value)} placeholder="none" /></label>`}
      ${error && html`<div class="error">${error}</div>`}
      <div class="form-actions"><button type="submit" class="primary" disabled=${busy || !parts.length}>${busy ? "…" : "Move"}</button>
        <button type="button" onClick=${onCancel}>Cancel</button></div>
    </form>`;
}

// The path of a library model in the folders: its name's parts, its source with the first
const libraryPath = (m) => [m.source ? `${m.name[0]} · ${m.source}` : m.name[0], ...m.name.slice(1)];
// A row under a row of a tree, across its columns (``columns``: those after the name)
const formRow = (key, columns, children) => html`<tr class="form-row" key=${key}><td colspan=${columns.length + 1}>${children}</td></tr>`;

// *Library*: a folder tree of the library's models; a model's form, editor or coverage opens under its row
function LibraryPanel({ folder, projects, files, target, mappings, bar, inventory, stamp, onChanged, methods, request }) {
  const [form, setForm] = useState(null);  // { kind: "new" | "copy" | "import" | "duplicate" | "delete", method }
  const [editing, setEditing] = useState(null);  // the id of the method open in the editor
  const [curating, setCurating] = useState(false);  // the Curate names view in place of the tree
  const [detail, setDetail] = useState(null);  // the id of the model whose coverage is listed
  const [moving, setMoving] = useState(null);  // the key of the folder row being moved
  const show = (kind, method) => { setCurating(false); setForm({ kind, method }); };
  const done = (made) => { if (form?.kind === "delete") setEditing(null); setForm(null); onChanged(); if (made?.id) setEditing(made.id); };
  const curate = () => { setForm(null); setEditing(null); setCurating(true); };
  const edit = (m) => setEditing(editing === m.id ? null : m.id);
  useEffect(() => {
    if (request?.edit) setEditing(request.edit);
    else if (request?.curate) curate();
  }, [request?.at]);
  const refs = (methods || []).map((m) => ({ key: m.id, ref: { id: m.id } }));
  const coverage = useCoverage(folder, target, mappings, refs, stamp);
  const props = { folder, projects, files, onCancel: () => setForm(null), onDone: done, onListed: onChanged, onCurate: curate };
  const menu = (m) => [
    { label: "Edit…", run: () => setEditing(m.id) },
    { label: "Duplicate…", title: "A copy of this model under another name", run: () => show("duplicate", m) },
    { label: "Export CSV", title: "Its factors as a CSV file: name, compartment, subcompartment, unit, factor, database, code", run: () => saveCsv(m.id) },
    { label: "Delete…", danger: true, run: () => show("delete", m) },
  ];
  const below = (m) => html`
    ${form?.method?.id === m.id && formRow(`form:${m.id}`, columns, html`<${LibraryForm} key=${form.kind} form=${form} ...${props} />`)}
    ${detail === m.id && target && formRow(`cover:${m.id}`, columns, html`<${CoverageDetail} folder=${folder} target=${target} mappings=${mappings}
      reference=${{ id: m.id }} name=${m.name.join(" | ")} onClose=${() => setDetail(null)} />`)}
    ${editing === m.id && formRow(`edit:${m.id}`, columns, html`<${MethodEditor} id=${m.id} folder=${folder} projects=${projects} onClose=${() => setEditing(null)}
      onChanged=${onChanged} onForm=${(kind) => show(kind, m)} />`)}`;
  // The models of a folder (all of them, whatever the filter shows)
  const inFolder = (path) => (methods || []).filter((m) => path.every((part, i) => libraryPath(m)[i] === part) && libraryPath(m).length > path.length);
  const folderBelow = (node, key) => moving === key && formRow(`move:${key}`, columns, html`<${MoveFolder} models=${inFolder(node.path)} depth=${node.path.length}
    onDone=${() => { setMoving(null); onChanged(); }} onCancel=${() => setMoving(null)} />`);
  const origin = (m) => (!m.origin?.project ? "" : m.origin.method ? `Copied from ${m.origin.method.join(" | ")} (${m.origin.project})` : `Imported, matched to ${m.origin.project}`);
  const used = (m) => inventory?.used[m.id] || [];
  const columns = [
    { key: "used_in", label: "Used in", width: 120, title: "The projects whose built databases use the model",
      cell: (m) => html`<span class="muted small" title=${used(m).join(", ")}>${used(m).join(", ")}</span>` },
    { key: "unit", label: "Unit", kind: "unit", width: 78, cell: (m) => (m.unit ? unit(m.unit) : "") },
    { key: "factors", label: "Factors", kind: "num", width: 64, cell: (m) => count(m.factors) },
    ...(target ? coverageColumns(coverage.values, (m) => m.id, (m) => setDetail(detail === m.id ? null : m.id)) : []),
    { key: "actions", label: "", kind: "actions", width: 96,
      cell: (m) => html`<span class="row-actions-cell" onClick=${(e) => e.stopPropagation()} onDblClick=${(e) => e.stopPropagation()}>
        <button onClick=${() => edit(m)} aria-expanded=${editing === m.id}>${editing === m.id ? "Close" : "Edit"}</button>
        <${MenuButton} label=${html`<${GearIcon} />`} className="gear-btn" title="Options of this model" items=${menu(m)} /></span>`,
      folder: (node, key) => html`<span class="row-actions-cell" onClick=${(e) => e.stopPropagation()} onDblClick=${(e) => e.stopPropagation()}>
        <${MenuButton} label=${html`<${GearIcon} />`} className="gear-btn" title="Options of this folder"
          items=${[{ label: "Move or rename…", title: "Change the parts of the names that make this folder", run: () => setMoving(`f:${node.path.join("\u001f")}`) }]} /></span>` },
  ];
  return html`
    <div class="library-panel">
      <div class="row library-bar">
        <${MenuButton} label="Add models ▾" className="" title="Add impact models to the library" items=${[
          { label: "Copy models of a project…", title: "Editable copies of impact models of a Brightway project, several at once", run: () => show("copy") },
          { label: "New empty model…", title: "A model with no factors yet: add them from the flows of a project", run: () => show("new") },
          { label: "Import CSV files…", title: "Factors by flow name, compartment, subcompartment, unit, matched to the flows of a project; one model per file, or several in a file with a method column", run: () => show("import") }]} />
        ${methods?.length > 0 && html`<button class=${curating ? "selected" : ""} aria-pressed=${curating} onClick=${() => (curating ? setCurating(false) : curate())}
          title="The names of all the library's models as a table of their parts: edit them, several at once, and see how the lists will read them">Curate names</button>`}
        <${Popover} label="About the methods library" text="Impact models of your own, kept by the app (in data/methods), not by a project: copy models of a project to edit their factors, make one, or import CSV files of factors. Building a database (Build and open, Rebuild and open) offers them next to the project's, under the source 'library' (or 'library/<source>'), and Manage methods in the Methods panel adds them to a project. Their factors are found in the project of the build by flow (database and code), else by code, else by name and compartments, else through the mapping files chosen. The folders are the parts of their names." />
      </div>
      ${!curating && html`<${CoverageBar} ...${bar} coverage=${coverage} />`}
      ${form && !["duplicate", "delete"].includes(form.kind) && html`<${LibraryForm} key=${form.kind} form=${form} ...${props} />`}
      ${!methods ? html`<${EmptyState} busy>Reading the methods library…<//>` : curating ? html`
        <${CurateNames} methods=${methods} onClose=${() => setCurating(false)} onApplied=${onChanged} />` : !methods.length ? !form && html`
        <p class="muted">No model yet: <button class="link" onClick=${() => show("copy")}>copy models of a project</button>,
          <button class="link" onClick=${() => show("new")}>make one</button> or <button class="link" onClick=${() => show("import")}>import CSV files</button>.</p>` : html`
        <${FolderTree} items=${methods} pathOf=${libraryPath} itemKey=${(m) => m.id} openKey="libraryFolders" columns=${columns}
          match=${(m) => `${m.source} ${m.name.join(" ")} ${m.unit}`} below=${below} folderBelow=${folderBelow} onUse=${edit}
          tip=${(m) => [m.model_name.join(" | "), origin(m)].filter(Boolean).join("\n")} hint="Double-click or Enter: edit it (its name, unit and factors)" />`}
    </div>`;
}

// A model of a project in the folders, as the method lists group it
const projectPath = (m) => [familyKey(m), ...methodPath(m).rest.slice(1)];

// *In projects*: every impact model of the projects, in folders, and those copied to the library
function ProjectsPanel({ folder, projects, files, target, mappings, bar, inventory, stamp, onChanged, onLibrary }) {
  const [only, setOnly] = useState("");  // a project
  const [missing, setMissing] = useState(false);  // those not in the library only
  const [detail, setDetail] = useState(null);
  const [report, setReport] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const stopped = useRef(false);
  const items = useMemo(() => (inventory?.models || []).filter((m) => (!only || m.projects.includes(only)) && (!missing || !m.library.length)),
    [inventory, only, missing]);
  const keyOf = (m) => methodKey(m.name);
  // Thousands of models (all the releases of all the projects) are counted as their folders are opened
  const [visible, setVisible] = useState([]);
  const lazy = items.length > COVERAGE_ALL;
  const refs = (lazy ? visible : items).map((m) => ({ key: keyOf(m), ref: { method: m.name, from: m.projects } }));
  const coverage = useCoverage(folder, target, mappings, refs, stamp);
  // The project a model is copied from: the one filtered on, else that of the database chosen, else the first with it
  const sourceOf = (m) => [only, target?.project].find((p) => p && m.projects.includes(p)) || m.projects[0];
  // Copies of ``wanted`` ([{ project, method }]) a few at a time, project by project
  const copy = async (wanted, extra = {}) => {
    const out = { added: [], skipped: [] };
    stopped.current = false; setError(null);
    const by = new Map();
    wanted.forEach((w) => by.set(w.project, [...(by.get(w.project) || []), w.method]));
    let done = 0;
    try {
      for (const [project, names] of by) {
        for (let k = 0; k < names.length && !stopped.current; k += COPY_CHUNK) {
          setProgress({ done, total: wanted.length });
          const part = names.slice(k, k + COPY_CHUNK);
          const r = await serverRequest(`${LIBRARY_API}/copy`, { folder, project, methods: part, ...extra });
          out.added.push(...r.added); out.skipped.push(...r.skipped.map((s) => ({ ...s, project })));
          done += part.length;
        }
      }
    } catch (err) { setError(err.message); }
    setProgress(null);
    onChanged();
    return out;
  };
  const copyModels = (models) => copy(models.map((m) => ({ project: sourceOf(m), method: m.name })))
    .then((r) => setReport({ kind: "copy", body: {}, added: r.added, skipped: r.skipped, unmatched: [], stopped: stopped.current }));
  const rename = (suffix) => {
    const taken = report.skipped.filter((s) => s.taken);
    return copy(taken.map((s) => ({ project: s.project, method: s.method })), { on_conflict: "rename", suffix })
      .then((r) => setReport({ ...report, added: [...report.added, ...r.added], skipped: [...report.skipped.filter((s) => !s.taken), ...r.skipped] }));
  };
  const stop = () => { stopped.current = true; };
  const names = (inventory?.projects || []).filter((p) => p.methods).map((p) => p.name);
  const columns = [
    { key: "projects", label: "Projects", width: 170, title: "The projects that have the model; in bold, those whose built databases use it",
      cell: (m) => html`<span class="small project-names" title=${m.projects.map((p) => (m.built.includes(p) ? `${p} (used by a built database)` : p)).join(", ")}>
        ${m.projects.map((p, i) => html`<span key=${p} class=${m.built.includes(p) ? "built" : "muted"}>${i ? ", " : ""}${p}</span>`)}</span>` },
    { key: "library", label: "In library", width: 74, cell: (m) => (m.library.length ? html`<button class="link" title="Copied to the library (or one of its name is there): edit it"
      onClick=${(e) => { e.stopPropagation(); onLibrary({ edit: m.library[0] }); }}>✓</button>` : ""),
      folder: (node) => { const n = node.items.filter((m) => m.library.length).length; return n ? html`<span class="muted small">${count(n)}</span>` : ""; } },
    { key: "unit", label: "Unit", kind: "unit", width: 78, cell: (m) => (m.unit ? unit(m.unit) : "") },
    ...(target ? coverageColumns(coverage.values, keyOf, (m) => setDetail(detail === keyOf(m) ? null : keyOf(m))) : []),
    { key: "actions", label: "", kind: "actions", width: 96,
      cell: (m) => html`<button disabled=${!!progress} title=${`An editable copy in the library, from ${sourceOf(m)}`}
        onClick=${(e) => { e.stopPropagation(); copyModels([m]); }} onDblClick=${(e) => e.stopPropagation()}>Copy</button>`,
      folder: (node) => { const left = node.items.filter((m) => !m.library.length); return left.length ? html`
        <button disabled=${!!progress} title=${`Editable copies in the library of the ${count(left.length)} models of this folder that are not there`}
          onClick=${(e) => { e.stopPropagation(); copyModels(left); }} onDblClick=${(e) => e.stopPropagation()}>Copy ${count(left.length)}</button>` : ""; } },
  ];
  return html`
    <div class="library-panel">
      <div class="row library-bar">
        <span class="menu-field"><span class="view-group-label">Project</span>
          <${MenuSelect} label="Project" value=${only} onChange=${setOnly} options=${[{ value: "", label: "all projects" }, ...names.map((n) => ({ value: n, label: n }))]} /></span>
        <label class="check"><input type="checkbox" checked=${missing} onChange=${(e) => setMissing(e.target.checked)} /> Not in the library only</label>
        <${Popover} label="About the models of the projects" text="Every impact model of the Brightway projects of the data folder chosen in Projects, once by name, in folders as the method lists group them. Brightway keeps methods in each project: copy them to the library to curate their names, edit their factors and use them in databases of other projects." />
      </div>
      <${CoverageBar} ...${bar} coverage=${coverage} />
      ${target && lazy && html`<p class="muted small library-note">${count(items.length)} models: their coverage is counted as their folders are opened (choose a project to count all of its models).</p>`}
      ${error && html`<div class="error">${error}</div>`}
      ${progress && html`<${CopyProgress} progress=${progress} onStop=${stop} />`}
      ${report && html`<${AddReport} report=${report} busy=${!!progress} progress=${progress} onStop=${stop} error=${null} onRename=${rename}
        onEdit=${(m) => onLibrary({ edit: m.id })} onCurate=${() => onLibrary({ curate: true })} onClose=${() => setReport(null)} />`}
      ${!inventory ? !error && html`<${EmptyState} busy>Reading the impact methods of the projects…<//>` : html`
        <${FolderTree} items=${items} pathOf=${projectPath} itemKey=${keyOf} openKey="inventoryFolders" columns=${columns} onVisible=${setVisible}
          match=${(m) => `${m.name.join(" ")} ${m.unit} ${m.projects.join(" ")}`} tip=${(m) => m.name.join(" | ")} hint=""
          empty=${missing ? "Every model is in the library." : "No impact method in the projects of this folder."}
          below=${(m) => detail === keyOf(m) && target && formRow(`cover:${keyOf(m)}`, columns, html`<${CoverageDetail} folder=${folder} target=${target} mappings=${mappings}
            reference=${{ method: m.name, from: m.projects }} name=${m.name.join(" | ")} onClose=${() => setDetail(null)} />`)} />`}
    </div>`;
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
