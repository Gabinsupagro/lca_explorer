// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The *Projects* dialog and the project selector: projects, their resources by type (processes, flows, impact methods), imports, builds.
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { goTo, openProject, PROJECT, serverRequest } from "./api.js";
import { count, elapsed, plural } from "./format.js";
import { loadPreference, savePreference } from "./prefs.js";
import { BiosphereIcon, FilterIcon, GearIcon, LockIcon, ModelIcon, PlusIcon, ProcessIcon, ProjectIcon, RefreshIcon, StorageIcon } from "./icons.js";
import { EmptyState, Modal, Popover } from "./overlays.js";
import { MenuButton, MenuSelect } from "./menus.js";
import { ListColumnsContext, ListView } from "./list.js";
import { ImpactModelList, LibraryCoverage, methodKey } from "./picks.js";
import { DatabaseGraph, isBiosphere } from "./database-graph.js";
import { StorageDialog } from "./storage.js";
import { MappingMenu } from "./mapping-files.js";
import { SETTINGS } from "./state.js";
import { familyKey, methodLabel, methodPath } from "./names.js";

export {
  PathInput, ProjectSelector, ProjectsDialog, takeModelToOpen, uploadFile
};

// What the app last listed of each Brightway data folder (and of /api/sources), shown at once when it is asked again
// while it is read again (the server keeps the projects too: reading them takes seconds)
const projectsCache = { sources: null, folders: {} };

// A project lists its resources by type, each in a subsection: *Processes* (its technosphere databases: all but its
// biosphere ones, ``isBiosphere``), *Flows* (its biosphere databases), *Impact methods* (its impact models, by method)
const technosphereOf = (p) => p.databases.filter((d) => !isBiosphere(d));
const biosphereOf = (p) => p.databases.filter(isBiosphere);
// The key of a subsection of a project: its type, or an impact method under *Impact methods*
const partKey = (...parts) => parts.join("\u001f");
// A subsection folded until the user says otherwise: all but *Processes*
const foldedPart = (key) => { const [, part, method] = key.split("\u001f"); return part !== "processes" || method !== undefined; };

// An impact model asked for in a project the page goes to (*Impact methods*): kept for that page, which takes it once
const MODEL_TO_OPEN = "lca_viewer.modelToOpen";
const keepModelToOpen = (key, name) => {
  try { sessionStorage.setItem(MODEL_TO_OPEN, JSON.stringify({ key, name })); } catch { /* storage unavailable */ }
};
function takeModelToOpen() {
  try {
    const kept = JSON.parse(sessionStorage.getItem(MODEL_TO_OPEN));
    if (!kept || kept.key !== PROJECT) return null;
    sessionStorage.removeItem(MODEL_TO_OPEN);
    return kept.name;
  } catch { return null; }
}

// Why a project cannot be opened (greyed out), or null
const unopenable = (p) => (!p.twofive ? "A Brightway 2 project: upgrade it to Brightway 2.5 (Activity Browser 3) to open it"
  : !p.databases.some((d) => d.processes) ? "No database with processes yet: add one in Browse projects…"
  : !p.methods ? "No impact method yet: add some first (Browse projects…, Add database, Brightway repository)" : null);

// The project selector (the foot of the left sidebar, as Obsidian's vault switcher): the name of the project open, a
// click lists the projects of its Brightway data folder, all of them, then what else is open (models made from files,
// projects of other folders). A project open is switched to (the page reloads on it); another one is opened, or built
// first, in the Projects dialog (``onProjects({ folder, project })``). Its last line, after a separator, opens that
// dialog (``onProjects()``). ``compact``: its icon alone, the name in its tooltip (the left sidebar's panel hidden). Its
// menu opens upward when there is no room below. ``loaded``: what the server has open (/api/loaded).
function ProjectSelector({ loaded, compact = false, onProjects }) {
  const open = loaded?.find((d) => d.key === PROJECT);
  const folder = open?.brightway?.folder || loadPreference("brightwayFolder", "");
  const [listing, setListing] = useState(() => projectsCache.folders[folder] || null);
  useEffect(() => {
    let live = true;
    (folder ? Promise.resolve(folder) : serverRequest("/api/sources").then((s) => s.brightway[0]?.path))
      .then((path) => path && serverRequest(`/api/brightway?folder=${encodeURIComponent(path)}`))
      .then((r) => { if (!r) return; projectsCache.folders[folder || r.folder] = r; if (live) setListing(r); })
      .catch(() => { /* no Brightway folder: what is open is listed */ });
    return () => { live = false; };
  }, [folder, loaded]);
  if (!open) return null;
  const projects = [...(listing?.projects || [])].sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
    const shown = loaded.find((d) => d.brightway?.folder === listing.folder && d.brightway.project === p.name);
    const why = !shown && unopenable(p);
    return { value: shown?.key ?? `project:${p.name}`, label: p.name, disabled: !!why,
      title: why || (shown ? "Open: switch to it" : p.model?.outdated || (p.model ? "Open it" : "Build it, then open it")),
      hint: why ? "" : shown ? (shown.outdated ? "outdated" : "") : !p.model ? "not built" : p.model.outdated ? "outdated" : "" };
  });
  const listed = new Set(projects.map((o) => o.value));
  const options = [...projects, ...loaded.filter((d) => !listed.has(d.key)).map((d) => ({ value: d.key, label: d.title }))];
  const choose = (value) => (value.startsWith("project:") ? onProjects({ folder: listing.folder, project: value.slice(8) }) : openProject(value));
  const shown = compact ? html`<${ProjectIcon} />` : undefined;
  return html`<${MenuSelect} className=${`project ${compact ? "compact" : ""}`} label="Project" display=${shown}
    title=${`${compact ? `${open.title}. ` : ""}The project open: choose another one, or browse the projects`}
    value=${PROJECT} options=${options} onChange=${choose}
    extra=${[{ separator: true }, { key: "browse", label: "Browse projects…",
      title: "Projects: open, build, add, rename, copy or delete projects and their databases", run: () => onProjects() }]} />`;
}

// A file chosen in the page, sent to the server (data/uploads) for an import: resolves to its path there
function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/upload?name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve(JSON.parse(xhr.responseText).path) : reject(new Error(xhr.responseText)));
    xhr.onerror = () => reject(new Error("The upload failed"));
    xhr.send(file);
  });
}

// A path on the server's computer: typed or pasted, or a file chosen here and uploaded
function PathInput({ value, onChange, accept, placeholder }) {
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const input = useRef(null);
  function choose(e) {
    const file = e.target.files[0];
    if (!file) return;
    setError(null);
    setProgress(0);
    uploadFile(file, setProgress).then((path) => { setProgress(null); onChange(path); })
      .catch((err) => { setProgress(null); setError(err.message); });
  }
  return html`
    <div class="path-input">
      <input value=${value} placeholder=${placeholder} onInput=${(e) => onChange(e.target.value.trim().replace(/^["']|["']$/g, ""))} />
      <input type="file" ref=${input} accept=${accept} style="display:none" onChange=${choose} />
      <button type="button" disabled=${progress !== null} onClick=${() => input.current.click()}
        title="Choose the file here: it is copied to the app's data folder for the import, then deleted">
        ${progress !== null ? `Uploading ${Math.round(progress * 100)} %` : "Choose file…"}</button>
    </div>
    ${error && html`<div class="error">${error}</div>`}`;
}

const ECOSPOLD_NAME = (path) => {
  // "ecoinvent 3.9.1_cutoff_ecoSpold02.7z" -> "ecoinvent-3.9.1-cutoff"
  const name = path.split(/[\\/]/).filter(Boolean).pop() || "";
  const version = name.match(/\d+\.\d+(\.\d+)?/)?.[0];
  const model = ["cutoff", "apos", "consequential", "en15804"].find((m) => name.toLowerCase().replace(/[-_ ]/g, "").includes(m));
  return version ? `ecoinvent-${version}${model ? `-${model}` : ""}` : name.replace(/\.(7z|csv)$/i, "");
};

// An ecoinvent release downloaded with the user's account, into the project. The password goes
// to the server once (checked with ecoinvent, then kept in the system's credential store, or in
// the server's memory only); the page only ever gets the user name back. ``biosphere``: a
// database of the project to link to, or null for the release's own biosphere and methods.
function EcoinventForm({ folder, project, existing, biosphere, unlinked, onJob, actions, head }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [checking, setChecking] = useState(false);
  const [versions, setVersions] = useState(null);
  const [version, setVersion] = useState("");
  const [models, setModels] = useState(null);
  const [model, setModel] = useState("cutoff");
  useEffect(() => { serverRequest("/api/ecoinvent").then(setStatus).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    if (!status?.username || versions) return;
    serverRequest("/api/ecoinvent/releases").then((r) => { setVersions(r.versions); setVersion(r.versions[0] || ""); })
      .catch((e) => setError(e.message));
  }, [status?.username]);
  useEffect(() => {
    setModels(null);
    if (!version) return;
    serverRequest(`/api/ecoinvent/releases?version=${encodeURIComponent(version)}`)
      .then((r) => { setModels(r.system_models); if (!r.system_models.includes(model)) setModel(r.system_models[0]); })
      .catch((e) => setError(e.message));
  }, [version]);

  function login(e) {
    e.preventDefault();
    setChecking(true);
    setError(null);
    serverRequest("/api/ecoinvent/login", { username, password, remember }).then((r) => {
      setPassword("");
      setVersions(r.versions);
      setVersion(r.versions[0] || "");
      setStatus(r);
    }).catch((err) => setError(err.message)).finally(() => setChecking(false));
  }
  const logout = () => serverRequest("/api/ecoinvent/logout", {}).then((s) => { setStatus(s); setVersions(null); setVersion(""); })
    .catch((e) => setError(e.message));

  if (!status) return html`${head()}${error ? html`<div class="error">${error}</div>` : html`<${EmptyState} busy>Checking the account…<//>`}`;
  if (!status.installed) return html`
    ${head()}
    <p>The download needs <code>ecoinvent_interface</code> and <code>keyring</code> in the Python environment running
      lca_viewer: run <code>lca_explorer setup</code>, then restart the app.</p>
    ${actions(null)}`;
  if (!status.username) return html`
    ${head(html`<${Popover} text="Your ecoquery.ecoinvent.org account, with a licence for the releases." label="About the account" />`)}
    <form class="source-form" onSubmit=${login}>
      <label>User name <input value=${username} onInput=${(e) => setUsername(e.target.value)} autocomplete="username" autofocus /></label>
      <label>Password <input type="password" value=${password} onInput=${(e) => setPassword(e.target.value)} autocomplete="current-password" /></label>
      <label class="check"><input type="checkbox" checked=${remember} disabled=${!status.store} onChange=${(e) => setRemember(e.target.checked)} />
        ${status.store ? `Remember on this computer, in ${status.store}` : "Remember: no secure credential store on this computer, kept until the app stops"}</label>
      ${error && html`<div class="error">${error}</div>`}
      ${actions(checking ? "Checking with ecoinvent…" : "Log in", checking || (!username.trim() || !password) && "Give your user name and password")}
    </form>`;
  const database = `ecoinvent-${version}-${model}`;
  const taken = version && existing.includes(database);
  return html`
    ${head(html`<${Popover} text=${`Downloads the release (about 1 GB, kept for next time) and imports it as ${version ? database : "ecoinvent-<version>-<model>"} (10 to 20 minutes).`} label="About the download" />`)}
    <form class="source-form" onSubmit=${(e) => { e.preventDefault(); onJob("/api/ecoinvent/import", { folder, project, version, system_model: model, biosphere }); }}>
      <p class="muted small">Account <b>${status.username}</b> ${status.remembered ? `(remembered in ${status.store})` : "(until the app stops)"} ·
        <button type="button" class="link" onClick=${logout}>${status.remembered ? "Forget it" : "Log out"}</button></p>
      <label>Version
        <select value=${version} onChange=${(e) => setVersion(e.target.value)} disabled=${!versions}>
          ${!versions && html`<option>Asking ecoinvent…</option>`}
          ${(versions || []).map((v) => html`<option value=${v}>${v}</option>`)}
        </select></label>
      <label>System model
        <select value=${model} onChange=${(e) => setModel(e.target.value)} disabled=${!models}>
          ${(models || [model]).map((m) => html`<option value=${m}>${m}</option>`)}
        </select></label>
      ${taken && html`<div class="error">${project} already has ${database}.</div>`}
      ${error && html`<div class="error">${error}</div>`}
      ${actions("Download and import", !versions || !models ? "Asking ecoinvent for its releases…" : !version ? "No release for this account"
        : taken || unlinked)}
    </form>`;
}

// The default biosphere and methods for an ecoinvent version named in a file or database name
// ("ecoinvent 3.10.1_cutoff…" -> "3.10"): the same version, else the same major.minor; with 3.9,
// biosphere3 when the project has it already (bundled with Brightway, nothing to download)
function defaultsFor(text, versions, hasBundled) {
  const found = (text || "").match(/\d+\.\d+(\.\d+)?/)?.[0];
  if (!found) return null;
  const minor = (v) => v.split(".").slice(0, 2).join(".");
  if (minor(found) === "3.9" && hasBundled) return "bundled";
  return versions.find((v) => v === found) || versions.find((v) => minor(v) === minor(found)) || null;
}
const defaultsLabel = (v) => (v === "bundled" ? "ecoinvent 3.9, bundled with Brightway (biosphere3, no download)" : `ecoinvent ${v}`);

const DATABASE_SOURCES = [
  { kind: "ecospold2", label: "ecoSpold2", hint: "An ecoinvent release (.7z) or its unpacked folder" },
  { kind: "simapro", label: "SimaPro CSV", hint: "A process export, such as Agribalyse" },
  { kind: "bafu", label: "BAFU", hint: "The Swiss LCI database, from files.brightway.dev" },
  { kind: "ecoinvent", label: "ecoinvent", hint: "Downloaded with your ecoinvent account" },
  { kind: "repository", label: "Brightway repository", hint: "Biosphere and impact methods, from files.brightway.dev" },
  { kind: "project", label: "Another project", hint: "A database of another project, or a copy of one of this project" },
];

// The impact methods a project is built with: one list per project (its cache), those of its previous builds, else the
// family of the default method (EF v3.1 when the project has it). The impacts of each method are computed with the
// build: the fewer, the lighter. ``databases``: those of the project with processes, which the build puts together.
function BuildForm({ form, databases, folder, onJob, actions }) {
  const [listing, setListing] = useState(null);
  const [error, setError] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  const [mappings, setMappings] = useState(null);  // the mapping files chosen; null: those of the project's builds
  const [stamp, setStamp] = useState(0);  // Settings closed: the library and the mapping files may have changed
  const first = useRef(true);
  useEffect(() => {
    const again = () => setStamp((n) => n + 1);
    window.addEventListener("library-changed", again);
    return () => window.removeEventListener("library-changed", again);
  }, []);
  useEffect(() => {
    const q = new URLSearchParams({ folder, project: form.project, ...(mappings ? { mappings: mappings.join(",") } : {}) });
    serverRequest(`/api/brightway/methods?${q}`).then((r) => {
      setListing({ ...r, methods: [...r.methods, ...(r.library || [])] });  // the methods library's after the project's
      // (and the model whose window is asked for, ``form.include``)
      if (first.current) setChosen(new Set([...(r.selected || r.default), ...(form.include ? [form.include] : [])].map(methodKey)));
      first.current = false;
    }).catch((e) => setError(e.message));
  }, [mappings?.join(","), stamp]);
  const names = listing ? listing.methods.filter((m) => chosen.has(methodKey(m.name))).map((m) => m.name) : [];
  const used = mappings ?? listing?.mappings ?? [];
  const submit = (e) => {
    e.preventDefault();
    onJob("/api/load", { brightway: folder, project: form.project, rebuild: !!form.rebuild, methods: names, mappings: used });
  };
  const verb = form.rebuild ? "Rebuild" : "Build";
  return html`
    <form class="project-form" onSubmit=${submit}>
      <h4>${verb} ${form.project}: impact methods <${Popover} label="About the impact methods"
        text="The impacts of the methods ticked are computed with the build, for every process: the fewer, the faster and the lighter (a large database with hundreds of methods takes gigabytes). The project has one list for all its databases: methods unticked are dropped (no computing), methods ticked are computed. More can be added later, in the Methods panel of the open project: only their impacts are computed then. The models of the methods library (Settings › Methods library) follow the project's, under the source 'library'; mapping files help them find the elementary flows of the project." /></h4>
      <p class="muted small">Opened together, and searched together: ${databases.join(", ")}.</p>
      ${error && html`<div class="error">${error}</div>`}
      ${!listing ? !error && html`<${EmptyState} busy>Reading the impact methods of the project…<//>` : html`
        <div class="row">
          <button type="button" onClick=${() => setChosen(new Set(listing.methods.map((m) => methodKey(m.name))))}>All ${listing.methods.length}</button>
          <button type="button" onClick=${() => setChosen(new Set())}>None</button>
          <span class="muted small">${listing.selected ? "Ticked: those of the project's databases built so far" : "Ticked: the family of the default method"}</span>
          <button type="button" class="link" onClick=${() => SETTINGS.open?.("library")} title="Settings › Methods library: add, edit and curate the library's models">Methods library…</button>
        </div>
        <${ImpactModelList} methods=${listing.methods} chosen=${chosen} setChosen=${setChosen} />
        ${listing.library?.length > 0 && html`<div class="row"><${MappingMenu} files=${listing.mapping_files} chosen=${used} setChosen=${setMappings}
          onManage=${() => { savePreference("libraryPanel", "mappings"); SETTINGS.open?.("library"); }} /></div>`}
        <${LibraryCoverage} methods=${listing.methods} chosen=${chosen} biosphere=${listing.biosphere} />`}
      ${actions(`${verb} and open with ${names.length} ${names.length === 1 ? "method" : "methods"}`,
        !listing ? true : !names.length && "Choose at least one impact model")}
    </form>`;
}

function ProjectForm({ form, folder, projects, onJob, onCancel, onForm, busy }) {
  const project = projects?.projects.find((p) => p.name === form.project);
  const flowDbs = (project?.databases || []).filter(isBiosphere).map((d) => d.name);
  const processDbs = (project?.databases || []).filter((d) => d.processes).map((d) => d.name);
  const [name, setName] = useState("");
  const [origin, setOrigin] = useState("empty");  // of a new project: "empty", "remote" or "file" (a backup)
  const [defaults, setDefaults] = useState(!flowDbs.length);  // the default biosphere and impact methods
  const [path, setPath] = useState("");
  const [database, setDatabase] = useState("");
  const [biosphere, setBiosphere] = useState(flowDbs.includes("biosphere3") || !flowDbs.length ? "biosphere3" : flowDbs[0]);
  const [linkTo, setLinkTo] = useState(processDbs.filter((d) => /ecoinvent/i.test(d)).slice(0, 1));
  const [adapters, setAdapters] = useState(null);
  const [chosen, setChosen] = useState(null);  // null: the defaults for linkTo
  const [remote, setRemote] = useState(null);
  const [remoteName, setRemoteName] = useState("BAFU-2025-v2");
  const [confirm, setConfirm] = useState("");
  const [edited, setEdited] = useState({});  // the parts of a name typed over, by position (renaming impact methods)
  const [copyFrom, setCopyFrom] = useState(null);  // a database of a project to copy: "project\ndatabase"
  const [copyName, setCopyName] = useState(null);  // the name of the copy; null: the suggested one
  const [versions, setVersions] = useState(["3.12", "3.11", "3.10", "3.9.1", "3.8"]);  // until the server answers
  const [version, setVersion] = useState(null);  // of the default biosphere and methods; null: the detected one
  const source = form.kind === "add" ? form.source : null;
  useEffect(() => {
    if (source === "ecospold2" || source === "simapro" || source === "repository") serverRequest("/api/brightway/defaults").then((r) => setVersions(r.versions)).catch(() => {});
  }, [source]);
  useEffect(() => { if (path && !database) setDatabase(ECOSPOLD_NAME(path)); }, [path]);
  useEffect(() => {
    if (source === "simapro") {
      serverRequest(`/api/adapters?${linkTo.map((d) => `link_to=${encodeURIComponent(d)}`).join("&")}`).then(setAdapters).catch(() => setAdapters({ adapters: [], default: [] }));
    }
  }, [source, linkTo.join("|")]);
  useEffect(() => { if (origin === "remote" && !remote) serverRequest("/api/brightway/remote").then(setRemote).catch(() => setRemote([])); }, [origin]);
  const migrations = chosen ?? adapters?.default ?? [];
  // Adapter files of the user's (randonneur datapackages, JSON), added next to randonneur_data's: { name, path, transformations }
  const [custom, setCustom] = useState([]);
  const [customPath, setCustomPath] = useState("");
  const [customError, setCustomError] = useState(null);
  const [customReading, setCustomReading] = useState(false);
  const addCustom = () => {
    setCustomReading(true);
    serverRequest(`/api/adapter-file?path=${encodeURIComponent(customPath)}`)
      .then((found) => { setCustom((list) => (list.some((c) => c.path === found.path) ? list : [...list, found])); setCustomPath(""); setCustomError(null); })
      .catch((e) => setCustomError(e.message)).finally(() => setCustomReading(false));
  };
  const adapterList = [...migrations, ...custom.map((c) => c.path)];  // what the import applies, in this order
  const toggle = (list, item) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  const submit = (url, body) => (e) => { e.preventDefault(); onJob(url, body); };
  // The buttons of a form; ``disabled``: false, or why the button is greyed out (true: no reason
  // to show, the form says it already)
  const actions = (label, disabled, danger) => html`
    <div class="form-actions">
      ${label && html`<button type="submit" class=${danger ? "danger" : "primary"} disabled=${!!disabled || busy}>${label}</button>`}
      <button type="button" onClick=${onCancel}>Cancel</button>
      ${label && (busy ? html`<span class="muted small">Wait for the job under way to end</span>`
        : typeof disabled === "string" && html`<span class="muted small">${disabled}</span>`)}
    </div>`;

  if (form.kind === "new") return html`
    <form class="project-form" onSubmit=${origin === "empty" ? submit("/api/brightway/projects", { folder, name: name.trim() })
      : submit("/api/brightway/restore", origin === "remote" ? { folder, remote: remoteName, name: name.trim() || null }
        : { folder, file: path, name: name.trim() || null })}>
      <h4>New Brightway project</h4>
      <label>Name <input value=${name} onInput=${(e) => setName(e.target.value)} autofocus
        placeholder=${origin === "empty" ? "Name" : "Name in the backup"} /></label>
      <fieldset>
        <legend>Start from</legend>
        <label class="check"><input type="radio" checked=${origin === "empty"} onChange=${() => setOrigin("empty")} />
          An empty project, to add databases to: ecoSpold2, SimaPro CSV, or ecoinvent with your account</label>
        <label class="check"><input type="radio" checked=${origin === "remote"} onChange=${() => setOrigin("remote")} />
          A Brightway backup from files.brightway.dev</label>
        ${origin === "remote" && html`
          <select value=${remoteName} onChange=${(e) => setRemoteName(e.target.value)} aria-label="Project to download">
            ${(remote || [{ name: "BAFU-2025-v2" }]).map((r) => html`<option value=${r.name}>${r.name}${r.name.startsWith("BAFU") ? " — Swiss LCI database (BAFU/UVEK)" : ""}</option>`)}
          </select>`}
        <label class="check"><input type="radio" checked=${origin === "file"} onChange=${() => setOrigin("file")} />
          A Brightway backup file (.tar.gz) you downloaded or made</label>
        ${origin === "file" && html`<${PathInput} value=${path} onChange=${setPath} accept=".gz,.tar.gz" placeholder="Path of the .tar.gz file" />`}
      </fieldset>
      ${actions(origin === "remote" ? "Download and create" : "Create project", origin === "empty" ? !name.trim() && "Give the project a name"
        : origin === "file" && !path && "Give the backup file")}
    </form>`;

  if (form.kind === "add") {
    const hasBundled = flowDbs.includes("biosphere3") && project?.methods > 0;
    const detectedFrom = source === "ecospold2" ? database || path : linkTo.find((d) => defaultsFor(d, versions, hasBundled));
    const detected = defaultsFor(detectedFrom, versions, hasBundled);
    const chosenVersion = version ?? detected ?? "";
    const already = chosenVersion === "bundled" ? hasBundled : flowDbs.includes(`ecoinvent-${chosenVersion}-biosphere`);
    // A biosphere for the elementary flows to link to (an ecoinvent download brings its own)
    const linked = defaults ? source === "ecoinvent" || !!chosenVersion : flowDbs.length > 0;
    const unlinked = !linked && (defaults ? "Choose the ecoinvent version of the biosphere above" : "Tick the box above to add a biosphere");
    const minor = (v) => (v === "bundled" ? "3.9" : v.split(".").slice(0, 2).join("."));
    const head = (tip = null) => html`
      <h4>Add a database to ${form.project} ${tip}</h4>
      <div class="source-choice" role="radiogroup" aria-label="Source of the database">
        ${DATABASE_SOURCES.map((s) => html`
          <button type="button" role="radio" aria-checked=${source === s.kind} class=${source === s.kind ? "selected" : ""} title=${s.hint}
            onClick=${() => onForm({ kind: "add", project: form.project, source: s.kind, back: form.back })}>
            <b>${s.label}</b></button>`)}
      </div>
      ${source && !["repository", "bafu", "project"].includes(source) && html`
        <label class="check"><input type="checkbox" checked=${defaults} onChange=${(e) => setDefaults(e.target.checked)} />
          <span>Add the default biosphere and impact methods ${source === "ecoinvent"
            && html`<${Popover} text="Those of the release: its elementary flows and impact methods." label="About the defaults" />`}</span></label>
        ${defaults && source !== "ecoinvent" && html`
          <label class="defaults-version">Of
            <select value=${chosenVersion} onChange=${(e) => setVersion(e.target.value)}>
              ${!chosenVersion && html`<option value="">Choose the ecoinvent version…</option>`}
              ${versions.map((v) => html`<option value=${v}>${defaultsLabel(v)}${v === detected ? " (detected)" : ""}</option>`)}
              <option value="bundled">${defaultsLabel("bundled")}${detected === "bundled" ? " (detected)" : ""}</option>
            </select>
            <${Popover} label="About the version" text=${`${!chosenVersion
              ? (source === "ecospold2" ? "Not found in the file name: choose the version of the release."
                : "No ecoinvent background ticked below: choose the ecoinvent version the export was made with.")
              : already ? "Already in this project: nothing to add."
                : chosenVersion === "bundled" ? "A few minutes, once per project."
                  : `ecoinvent's elementary flows and impact methods of ${chosenVersion}, from files.brightway.dev (about 20 MB, 3 minutes), once per project.`}${version === null && detected ? ` Detected from ${source === "ecospold2" ? "the file name" : detectedFrom}.` : ""}`} />
          </label>`}
        ${!defaults && (flowDbs.length ? html`
          <label>Elementary flows from
            <select value=${biosphere} onChange=${(e) => setBiosphere(e.target.value)}>
              ${flowDbs.map((d) => html`<option value=${d}>${d}</option>`)}
            </select></label>`
          : html`<p class="note">This project has no biosphere database yet: tick the box above to add one.</p>`)}`}`;
    if (!source) return html`<div class="project-form">${head()}${actions(null)}</div>`;
    if (source === "project") {
      const choices = (projects?.projects || []).filter((q) => q.twofive).flatMap((q) => q.databases.filter((d) => d.processes)
        .map((d) => ({ key: `${q.name}\n${d.name}`, project: q.name, database: d.name, depends: d.depends || [] })));
      const picked = choices.find((c) => c.key === copyFrom) || choices[0];
      const names = (project?.databases || []).map((d) => d.name);
      const suggestion = picked ? (picked.project === form.project ? `${picked.database} copy` : picked.database) : "";
      const target = (copyName ?? suggestion).trim();
      const missing = picked ? picked.depends.filter((d) => d !== picked.database && !names.includes(d)) : [];
      const taken = names.includes(target);
      return html`
        <div class="project-form">${head(html`<${Popover} text="Its processes and exchanges are copied, linked to the same databases of this project. About a minute for ecoinvent." label="About the copy" />`)}
          <form class="source-form" onSubmit=${submit("/api/brightway/databases/copy", { folder, project: form.project,
            database: picked?.database, new_name: target, from_project: picked?.project })}>
            <label>Database to copy
              <select value=${picked?.key} onChange=${(e) => { setCopyFrom(e.target.value); setCopyName(null); }}>
                ${choices.map((c) => html`<option value=${c.key}>${c.database} · project ${c.project}${c.project === form.project ? " (this one)" : ""}</option>`)}
              </select></label>
            <label>Name of the copy <input value=${copyName ?? suggestion} onInput=${(e) => setCopyName(e.target.value)} /></label>
            ${taken && html`<div class="error">${form.project} already has ${target}.</div>`}
            ${missing.length > 0 && html`<div class="error">${form.project} has no ${missing.join(", ")}, which ${picked.database} links to: add
              ${missing.length === 1 ? "it" : "them"} to this project first (the biosphere and impact methods: <i>Brightway repository</i>).</div>`}
            ${actions("Copy the database", !picked ? "No database to copy" : !target ? "Give the copy a name" : taken || missing.length > 0)}
          </form>
        </div>`;
    }
    if (source === "repository") {
      const repoVersion = version ?? versions[0] ?? "";
      const here = repoVersion === "bundled" ? hasBundled : flowDbs.includes(`ecoinvent-${repoVersion}-biosphere`);
      return html`
        <div class="project-form">${head(html`<${Popover} label="About the repository" text=${`${here ? "Its biosphere is already in this project: only the missing impact methods are added."
              : repoVersion === "bundled" ? "A few minutes, offline."
                : `ecoinvent's elementary flows and impact methods of ${repoVersion}, from files.brightway.dev (about 20 MB, 3 minutes).`} Databases imported afterwards can link to them.`} />`)}
          <form class="source-form" onSubmit=${submit("/api/brightway/defaults/install", { folder, project: form.project, version: repoVersion })}>
            <label>Biosphere and impact methods of
              <select value=${repoVersion} onChange=${(e) => setVersion(e.target.value)}>
                ${versions.map((v) => html`<option value=${v}>${defaultsLabel(v)}</option>`)}
                <option value="bundled">${defaultsLabel("bundled")}</option>
              </select></label>
            ${actions("Add from the repository", !repoVersion ? "Choose a version" : here && repoVersion === "bundled" && "Already in this project")}
          </form>
        </div>`;
    }
    if (source === "bafu") {
      const here = processDbs.includes(remoteName);
      const otherMethods = project?.methods > 0;
      return html`
        <div class="project-form">${head(html`<${Popover} label="About BAFU" text=${here ? `${remoteName} is already in this project.`
              : `${remoteName}: the Swiss LCI database of BAFU/UVEK (11,747 processes), with its elementary flows and the 21 Ecological Scarcity 2021 methods, from files.brightway.dev (about 60 MB).`} />`)}
          <form class="source-form" onSubmit=${submit("/api/brightway/remote/add", { folder, project: form.project, remote: remoteName })}>
            ${!here && otherMethods && html`<p class="note">BAFU has its own elementary flows: the methods already in this project
              score nothing on it, and its methods score nothing on the other databases.</p>`}
            ${actions("Add BAFU", here && `${remoteName} is already in this project`)}
          </form>
        </div>`;
    }
    if (source === "ecoinvent") return html`
      <div class="project-form">
        <${EcoinventForm} head=${head} folder=${folder} project=${form.project} existing=${processDbs} biosphere=${defaults ? null : biosphere}
          unlinked=${unlinked} onJob=${onJob} actions=${actions} />
      </div>`;
    if (source === "ecospold2") return html`
      <div class="project-form">${head(html`<${Popover} text="About 10 minutes for ecoinvent; an archive is unpacked first (2.6 GB, deleted afterwards)." label="About the import" />`)}
        <form class="source-form" onSubmit=${submit("/api/brightway/import", { folder, project: form.project, format: "ecospold2", path, database,
          biosphere, defaults: defaults ? chosenVersion : null })}>
          <label>ecoSpold2 release: the .7z archive, or the folder it was unpacked to
            <${PathInput} value=${path} onChange=${setPath} accept=".7z" placeholder="Path of the .7z or the folder" /></label>
          <label>Database name <input value=${database} onInput=${(e) => setDatabase(e.target.value)} placeholder="Database name" /></label>
          ${defaults && chosenVersion && (database.match(/\d+\.\d+/)?.[0] ?? minor(chosenVersion)) !== minor(chosenVersion) && html`
            <p class="note">The release is not ecoinvent ${minor(chosenVersion)}: with that biosphere, some elementary flows may
              not link and some impact factors may not match.</p>`}
          ${actions("Import", !path ? "Give the release first" : !database.trim() ? "Give the database a name" : unlinked)}
        </form>
      </div>`;
    return html`
      <div class="project-form">${head(html`<${Popover} text="Needs internet access (unit definitions). A large export takes a while: about 15 minutes for Agribalyse with its ecoinvent background." label="About the import" />`)}
        <form class="source-form" onSubmit=${submit("/api/brightway/import", {
          folder, project: form.project, format: "simapro-csv", path, database, biosphere, defaults: defaults ? chosenVersion : null,
          link_to: linkTo, migrations: adapterList,
          unlinked: form.unlinked || "fail" })}>
          <label>SimaPro CSV export (processes)
            <${PathInput} value=${path} onChange=${setPath} accept=".csv,.CSV" placeholder="Path of the CSV" /></label>
          <label>Database name <input value=${database} onInput=${(e) => setDatabase(e.target.value)} placeholder="Database name" /></label>
          <fieldset>
            <legend>Background databases its inputs link to</legend>
            ${processDbs.length ? processDbs.map((d) => html`
              <label class="check"><input type="checkbox" checked=${linkTo.includes(d)} onChange=${() => { setLinkTo(toggle(linkTo, d)); setChosen(null); }} /> ${d}</label>`)
              : html`<p class="muted small">None in this project: inputs from ecoinvent or another database will not link.</p>`}
          </fieldset>
          <details class="adapters" open=${adapterList.length > 0}>
            <summary>Adapters: ${adapterList.length ? [...migrations, ...custom.map((c) => c.name)].join(", ") : "none"}</summary>
            <${Popover} label="About adapters" text="Correspondence files (randonneur_data, PRé's SimaPro to ecoinvent names): they rename the inputs and flows to those of the background database before linking. Those of the databases chosen above are ticked." />
            <div class="adapter-list">
              ${(adapters?.adapters || []).map((a) => html`
                <label class="check" title=${a.description}><input type="checkbox" checked=${migrations.includes(a.name)}
                  onChange=${() => setChosen(toggle(migrations, a.name))} /> ${a.name}
                  <span class="muted small">${a.source} → ${a.target}</span></label>`)}
            </div>
            <h5>Your own adapter</h5>
            <${Popover} label="About your adapter" text="A file of your own in randonneur's format (a JSON datapackage of replace or update transformations with a source and a target). It is applied to the inputs left unlinked, after the others." />
            ${custom.map((c) => html`
              <div class="adapter-file" key=${c.path}>
                <span><b>${c.name}</b> <span class="muted small">${Object.entries(c.transformations).map(([v, n]) => `${n} ${v}`).join(", ") || "nothing to apply"}</span></span>
                <button type="button" class="link" aria-label="Remove" onClick=${() => setCustom(custom.filter((x) => x.path !== c.path))}>×</button>
              </div>`)}
            <div class="adapter-add">
              <${PathInput} value=${customPath} onChange=${(v) => { setCustomPath(v); setCustomError(null); }} accept=".json,application/json"
                placeholder="Path of an adapter file (.json)" />
              <button type="button" disabled=${!customPath || customReading} onClick=${addCustom}>${customReading ? "Reading it…" : "Add this adapter"}</button>
            </div>
            ${customError && html`<div class="error">${customError}</div>`}
          </details>
          <fieldset>
            <legend>If some inputs or flows can't be linked</legend>
            <label class="check"><input type="radio" checked=${form.unlinked !== "drop"} onChange=${() => onForm({ ...form, unlinked: "fail" })} />
              Stop and list them: nothing is written, to fix the links first</label>
            <label class="check"><input type="radio" checked=${form.unlinked === "drop"} onChange=${() => onForm({ ...form, unlinked: "drop" })} />
              Import without them, and list them</label>
          </fieldset>
          ${actions(form.unlinked === "drop" ? "Import without the unlinked exchanges" : "Import",
            !path ? "Give the CSV export first" : !database.trim() ? "Give the database a name" : unlinked)}
        </form>
      </div>`;
  }
  if (form.kind === "build") return html`<${BuildForm} form=${form} databases=${processDbs} folder=${folder} onJob=${onJob} actions=${actions} />`;
  if (form.kind === "renameDb") {
    const users = (project?.databases || []).filter((d) => d.depends.includes(form.database)).map((d) => d.name);
    const taken = (project?.databases || []).some((d) => d.name === name.trim());
    return html`
      <form class="project-form" onSubmit=${submit("/api/brightway/databases/rename", { folder, project: form.project, database: form.database, new_name: name.trim() })}>
        <h4>Rename ${form.database} <${Popover} text="The links inside the database follow its name. The project has to be built again to show it." label="About renaming" /></h4>
        <label>New name <input value=${name} onInput=${(e) => setName(e.target.value)} autofocus placeholder=${form.database} /></label>
        ${users.length > 0 && html`<div class="error">${`${users.join(", ")} ${users.length === 1 ? "links" : "link"} to it: it cannot be renamed while ${users.length === 1 ? "it does" : "they do"}.`}</div>`}
        ${taken && html`<div class="error">${form.project} already has ${name.trim()}.</div>`}
        ${actions("Rename database", !name.trim() || name.trim() === form.database || taken || users.length > 0)}
      </form>`;
  }
  if (form.kind === "renameProject" || form.kind === "copyProject") {
    const rename = form.kind === "renameProject";
    return html`
      <form class="project-form" onSubmit=${submit(`/api/brightway/projects/${rename ? "rename" : "copy"}`, { folder, project: form.project, new_name: name.trim() })}>
        <h4>${rename ? "Rename" : "Copy"} ${form.project} <${Popover} text=${rename ? "A model already built from it stays in the app under the old project name." : "Its databases and impact methods are copied: it can take a while."} label="About this" /></h4>
        <label>${rename ? "New name" : "Name of the copy"} <input value=${name} onInput=${(e) => setName(e.target.value)} autofocus placeholder=${form.project} /></label>
        ${actions(rename ? "Rename project" : "Copy project", !name.trim() || name.trim() === form.project)}
      </form>`;
  }
  if (form.kind === "removeDb") {
    const users = (project?.databases || []).filter((d) => d.depends.includes(form.database)).map((d) => d.name);
    return html`
      <form class="project-form danger" onSubmit=${submit("/api/brightway/databases/delete", { folder, project: form.project, database: form.database })}>
        <h4>Remove ${form.database} from ${form.project}</h4>
        <p>This deletes the database from the project, for Brightway and Activity Browser too. It cannot be undone.
          ${(project?.databases || []).find((d) => d.name === form.database)?.processes ? "The project has to be built again afterwards." : ""}</p>
        ${users.length > 0 && html`<div class="error">${`${users.join(", ")} ${users.length === 1 ? "links" : "link"} to it: remove ${users.length === 1 ? "it" : "them"} first.`}</div>`}
        ${actions("Remove database", users.length > 0, true)}
      </form>`;
  }
  if (form.kind === "renameMethod") {
    // an impact method (all its models) or one impact model: Brightway has none of the former, its name is a part of
    // each model's, after the source when there is one
    const { models, method } = form;
    const at = methodPath({ name: models[0] }).source ? 1 : 0;
    const parts = method ? [models[0][at]] : models[0].slice(at);
    const typed = parts.map((p, i) => edited[i] ?? p);
    const renames = models.map((m) => [m, method ? m.map((p, i) => (i === at ? typed[0].trim() : p))
      : [...m.slice(0, at), ...typed.map((p) => p.trim())]]);
    const labels = ["Impact method", "Category", "Indicator"];
    return html`
      <form class="project-form" onSubmit=${submit("/api/brightway/methods/rename", { folder, project: form.project, renames })}>
        <h4>Rename ${method || models[0].slice(at).join(" | ")} <${Popover} label="About renaming" text="It changes the Brightway project, for Activity Browser too: each impact model is copied under its new name, then the old one deleted. The project has to be built again to show it." /></h4>
        ${typed.map((value, i) => html`<label key=${i}>${method ? "New name" : labels[i] || `Part ${i + 1}`}
          <input value=${value} onInput=${(e) => setEdited({ ...edited, [i]: e.target.value })} autofocus=${i === 0} /></label>`)}
        ${method && html`<p class="muted small">Renames its ${plural(models.length, "impact model")}.</p>`}
        ${actions(method ? "Rename impact method" : "Rename impact model",
          typed.some((p) => !p.trim()) || typed.every((p, i) => p.trim() === parts[i]))}
      </form>`;
  }
  if (form.kind === "removeMethod") {
    const { models, method } = form;
    const named = method || methodLabel({ name: models[0] });
    return html`
      <form class="project-form danger" onSubmit=${submit("/api/brightway/methods/delete", { folder, project: form.project, methods: models })}>
        <h4>Remove ${named} from ${form.project}</h4>
        <p>This deletes ${method ? plural(models.length, "impact model") : "the impact model"} from the project, for Brightway
          and Activity Browser too. It cannot be undone. The project has to be built again afterwards.</p>
        ${actions(method ? "Remove impact method" : "Remove impact model", false, true)}
      </form>`;
  }
  if (form.kind === "graph") return project && html`<${DatabaseGraph} folder=${folder} project=${project} onClose=${onCancel} />`;
  if (form.kind === "delete") return html`
    <form class="project-form danger" onSubmit=${submit("/api/brightway/projects/delete", { folder, project: form.project, confirm })}>
      <h4>Delete the project ${form.project}</h4>
      <p>This deletes the project and its folder (${project?.databases.length || 0} databases), for Brightway and Activity
        Browser too. It cannot be undone. Models already built from it stay in the app.</p>
      <label>Type <b>${form.project}</b> to confirm <input value=${confirm} onInput=${(e) => setConfirm(e.target.value)} /></label>
      ${actions("Delete project", confirm !== form.project, true)}
    </form>`;
  return null;
}

// What a project holds, on its header while folded: an icon and a number each, named in its tooltip
function ProjectContents({ project: p }) {
  if (!p.databases.length && !p.methods) return html`<span class="muted project-contents">empty</span>`;
  const part = (type, Icon, held, noun) => html`<span class=${type} title=${plural(held, noun)} aria-label=${plural(held, noun)}>
    <${Icon} />${count(held)}</span>`;
  return html`<span class="muted project-contents">
    ${part("processes", ProcessIcon, technosphereOf(p).length, "technosphere database")}
    ${part("biosphere", BiosphereIcon, biosphereOf(p).length, "biosphere database")}
    ${part("methods", ModelIcon, p.impact_methods, "impact method")}</span>`;
}

// The title of a subsection of a project: the icon and the name of the type, and how many it holds
function PartLabel({ part, count: held }) {
  const [Icon, name, noun] = part === "processes" ? [ProcessIcon, "Processes", "technosphere database"]
    : part === "flows" ? [BiosphereIcon, "Flows", "biosphere database"] : [ModelIcon, "Impact methods", "impact model"];
  return html`<span class=${`project-part ${part}`}><${Icon} /> ${name} <span class="muted">${plural(held, noun)}</span></span>`;
}

// Under the row of an impact model whose window cannot be shown at once: why, and what opens it. ``shown``: its project
// is the one on screen (``built``: false, its build does not hold the model). ``onOpen(model)``: open (switch to, build)
// the project, then show ``model``'s window (null: the project alone)
function ModelNotice({ project: p, model, shown, busy, onOpen, onClose }) {
  const columns = useContext(ListColumnsContext);
  const open = !!p.model?.key;
  const why = !open && unopenable(p);
  const build = !open && (!p.model || !!p.model.outdated);  // opened by a build, where the model asked for is ticked
  const missing = !build && !model.built;  // not computed by the build the project opens with
  const named = html`<b>${methodLabel(model)}</b>`;
  const verb = open ? "Switch to the project" : !build ? "Open the project" : p.model ? "Rebuild" : "Build";
  const action = build ? `${verb}, open and show it…` : missing ? verb : `${verb} and show it`;
  return html`
    <tr class="section-lead"><td colspan=${columns?.length || 3}><div class="model-notice" role="status">
      <span>${why ? html`An impact model window needs its project open, and this one cannot be opened: ${why}.`
        : shown ? html`${named} is not in the build of this project: add it in the <i>Methods</i> panel
          (<i>Manage methods…</i>, then <i>Compute</i>), then open its window.`
        : missing ? html`${named} is not in the build of this project: ${open ? "switch to" : "open"} it and add the model in
          the <i>Methods</i> panel (<i>Manage methods…</i>, then <i>Compute</i>).`
        : html`The impact model window of ${named} needs the project open${build ? " (the model will be ticked in the build)" : ""}.`}</span>
      ${!why && !shown && html`<button type="button" class="primary" disabled=${busy && !open}
        onClick=${() => onOpen(missing ? null : model)}>${action}</button>`}
      <button type="button" class="icon-plain" onClick=${onClose} aria-label="Close" title="Close">×</button>
    </div></td></tr>`;
}

// Projects: the projects already built open in seconds; a Brightway project is first built into its cache
// (data/cache/project-<hash>: all its databases, each read once and again only when it changed). Loads run on the
// server, the dialog follows them and opens the project when ready. The Brightway projects can also be changed here
// (new, deleted, restored, databases imported).
// The Storage dialog's button, next to + New project in the Projects dialog
function StorageButton({ onClick }) {
  return html`<button class="icon-plain" onClick=${onClick} aria-label="Storage"
    title="Storage: what the project caches and Brightway projects take on disk, and what can be deleted"><${StorageIcon} /></button>`;
}

// ``use``: { folder, project }, a project chosen in the project selector, opened (or built) as soon as it is listed.
// ``onLoaded(list)``: what the server has open, after a project is closed; ``onChanged()``: the projects changed.
// ``onModel(name)``: the impact model window of a model of the project shown (false: not in its build).
function ProjectsDialog({ onClose, missing, use, onLoaded, onChanged, onLocks, onModel }) {
  const [sources, setSources] = useState(projectsCache.sources);
  const [error, setError] = useState(null);
  const [job, setJob] = useState(null);
  const [folder, setFolder] = useState(() => use?.folder || loadPreference("brightwayFolder", ""));
  const [typed, setTyped] = useState(folder);
  const [projects, setProjects] = useState(() => projectsCache.folders[folder] || null);
  const [projectsError, setProjectsError] = useState(null);
  const [reading, setReading] = useState(false);  // the projects are being read again (the list shown stays)
  const asked = useRef(folder);  // the folder whose projects were asked for last
  const [showLog, setShowLog] = useState(false);
  const [form, setForm] = useState(null);  // { kind, project }: a ProjectForm open
  const [storageOpen, setStorageOpen] = useState(false);  // the Storage dialog, over this one
  // The filter box of the list and its toolbar: hidden at first, shown or hidden by the funnel, then kept so
  const [filterShown, setFilterShown] = useState(() => loadPreference("projectsFilter", "0") === "1");
  const [query, setQuery] = useState("");  // the words of the filter box
  const toggleFilter = () => {
    setFilterShown(!filterShown);
    savePreference("projectsFilter", filterShown ? "0" : "1");
    if (!filterShown) setTimeout(() => document.querySelector(".projects-list > .list-tools .list-filter")?.focus(), 40);
  };
  const wanted = useRef(null);  // { project, name }: the impact model to show once its project is open
  const [picked, setPicked] = useState(null);  // { project, key, shown }: the model whose window could not be shown at once
  const [methodsOf, setMethodsOf] = useState({});  // project name → { stamp, list, error }: its impact models, listed
  // The subsections of the projects folded or unfolded by hand (from ``foldedPart``)
  const [flipped, setFlipped] = useState(() => { try { return new Set(JSON.parse(loadPreference("projectParts", "[]"))); } catch { return new Set(); } });
  const [jobAt, setJobAt] = useState(null);  // the project a job was started from: its progress shows there
  // The projects opened, the last one first; the ones unfolded (all folded at first)
  const [recent, setRecent] = useState(() => { try { return JSON.parse(loadPreference("recentProjects", "[]")); } catch { return []; } });
  const [unfolded, setUnfolded] = useState(() => { try { return new Set(JSON.parse(loadPreference("unfoldedProjects", "[]"))); } catch { return new Set(); } });
  const noteProject = (name) => {
    const next = [name, ...recent.filter((n) => n !== name)].slice(0, 30);
    setRecent(next);
    savePreference("recentProjects", JSON.stringify(next));
  };
  // A project open comes first, then the ones opened from last to first, then the others
  const rank = (q) => (q.model?.key ? -1 : recent.indexOf(q.name) >= 0 ? recent.indexOf(q.name) : 1e9);
  const toggleProject = (name) => {
    const next = new Set(unfolded);
    next.has(name) ? next.delete(name) : next.add(name);
    setUnfolded(next);
    savePreference("unfoldedProjects", JSON.stringify([...next]));
  };
  // A section of the list: a project (its name) or a subsection of one (``partKey``)
  const isPart = (key) => key.includes("\u001f");
  const isFolded = (key) => (isPart(key) ? foldedPart(key) !== flipped.has(key) : !unfolded.has(key));
  const toggleFold = (key) => {
    if (!isPart(key)) { toggleProject(key); return; }
    const next = new Set(flipped);
    next.has(key) ? next.delete(key) : next.add(key);
    setFlipped(next);
    savePreference("projectParts", JSON.stringify([...next]));
  };

  const refresh = () => serverRequest("/api/sources").then((s) => {
    projectsCache.sources = s;
    setSources(s);
    if (s.jobs.length) setJob((j) => j || s.jobs[0]);  // a load started before (dialog closed meanwhile)
    if (!folder && s.brightway.length) setFolder(s.brightway[0].path);
  }).catch((e) => setError(e.message));
  useEffect(() => { refresh(); }, []);

  // The projects of a folder: those listed before are shown while they are read again. ``again``:
  // the server reads them again too (changes made outside the app), else it answers from what it keeps.
  function listProjects(path, again = false) {
    asked.current = path;
    setProjectsError(null);
    setProjects((shown) => (shown && shown === projectsCache.folders[path] ? shown : projectsCache.folders[path] || null));
    if (!path) return;
    setReading(true);
    serverRequest(`/api/brightway?folder=${encodeURIComponent(path)}${again ? "&refresh=true" : ""}`)
      .then((r) => {
        projectsCache.folders[path] = r;
        if (asked.current !== path) return;
        setProjects(r);
        savePreference("brightwayFolder", path);
      })
      .catch((e) => asked.current === path && setProjectsError(e.message))
      .finally(() => asked.current === path && setReading(false));
  }
  useEffect(() => { if (folder) listProjects(folder); }, [folder]);

  // Follow the job under way: open the project a load made ready; after a change to the
  // projects, list them again
  useEffect(() => {
    if (!job?.id || job.status !== "running") return;
    const timer = setTimeout(() => serverRequest(`/api/jobs/${job.id}`).then((j) => {
      setJob(j);
      if ((j.status === "done" || j.ready) && j.key) go(jobAt, j.key);  // ready: open while its exchanges are read
      else if (j.status === "done") {  // a new empty project: add its first database
        setForm(j.project ? { kind: "add", project: j.project } : null);
        listProjects(folder);
        onChanged?.();
      }
    }).catch((e) => setJob({ ...job, status: "failed", error: e.message })), 700);
    return () => clearTimeout(timer);
  }, [job]);

  // Shown as under way at once, until the server answers with the job (its checks can take a moment)
  const startJob = (url, body, at = form?.project) => {
    setShowLog(false);
    setJobAt(at || null);
    setJob({ status: "running", message: "Starting…", log: [] });
    serverRequest(url, body).then(setJob).catch((e) => setJob({ status: "failed", error: e.message, log: [] }));
  };
  const start = (body) => { if (body.project) noteProject(body.project); startJob("/api/load", body, body.project); };
  const busy = job?.status === "running" || (job?.status === "done" && !!job.key);
  const unload = (key) => serverRequest("/api/unload", { key }).then((list) => {
    if (key === PROJECT) { goTo("/"); return; }
    onLoaded?.(list);
    refresh();
    listProjects(folder);
  }).catch((e) => setError(e.message));

  // A locked database cannot be edited, whichever database is open when one of its processes is reached
  const [locking, setLocking] = useState(null);  // the database being locked or unlocked (dbKey)
  const dbKey = (p, d) => `${p.name}\n${d.name}`;
  const lockDatabase = (p, d) => {
    setLocking(dbKey(p, d));
    serverRequest("/api/brightway/lock", { folder: projects.folder, project: p.name, database: d.name, locked: !d.locked })
      .then(() => { listProjects(folder); onLocks?.(); }).catch((e) => setError(e.message)).finally(() => setLocking(null));
  };
  // The lock of a database: shown when it is locked (a click unlocks it), else on the row's hover (a click locks it)
  const lockButton = (p, d) => html`
    <button class=${`lock-btn${d.locked ? " locked" : ""}`} disabled=${locking === dbKey(p, d)} onClick=${() => lockDatabase(p, d)}
      aria-label=${d.locked ? `Unlock ${d.name}` : `Lock ${d.name}`} aria-pressed=${!!d.locked}
      title=${d.locked ? "Locked: what this database contains cannot be edited, deleted or added to, from any database. Click to unlock it."
        : "Lock: nothing in this database can be edited, deleted or added to, from any database"}><${LockIcon} open=${!d.locked} /></button>`;
  // Why the row of a database is greyed out, or null
  const greyed = (p) => (p.twofive ? null : unopenable(p));
  const known = sources?.brightway || [];
  const isKnown = known.some((d) => d.path === folder);
  const loadBody = (p) => ({ brightway: projects.folder, project: p.name });
  // The page goes to a project open: the impact model asked for in it goes along
  const go = (project, key) => {
    if (wanted.current?.project === project) keepModelToOpen(key, wanted.current.name);
    openProject(key);
  };
  // A project's button, a double-click (Enter) on one of its databases, a choice in the project selector: switch to it,
  // open it, or choose what its build computes (``include``: an impact model ticked there too)
  const chooseProject = (p, include) => {
    if (unopenable(p)) return;
    if (p.model?.key) { noteProject(p.name); go(p.name, p.model.key); }
    else if (busy) return;
    else if (p.model && !p.model.outdated) start(loadBody(p));
    else { noteProject(p.name); setForm({ kind: "build", project: p.name, rebuild: !!p.model, include }); }
  };
  // From *Impact methods*: the project opened, then the window of ``model`` (null: the project alone)
  const openForModel = (p, model) => {
    wanted.current = model && { project: p.name, name: model.name };
    chooseProject(p, model?.name);
  };
  // The row of an impact model used or opened: its window, which needs its project shown, else the notice under the row
  const activate = (r) => {
    const shown = !!onModel && !!r.p.model?.key && r.p.model.key === PROJECT;
    if (shown && onModel(r.model.name)) return;
    setPicked({ project: r.p.name, key: methodKey(r.model.name), shown });
  };
  const chosen = useRef(false);
  useEffect(() => {
    if (!use || chosen.current || !projects || folder !== use.folder) return;
    chosen.current = true;
    const p = projects.projects.find((q) => q.name === use.project);
    if (p) chooseProject(p);
  }, [projects]);
  const projectAction = (p) => {
    if (!p.twofive || !p.databases.some((d) => d.processes)) return null;
    if (p.model?.key) return html`<button onClick=${() => chooseProject(p)}>${p.model.key === PROJECT ? "Shown" : "Switch to"}</button>`;
    const build = !p.model || !!p.model.outdated;
    return html`<button class="primary" disabled=${busy || !p.methods} onClick=${() => chooseProject(p)}
      title=${unopenable(p) || (build ? "Choose the impact methods, then build the project: all its databases (about a minute for ecoinvent), kept for next time in data/cache"
        : "Open all its databases together")}>${!build ? "Open" : p.model ? "Rebuild and open…" : "Build and open…"}</button>`;
  };
  // The options of a project: close it, build it again, add a database, rename, copy or delete it
  const projectOptions = (p) => {
    const open = p.model?.key;
    return [
      ...(p.twofive ? [{ label: "Add database…", title: "Import a database into this project: an ecoSpold2 release, a SimaPro CSV export, BAFU, ecoinvent with your account, or a copy of one of another project",
        run: () => setForm({ kind: "add", project: p.name }) }] : []),
      ...(open ? [{ label: "Close (free its memory)", title: "Stop serving this project", run: () => unload(open) }] : []),
      ...(p.model?.outdated && p.model.built && !open ? [{ label: "Open the old build", disabled: busy, title: "Open the project as it was built before it changed", run: () => start(loadBody(p)) }] : []),
      // A build up to date can still lack what newer versions record (e.g. the factors of the methods outside the model)
      ...(p.model && !p.model.outdated && !open ? [{ label: "Read again and open", disabled: busy,
        title: "Read every database again, changed or not, and build the project (about a minute for ecoinvent): for what a newer version of the app records",
        run: () => start({ ...loadBody(p), rebuild: true, reread: true }) }] : []),
      ...(p.twofive ? [
        { label: "Rename…", disabled: busy || !!open, title: open ? "Close it first" : "Give the project another name", run: () => setForm({ kind: "renameProject", project: p.name }) },
        { label: "Copy…", disabled: busy, title: "A copy of the project, with its databases", run: () => setForm({ kind: "copyProject", project: p.name }) },
        { label: "Databases graph…", title: "The databases of this project, which ones each uses, and what a change rebuilds", run: () => setForm({ kind: "graph", project: p.name }) }] : []),
      { label: "Delete project…", danger: true, title: "Delete this project", run: () => setForm({ kind: "delete", project: p.name }) },
    ];
  };
  // The options of an impact method (``method``: its name, ``models``: all its models') or of one impact model
  const methodOptions = (p, models, method) => {
    const open = p.model?.key;
    const entry = (label, kind, title, danger) => ({ label, danger, disabled: busy || !!open, title: open ? "Close the project first" : title,
      run: () => setForm({ kind, project: p.name, models, method }) });
    const what = method ? "impact method" : "impact model";
    return [entry("Rename…", "renameMethod", `Give the ${what} another name`),
      entry("Remove…", "removeMethod", `Delete the ${what} from this project`, true)];
  };
  const methodMenu = (p, models, method) => html`<${MenuButton} label=${html`<${GearIcon} />`} className="gear-btn"
    title=${`Options of this ${method ? "impact method" : "impact model"}`} items=${methodOptions(p, models, method)} />`;
  // The options of a database: rename it, remove it (locked with its lock icon)
  const dbOptions = (p, d) => {
    const open = p.model?.key;
    return [
      { label: "Rename…", disabled: busy || d.locked || !!open, title: d.locked ? "Unlock it first" : open ? "Close the project first" : "Give the database another name", run: () => setForm({ kind: "renameDb", project: p.name, database: d.name }) },
      { label: "Remove…", danger: true, disabled: busy || d.locked || !!open, title: d.locked ? "Unlock it first" : open ? "Close the project first" : "Delete this database from the project", run: () => setForm({ kind: "removeDb", project: p.name, database: d.name }) },
    ];
  };
  // Built models that no listed project explains (made from files, or of a project of another folder or renamed since)
  const otherModels = (sources?.models || []).filter((m) => !m.source?.project
    || (projects && !projects.projects.some((q) => q.name === m.source.project)));
  const jobBox = job && html`
      <div class=${`load-job ${job.status}`}>
        <div class="load-job-head">
          ${job.status === "running" && html`<span class="spinner" aria-hidden="true"></span>`}
          <span>${job.status === "failed" ? html`<b>${job.title || "It"} failed.</b> ${job.error}` : job.message}
            ${job.status === "running" && job.seconds >= 2 && html` <span class="muted small">· ${elapsed(job.seconds)}</span>`}</span>
          ${job.log?.length > 0 && html`<button class="link" onClick=${() => setShowLog(!showLog)}>${showLog ? "Hide details" : "Details"}</button>`}
          ${job.status !== "running" && html`<button class="link" onClick=${() => setJob(null)}>Dismiss</button>`}
        </div>
        ${showLog && html`<pre class="load-log">${job.log.slice(-40).join("\n")}</pre>`}
        ${job.report && html`
          <div class="unlinked">
            <p>${job.report.length}${job.report.length === 300 ? "+" : ""} distinct inputs or flows could not be linked
              ${job.status === "done" ? "and were left out" : ""} (listed in <code>${job.report_path}</code>).
              ${job.status === "done" ? "" : "Link them with other background databases or adapters, or import without them."}</p>
            ${job.status !== "done" && form?.source === "simapro" && html`<button onClick=${() => { setForm({ ...form, unlinked: "drop" }); setJob(null); }}>Import without them…</button>`}
            <div class="unlinked-list"><table class="load-table">
              <tr><th>Type</th><th>Name</th><th>Compartment</th><th>Unit</th><th class="num">Exchanges</th></tr>
              ${job.report.slice(0, 100).map((r) => html`<tr><td>${r.type}</td><td>${r.name}</td><td>${r.categories}</td>
                <td>${r.unit}</td><td class="num">${r.exchanges}</td></tr>`)}
            </table></div>
          </div>`}
      </div>`;
  // The projects table: a list whose sections are the projects (folded but those kept in ``unfoldedProjects``; open while
  // a form or a job of the project is under its header), each opened by its button. Inside a project, a subsection per
  // type of resource (``foldedPart``): its technosphere and biosphere databases, and its impact models, a subsection per
  // impact method, read when *Impact methods* is unfolded. A double-click (Enter) on a database opens its project, or
  // builds it; on an impact model, its window (as a right-click).
  const ranked = (projects?.projects || []).filter((q) => q.databases.length || q.twofive).sort((x, y) => rank(x) - rank(y));
  const forced = (q) => form?.project === q.name || jobAt === q.name;
  const listedMethods = ranked.filter((q) => q.twofive && (forced(q) || !isFolded(q.name)) && !isFolded(partKey(q.name, "methods")));
  const methodsStamp = (q) => partKey(projects.folder, q.methods, q.methods_stamp, q.model?.key, q.model?.outdated);
  useEffect(() => {
    listedMethods.filter((q) => methodsOf[q.name]?.stamp !== methodsStamp(q)).forEach((q) => {
      const stamp = methodsStamp(q);
      const put = (found) => setMethodsOf((all) => (all[q.name]?.stamp === stamp ? { ...all, [q.name]: { stamp, ...found } } : all));
      setMethodsOf((all) => ({ ...all, [q.name]: { stamp, list: all[q.name]?.list } }));  // those listed stay meanwhile
      serverRequest(`/api/brightway/project-methods?${new URLSearchParams({ folder: projects.folder, project: q.name })}`)
        .then((r) => put({ list: r.methods })).catch((e) => put({ error: e.message }));
    });
  }, [listedMethods.map((q) => partKey(q.name, methodsStamp(q))).join(), methodsOf]);
  const projectRows = [
    ...ranked.flatMap((q) => [...technosphereOf(q).map((d) => ({ p: q, d, part: "processes" })),
      ...biosphereOf(q).map((d) => ({ p: q, d, part: "flows" }))]),
    ...listedMethods.flatMap((q) => (methodsOf[q.name]?.list || []).map((model) => ({ p: q, model, part: "methods", method: familyKey(model) }))),
  ];
  const words = filterShown ? query.toLowerCase().split(/\s+/).filter(Boolean) : [];
  const addButton = (title, next) => html`<button type="button" class="icon-plain" aria-label=${title} title=${title}
    onClick=${() => setForm(next)}><${PlusIcon} /></button>`;
  // The subsections of a project, with its rows among those the filter keeps (``mine``); while filtering, those with some
  const partSections = (q, mine, filtering) => {
    const part = (name, held, more) => ({ key: partKey(q.name, name), parent: q.name, depth: 1, count: "",
      label: html`<${PartLabel} part=${name} count=${held} />`, items: mine.filter((r) => r.part === name && !r.model),
      more: !filtering && more && html`<span class="muted small">${more}</span>` });
    const repository = q.twofive && addButton("Add biosphere and impact methods…", { kind: "add", project: q.name, source: "repository" });
    const processes = { ...part("processes", technosphereOf(q).length, !technosphereOf(q).length && "No database with processes yet."),
      actions: q.twofive && addButton("Add database…", { kind: "add", project: q.name }) };
    const flows = { ...part("flows", biosphereOf(q).length, !biosphereOf(q).length && "No biosphere database yet."), actions: repository };
    const found = [processes, flows].filter((s) => (filtering ? s.items.length : q.twofive || s.items.length));
    if (!q.twofive) return found;  // Brightway 2: its impact methods are not read
    const listing = methodsOf[q.name];
    const models = mine.filter((r) => r.model);
    const methods = [...new Set((listing?.list || []).map(familyKey))].map((method) => ({ key: partKey(q.name, "methods", method),
      parent: partKey(q.name, "methods"), depth: 2, label: method, items: models.filter((r) => r.method === method),
      actions: methodMenu(q, listing.list.filter((m) => familyKey(m) === method).map((m) => m.name), method) }))
      .filter((s) => s.items.length).map((s) => ({ ...s, count: plural(s.items.length, "impact model") }));
    if (filtering && !methods.length) return found;
    const note = listing?.error ? listing.error : !listing?.list ? "Reading the impact methods…" : !listing.list.length ? "No impact model yet." : null;
    return [...found, { ...part("methods", q.methods, note), actions: repository }, ...methods];
  };
  const projectSection = (q) => ({
    key: q.name, project: q, items: [],
    label: html`<b class="project-name">${q.name}</b>${!q.twofive && html`<span class="muted"> · Brightway 2 project: lca_viewer reads Brightway 2.5 projects only (upgrade it in Activity Browser 3 or Brightway 2.5)</span>`}
      ${q.model?.key && html` <span class="tag-chip" title="The project is open">open</span>`}
      ${q.model?.outdated && html` <span class="chip outdated" title=${`${q.model.outdated}${q.model.key ? ": rebuild it from the status bar, or close it" : ""}`}>outdated</span>`}`,
    count: q.twofive ? html`<${ProjectContents} project=${q} />` : "",
    open: forced(q),
    lead: (form?.project === q.name || (jobAt === q.name && jobBox)) && html`${form?.project === q.name && projectForm}${jobAt === q.name && jobBox}`,
    actions: html`${projectAction(q)}<${MenuButton} label=${html`<${GearIcon} />`} className="gear-btn" title="Options of this project" items=${projectOptions(q)} />`,
  });
  const projectSections = (shown) => {
    const filtering = words.length > 0 || shown.length < projectRows.length;
    return ranked.flatMap((q) => {
      const mine = shown.filter((r) => r.p === q);
      // while filtering: a project with a row kept, or named by the words, or with a form or a job under it
      const named = words.length > 0 && words.every((w) => q.name.toLowerCase().includes(w));
      if (filtering && !mine.length && !named && !forced(q)) return [];
      return [projectSection(q), ...partSections(q, mine, filtering)];
    });
  };
  // The name of an impact model under its impact method: its category, the indicator in grey
  const modelName = (m) => { const path = methodPath(m); return html`${path.rest[1] ?? path.family}${path.indicator && html` <span class="muted">${path.indicator}</span>`}`; };
  // Forms on a project, and the jobs started from a project, open under its row (where it was clicked)
  const listed = (name) => !!name && !!projects?.projects.some((p) => p.name === name);
  const closeForm = () => { wanted.current = null; setForm(null); };
  const projectForm = form && html`<${ProjectForm} key=${`${form.kind}:${form.project || ""}:${form.database || ""}:${form.source || ""}:${form.models ? JSON.stringify(form.models[0]) : ""}`} form=${form}
    folder=${folder} projects=${projects} busy=${busy} onJob=${startJob} onCancel=${closeForm} onForm=${setForm} />`;

  const content = html`
    ${missing && html`<p class="load-missing">The project <b>${missing}</b> is not open (the server was restarted, or it was closed). Open it again below.</p>`}
    ${error && html`<div class="error">${error}</div>`}
    ${!listed(jobAt) && jobBox}
    ${!sources ? (!error && html`<${EmptyState} busy>Looking for projects…<//>`) : html`
      <div class="view-group load-folder" role="group" aria-label="Brightway data folder">
        <span class="view-group-label" title="The Brightway data folder: the one with projects.db">Folder</span>
        <select aria-label="Brightway data folder" value=${isKnown ? folder : "other"}
          onChange=${(e) => { if (e.target.value === "other") { setTyped(folder); setFolder(""); setProjects(null); } else setFolder(e.target.value); }}>
          ${known.map((d) => html`<option value=${d.path}>${d.label} — ${d.path}</option>`)}
          <option value="other">Other folder…</option>
        </select>
        <button type="button" class="icon-plain" disabled=${reading || !folder} onClick=${() => { refresh(); listProjects(folder, true); setMethodsOf({}); onChanged?.(); }}
          aria-label=${reading ? "Reading the projects" : "Refresh"}
          title=${reading ? "Reading the projects…" : !folder ? "Refresh: list the projects of a folder first"
            : "Refresh: read the projects and databases again, for changes made outside the app (Activity Browser, a script…). Only the projects written since are counted again."}>
          ${reading ? html`<span class="spinner" aria-hidden="true"></span>` : html`<${RefreshIcon} />`}</button>
        ${!isKnown && html`
          <form class="load-other" onSubmit=${(e) => { e.preventDefault(); setFolder(typed.trim().replace(/^["']|["']$/g, "")); }}>
            <input value=${typed} placeholder="Another Brightway data folder (the one with projects.db)"
              onInput=${(e) => setTyped(e.target.value)} />
            <button type="submit">List projects</button>
          </form>`}
      </div>
      <section>
        <h3 class="dialog-head">Projects <${Popover} text="Brightway 2.5 projects and what they hold, by type: processes (databases with processes), flows (biosphere databases) and impact methods. Import into a project first (+, then + on its Processes), then open the project: its databases open together, and the search covers them all. Your own datasets: Edit mode." label="About projects" />
          <span class="load-head-tools">
            ${folder && html`
              <button class="icon-plain" onClick=${() => setForm({ kind: "new" })} aria-label="New project"
                title="New project: an empty one, to add databases to, or one from a Brightway backup (BAFU, …)"><${PlusIcon} /></button>`}
            ${folder && html`
              <button class="icon-plain filter-toggle" onClick=${toggleFilter} aria-label="Filter" aria-pressed=${filterShown}
                title=${filterShown ? "Hide the filter box of the list: what it holds filters nothing while hidden" : "Show the filter box of the list: filter the projects and databases"}><${FilterIcon} /></button>`}
            <${StorageButton} onClick=${() => setStorageOpen(true)} />
          </span></h3>
        ${!listed(form?.project) && projectForm}
        ${projectsError && html`<div class="error">${projectsError}</div>`}
        ${folder && !projects && !projectsError && html`<${EmptyState} busy>Reading the projects…<//>`}
        ${projects && html`
          <${ListView} columnsKey="projectsColumns" className="projects-list" noun="row" rows=${projectRows}
            rowKey=${(r) => (r.model ? partKey(r.p.name, "methods", methodKey(r.model.name)) : partKey(r.p.name, r.d.name))} sections=${projectSections}
            isFolded=${isFolded} onFold=${toggleFold} filterLabel="Filter the projects, databases and listed impact models"
            filter=${true} filterOff=${!filterShown} query=${query} setQuery=${setQuery}
            match=${(r) => (r.model ? `${r.model.name.join(" ")} ${r.model.unit}` : `${r.p.name} ${r.d.name}`)}
            rowClass=${(r) => (greyed(r.p) ? "muted" : "")} rowProps=${(r) => ({ title: greyed(r.p) || undefined })}
            onUse=${(r) => (r.model ? activate(r) : chooseProject(r.p))} onOpen=${(r) => r.model && activate(r)}
            hint=${(r) => (r.model ? "Right-click, Space, double-click or Enter: its impact model window" : "Double-click or Enter: open its project (or build it)")}
            below=${(r) => r.model && picked?.project === r.p.name && picked.key === methodKey(r.model.name) && html`
              <${ModelNotice} project=${r.p} model=${picked.shown ? { ...r.model, built: false } : r.model} shown=${picked.shown} busy=${busy}
                onOpen=${(model) => openForModel(r.p, model)} onClose=${() => setPicked(null)} />`}
            empty=""
            columns=${[
              { key: "name", label: "Name", value: (r) => (r.model ? r.model.name.join(" | ") : r.d.name),
                cell: (r) => (r.model ? modelName(r.model) : r.d.name), tip: (r) => r.model?.name.join(" | "),
                chip: (r) => !r.model && r.p.twofive && lockButton(r.p, r.d) },
              { key: "size", label: "Size", kind: "num", width: 120, title: "Processes of a database, flows of a biosphere database, unit of an impact model",
                value: (r) => (r.model ? null : r.part === "flows" ? r.d.flows : r.d.processes), tip: (r) => r.model?.unit,
                cell: (r) => html`<span class="muted">${r.model ? r.model.unit : r.part === "flows" ? plural(r.d.flows, "flow")
                  : plural(r.d.processes, "process", "processes")}</span>` },
              { key: "actions", label: "", kind: "actions", sort: false, width: 60, value: () => "",
                cell: (r) => r.p.twofive && (r.model ? methodMenu(r.p, [r.model.name])
                  : html`<${MenuButton} label=${html`<${GearIcon} />`} className="gear-btn" title="Options of this database" items=${dbOptions(r.p, r.d)} />`) },
            ]} />
          ${!projects.projects.length && html`<p class="muted">No project in this folder yet: create one with <b>+</b> above.</p>`}`}
      </section>
      ${otherModels.length > 0 && html`
        <section>
          <h3>Other models <${Popover} text="Built from files, or from a project no longer listed here." label="About other models" /></h3>
          <table class="load-table">
            ${otherModels.map((m) => html`
              <tr key=${m.path}>
                <td><b>${m.title}</b>${m.source?.project && html`<div class="muted small">Project of ${m.source.brightway}</div>`}</td>
                <td class="num muted">${m.built ? "" : "not built"}</td>
                <td class="actions">
                  ${m.key
                    ? html`<button onClick=${() => openProject(m.key)}>${m.key === PROJECT ? "Shown" : "Switch to"}</button>
                        <button title="Stop serving this model, to free its memory" onClick=${() => unload(m.key)}>Close</button>`
                    : html`<button class="primary" disabled=${busy || !m.built} onClick=${() => start({ path: m.path })}>Open</button>`}
                </td>
              </tr>`)}
          </table>
        </section>`}`}`;

  const storage = storageOpen && html`<${StorageDialog} onClose=${() => setStorageOpen(false)} />`;
  // Without ``onClose``: the welcome page, the same dialog drawn as the page
  return html`<${Modal} title="Projects" className="projects-dialog" page=${!onClose} onClose=${onClose}>${content}<//>${storage}`;
}
