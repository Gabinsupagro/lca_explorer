// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Mapping files (glossary 4.4): the panel of *Settings › Methods library* (`MappingFiles`) and the menu that chooses them
// (`MappingMenu`, `useMappingFiles`).
import { useEffect, useState } from "preact/hooks";
import { html } from "./html.js";
import { serverRequest } from "./api.js";
import { count, plural } from "./format.js";
import { GearIcon } from "./icons.js";
import { EmptyState, Popover } from "./overlays.js";
import { MenuButton } from "./menus.js";
import { ListView } from "./list.js";
import { PathInput } from "./projects.js";

export {
  MappingFiles, MappingMenu, useMappingFiles
};

const MAPPINGS_API = "/api/library/mappings";
const ABOUT_MAPPINGS = "A mapping file says which elementary flows are the same substance written two ways, so that a library model finds its flows in a database whose biosphere has other ones. The factors first take the flows they find by themselves (by key, code, or name and compartments); the mapping files then give factors to the flows left without one. They never add to a flow that has a factor. It is read both ways: the file that migrates a database from ecoinvent 3.9.1 to 3.12 also applies a 3.12 model to a 3.9.1 database. Choose them when building a database (Build and open), adding impact models, importing CSV factors or looking at coverage.";
const ABOUT_FILES = "A CSV file with a header row: source name, source compartment, source subcompartment, source unit, source database, source code, the same with target, and conversion factor (target units in one source unit). A side needs a code or a name. 'Export unmatched flows' under a model's coverage gives such a file with the targets to fill. Or a randonneur datapackage (JSON): its replace, update and disaggregate entries.";

// The mapping files of the app, read again when ``stamp`` changes: [list or null, read again]
function useMappingFiles(stamp) {
  const [files, setFiles] = useState(null);
  const read = () => serverRequest(MAPPINGS_API).then(setFiles).catch(() => setFiles([]));
  useEffect(() => { read(); }, [stamp]);
  return [files, read];
}

// The mapping files that help find flows, ticked in a menu (it stays open). ``files``: those of the app; ``chosen``:
// ids; ``onManage``: opens Settings at them
function MappingMenu({ files, chosen, setChosen, onManage }) {
  const used = (files || []).filter((f) => chosen.includes(f.id));
  const label = !used.length ? "none" : used.length === 1 ? used[0].name : `${used.length} chosen`;
  const items = [
    ...(files || []).map((f) => ({ key: f.id, label: f.name, checked: chosen.includes(f.id), keep: true,
      title: [f.source && f.target ? `${f.source} → ${f.target}` : "", plural(f.rules, "correspondence")].filter(Boolean).join(" · "),
      run: () => setChosen(chosen.includes(f.id) ? chosen.filter((i) => i !== f.id) : [...chosen, f.id]) })),
    ...(files && !files.length ? [{ heading: "No mapping file yet" }] : []),
    ...(onManage ? [{ separator: true }, { key: "manage", label: "Manage mapping files…", title: "Settings › Methods library › Mapping files: import one", run: onManage }] : []),
  ];
  return html`<span class="mapping-menu"><span class="view-group-label">Mapping files</span>
    <${MenuButton} className="menu-select" title=${`Mapping files that help models find their flows${used.length ? `: ${used.map((f) => f.name).join(", ")}` : ""}`}
      menuLabel="Mapping files" label=${html`<span class="menu-select-value">${label}</span><span class="menu-caret" aria-hidden="true">▾</span>`} items=${items} />
    <${Popover} label="About mapping files" text=${ABOUT_MAPPINGS} /></span>`;
}

// The form that imports a mapping file: a file (CSV or JSON), or one of randonneur_data's correspondences
function ImportMapping({ kind, onDone, onCancel }) {
  const [path, setPath] = useState("");
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [labels, setLabels] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { if (kind === "randonneur") serverRequest(`${MAPPINGS_API}/randonneur`).then(setLabels).catch((e) => setError(e.message)); }, []);
  const submit = (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    serverRequest(`${MAPPINGS_API}/import`, kind === "randonneur" ? { randonneur: label, name } : { path, name })
      .then(onDone).catch((err) => setError(err.message)).finally(() => setBusy(false));
  };
  return html`
    <form class="project-form" onSubmit=${submit}>
      <h4>${kind === "randonneur" ? "Add a correspondence of randonneur_data" : "Import a mapping file"}
        ${kind === "file" && html` <${Popover} label="About the files" text=${ABOUT_FILES} />`}</h4>
      ${kind === "file" ? html`<label>CSV or randonneur JSON file
          <${PathInput} value=${path} onChange=${setPath} accept=".csv,.CSV,.json,.txt" placeholder="Path of the file" /></label>`
        : !labels ? !error && html`<${EmptyState} busy>Reading randonneur_data…<//>` : !labels.length ? html`<p class="muted small">randonneur_data is not installed in the Python environment running the app.</p>` : html`
          <label>Between two biospheres
            <select value=${label} onChange=${(e) => setLabel(e.target.value)}>
              <option value="">Choose a correspondence…</option>
              ${labels.map((a) => html`<option value=${a.name}>${a.source} → ${a.target}  (${a.name})</option>`)}
            </select></label>`}
      <label>Name <input value=${name} onInput=${(e) => setName(e.target.value)} placeholder=${kind === "file" ? "That of the file" : "That of the correspondence"} /></label>
      ${error && html`<div class="error">${error}</div>`}
      <div class="form-actions">
        <button type="submit" class="primary" disabled=${busy || (kind === "file" ? !path : !label)}>${busy ? "…" : "Import"}</button>
        <button type="button" onClick=${onCancel}>Cancel</button>
      </div>
    </form>`;
}

const sideText = (s) => [s.name || s.code, (s.categories || []).join(", "), s.unit].filter(Boolean).join(" · ");

// Under a mapping file: its rules, its new name, or the confirmation of its deletion
function MappingDetail({ file, kind, onDone, onCancel }) {
  const [rules, setRules] = useState(null);
  const [name, setName] = useState(file.name);
  const [error, setError] = useState(null);
  useEffect(() => { if (kind === "rules") serverRequest(`${MAPPINGS_API}/${file.id}`).then((m) => setRules(m.first)).catch((e) => setError(e.message)); }, [kind, file.id]);
  const send = (url, body) => serverRequest(url, body).then(onDone).catch((e) => setError(e.message));
  if (kind === "delete") return html`
    <div class="project-form danger">
      <p><b>Delete ${file.name}?</b> Databases built with it are shown as to rebuild. It cannot be undone (export it first to keep a copy).</p>
      ${error && html`<div class="error">${error}</div>`}
      <div class="form-actions"><button class="danger" onClick=${() => send(`${MAPPINGS_API}/${file.id}/delete`, {})}>Delete mapping file</button>
        <button onClick=${onCancel}>Cancel</button></div>
    </div>`;
  if (kind === "rename") return html`
    <form class="project-form" onSubmit=${(e) => { e.preventDefault(); send(`${MAPPINGS_API}/${file.id}`, { name }); }}>
      <label>Name <input value=${name} onInput=${(e) => setName(e.target.value)} autofocus /></label>
      ${error && html`<div class="error">${error}</div>`}
      <div class="form-actions"><button type="submit" class="primary" disabled=${!name.trim()}>Rename</button><button type="button" onClick=${onCancel}>Cancel</button></div>
    </form>`;
  return html`
    <div class="project-form">
      ${file.description && html`<p class="muted small">${file.description}</p>`}
      ${error && html`<div class="error">${error}</div>`}
      ${!rules ? !error && html`<${EmptyState} busy>Reading the correspondences…<//>` : html`
        <div class="unlinked-list"><table class="load-table">
          <tr><th>Source</th><th>Target</th><th class="num">Conversion</th></tr>
          ${rules.map((r, i) => html`<tr key=${i}><td title=${r.source.code}>${sideText(r.source)}</td><td title=${r.target.code}>${sideText(r.target)}</td><td class="num">${r.factor ?? ""}</td></tr>`)}
        </table>${file.rules > rules.length && html`<p class="muted small">and ${count(file.rules - rules.length)} more (Export CSV for all)</p>`}</div>`}
    </div>`;
}

// The mapping files of the app: imported, looked at, renamed, exported, deleted
function MappingFiles({ files, onChanged }) {
  const [adding, setAdding] = useState(null);  // "file" or "randonneur": the import form open
  const [detail, setDetail] = useState(null);  // { id, kind }
  const [made, setMade] = useState(null);  // the file just imported
  const done = () => { setDetail(null); onChanged(); };
  const show = (f, kind) => setDetail(detail?.id === f.id && detail.kind === kind ? null : { id: f.id, kind });
  const saveCsv = (f) => { const a = document.createElement("a"); a.href = `${MAPPINGS_API}/${f.id}/csv`; a.download = ""; a.click(); };
  return html`
    <div class="mapping-files">
      <div class="row library-bar">
        <button onClick=${() => setAdding("file")}>Import a file…</button>
        <button onClick=${() => setAdding("randonneur")} title="The correspondences between biospheres of ecoinvent releases and others, shipped with randonneur_data">From randonneur_data…</button>
        <${Popover} label="About mapping files" text=${ABOUT_MAPPINGS} />
      </div>
      ${adding && html`<${ImportMapping} key=${adding} kind=${adding} onCancel=${() => setAdding(null)}
        onDone=${(m) => { setAdding(null); setMade(m); onChanged(); }} />`}
      ${made && html`<p class="muted small">${made.name}: ${plural(made.rules, "correspondence")} imported${made.left_out ? `, ${plural(made.left_out, "row")} without a flow on both sides left out` : ""}.
        <button class="link" onClick=${() => setMade(null)}>Dismiss</button></p>`}
      ${!files ? html`<${EmptyState} busy>Reading the mapping files…<//>` : !files.length ? !adding && html`
        <p class="muted">No mapping file yet. <button class="link" onClick=${() => setAdding("randonneur")}>Add a correspondence of randonneur_data</button> or
          <button class="link" onClick=${() => setAdding("file")}>import a file</button>.</p>` : html`
        <${ListView} columnsKey="mappingColumns" className="mapping-list" noun="mapping file" rows=${files} rowKey=${(f) => f.id}
          onUse=${(f) => show(f, "rules")} hint="Double-click or Enter: its correspondences"
          below=${(f) => detail?.id === f.id && html`<tr class="form-row" key=${`d:${f.id}`}><td colspan="4">
            <${MappingDetail} key=${detail.kind} file=${f} kind=${detail.kind} onDone=${done} onCancel=${() => setDetail(null)} /></td></tr>`}
          columns=${[
            { key: "name", label: "Mapping file", value: (f) => f.name, tip: (f) => f.description || f.name },
            { key: "between", label: "From → to", kind: "text", width: 220, value: (f) => (f.source || f.target ? `${f.source} → ${f.target}` : "") },
            { key: "rules", label: "Correspondences", kind: "num", format: count, width: 96, value: (f) => f.rules },
            { key: "actions", label: "", kind: "actions", sort: false, width: 40, value: () => "", cell: (f) => html`
              <${MenuButton} label=${html`<${GearIcon} />`} className="gear-btn" title="Options of this mapping file" items=${[
                { label: "Correspondences", run: () => show(f, "rules") },
                { label: "Rename…", run: () => show(f, "rename") },
                { label: "Export CSV", run: () => saveCsv(f) },
                { label: "Delete…", danger: true, run: () => show(f, "delete") }]} />` },
          ]} />`}
    </div>`;
}
