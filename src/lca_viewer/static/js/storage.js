// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The *Storage* dialog (disk taken by caches and projects).
import { useEffect, useState } from "preact/hooks";
import { html } from "./html.js";
import { serverRequest } from "./api.js";
import { count, fmtBytes } from "./format.js";
import { loadPreference } from "./prefs.js";
import { EmptyState, Modal, Popover } from "./overlays.js";
import { ListView } from "./list.js";

export {
  StorageDialog
};

// What the app and Brightway take on disk (/api/storage), and what can be deleted: the project caches (a segment per
// database, or per databases built together; its results, G, solved again at its next build), models made from files,
// caches of an older layout, what failed builds left in data/cache, downloads. Brightway projects are only measured:
// they are deleted with Delete project… in Projects.
function StorageDialog({ onClose }) {
  const folder = loadPreference("brightwayFolder", "");
  const [listing, setListing] = useState(null);
  const [error, setError] = useState(null);
  const [asking, setAsking] = useState(null);  // { kind, path, text }: a deletion waiting for its confirmation
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(null);  // what a rebuild under way says
  const read = () => serverRequest(`/api/storage${folder ? `?folder=${encodeURIComponent(folder)}` : ""}`).then(setListing).catch((e) => setError(e.message));
  useEffect(() => { read(); }, []);
  const remove = async ({ kind, path }) => {
    setBusy(true); setError(null);
    try { await serverRequest("/api/storage/delete", { kind, path }); await read(); } catch (e) { setError(e.message); }
    setAsking(null); setBusy(false);
  };
  // A segment read again from its project (built only, not opened); the segments above it are solved again
  const rebuild = async (s) => {
    setBusy(true); setError(null); setRunning(`Building ${s.title} again`);
    try {
      let job = await serverRequest("/api/load", { brightway: s.folder, project: s.project, database: s.databases[0], rebuild: true, open: false });
      while (job.status === "running") {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        job = await serverRequest(`/api/jobs/${job.id}`);
        setRunning(job.message);
      }
      if (job.status === "failed") throw new Error(job.error);
      await read();
    } catch (e) { setError(e.message); }
    setRunning(null); setBusy(false);
  };
  const ask = (kind, path, text) => setAsking({ kind, path, text });
  const confirmRow = (kind, path) => asking && asking.kind === kind && asking.path === path && html`
    <div class="storage-confirm">${asking.text} <button class="danger" disabled=${busy} onClick=${() => remove(asking)}>Delete</button>
      <button disabled=${busy} onClick=${() => setAsking(null)}>Cancel</button></div>`;
  const items = listing?.items || [];
  const of = (kind) => items.filter((i) => i.kind === kind);
  const projects = of("project"), models = of("model"), obsolete = of("obsolete"), leftovers = of("leftover"), downloads = of("download");
  const segments = Object.fromEntries(of("segment").map((s) => [s.path, s]));
  const sum = (list) => list.reduce((a, i) => a + i.size, 0);
  const anyOpen = [...projects, ...models, ...obsolete].some((i) => i.open);
  // The tables of the dialog are lists (their filter, their sorting) whose rows are no objects: no selection, no
  // row gestures; their buttons act. Sizes sort as numbers.
  const list = (props) => html`<${ListView} className="storage-list" selectable=${false} nameWidth=${160} ...${props} />`;
  const size = (key, label, value, title) => ({ key, label, kind: "num", format: fmtBytes, width: 84, title, value });
  const openChip = (i) => (i.open ? html` <span class="loc-chip">open</span>` : "");
  // the project caches: a section per project (its size and its Delete), its segments as rows
  const segmentRows = projects.flatMap((p) => p.segments.map((path) => segments[path]).filter(Boolean).map((seg) => ({ ...seg, project: p.path })));
  const projectSections = (shown) => projects.map((p) => ({
    key: p.path, items: shown.filter((seg) => seg.project === p.path), count: `${p.segments.length} ${p.segments.length === 1 ? "segment" : "segments"}`,
    label: html`<b title=${p.path}>${p.title}</b> <span class="muted small">· ${p.methods} impact methods · project files ${fmtBytes(p.files)}</span>${p.orphan && html` <span class="small">· ${p.orphan}</span>`}`,
    className: p.orphan ? "muted" : "",
    cells: { size: html`<td class="num">${fmtBytes(p.size)}</td>`, actions: html`<td class="actions" onClick=${(e) => e.stopPropagation()}>
      <button class="link danger" disabled=${busy || p.open} title=${p.open ? "Close its databases first" : "Delete the cache of the project: its databases are built again when next opened"}
        onClick=${() => ask("project", p.path, `Delete the cache of ${p.title} (${fmtBytes(p.size)})?`)}>Delete</button>
      ${confirmRow("project", p.path)}</td>` },
  })).filter((section) => section.items.length || shown.length === segmentRows.length);
  return html`
    <${Modal} title="Storage" className="storage-dialog" onClose=${onClose}>
      ${error && html`<div class="error">${error}</div>`}
      ${running && html`<${EmptyState} busy>${running}<//>`}
      ${!listing ? (!error && html`<${EmptyState} busy>Measuring the folders…<//>`) : html`
        <p class="muted small">LCA Explorer: <b>${fmtBytes(listing.total)}</b> in <code>${listing.data}</code> and the download caches ·
          Brightway: <b>${fmtBytes(listing.brightway_total)}</b> in <code>${listing.brightway}</code>
          <${Popover} label="About storage" text="Each Brightway project has one cache, made of segments: one per database (databases that use each other are built together). A background database (ecoinvent) is stored once, and opening a database puts its segment and those it uses together. Results (G) are the cumulative impacts: dropped, they are solved again at the next build. A segment rebuilt is read again from its project, and the results of the segments that use it are solved again. Open databases must be closed first." /></p>
        <h3 class="dialog-head">Project caches <span class="muted small">${fmtBytes(sum(projects))}</span></h3>
        ${list({ columnsKey: "storageSegmentColumns", noun: "segment", rows: segmentRows, rowKey: (seg) => seg.path, sections: projectSections, empty: "No project cache.",
          rowClass: (seg) => (seg.orphan ? "muted" : ""), filterLabel: "Filter the caches",
          columns: [
            { key: "title", label: "Database", value: (seg) => seg.title, tip: (seg) => seg.path,
              chip: (seg) => html`${seg.databases.length > 1 ? html` <span class="muted small" title="These databases use each other's products">· built together</span>` : ""}${openChip(seg)}
                ${seg.orphan && html` <span class="small" title="It cannot be built again from its project">· ${seg.orphan}</span>`}` },
            size("size", "Size", (seg) => seg.size),
            size("results", "Results", (seg) => seg.results || null, "Its results (G): the cumulative impacts"),
            { key: "actions", label: "", kind: "actions", sort: false, width: 220, value: () => "", cell: (seg) => html`
              <button class="link" disabled=${busy || seg.open || !!seg.orphan} title=${seg.open ? "Close it first" : "Read it again from its project; the results of the databases that use it are solved again"}
                onClick=${() => rebuild(seg)}>Rebuild</button>
              <button class="link" disabled=${busy || !seg.results} title="Delete its results (G): solved again at its next build"
                onClick=${() => ask("results", seg.path, `Drop the results of ${seg.title} (${fmtBytes(seg.results)})?`)}>Drop results</button>
              <button class="link danger" disabled=${busy || seg.open} title=${seg.open ? "Close it first" : "Delete it: built again when a database that needs it is next opened"}
                onClick=${() => ask("segment", seg.path, `Delete ${seg.title} (${fmtBytes(seg.size)})?${seg.users.length ? ` The databases that use it are deleted too: ${seg.users.join("; ")}.` : ""}`)}>Delete</button>
              ${confirmRow("results", seg.path)}${confirmRow("segment", seg.path)}` },
          ] })}
        ${models.length > 0 && html`
          <h3 class="dialog-head">Models made from files <span class="muted small">${fmtBytes(sum(models))}</span></h3>
          ${list({ columnsKey: "storageModelColumns", noun: "model", rows: models, rowKey: (m) => m.path, rowClass: (m) => (m.orphan ? "muted" : ""),
            columns: [
              { key: "title", label: "Model", value: (m) => m.title, tip: (m) => m.path, chip: (m) => html`${openChip(m)}${m.orphan && html` <span class="small">· ${m.orphan}</span>`}` },
              size("size", "Size", (m) => m.size),
              size("results", "Results", (m) => m.results || null),
              { key: "actions", label: "", kind: "actions", sort: false, width: 170, value: () => "", cell: (m) => html`
                <button class="link" disabled=${busy || m.open || !m.results} title=${m.open ? "Close it first" : "Delete its results (G): computed again when it is next opened"}
                  onClick=${() => ask("results", m.path, `Drop the results of ${m.title} (${fmtBytes(m.results)})?`)}>Drop results</button>
                <button class="link danger" disabled=${busy || m.open} title=${m.open ? "Close it first" : "Delete the model: it is made again from its files only"}
                  onClick=${() => ask("model", m.path, `Delete the model ${m.title} (${fmtBytes(m.size)})?`)}>Delete</button>
                ${confirmRow("results", m.path)}${confirmRow("model", m.path)}` },
            ] })}`}
        ${obsolete.length > 0 && html`
          <h3 class="dialog-head">Obsolete caches <span class="muted small">${fmtBytes(sum(obsolete))}</span>
            <${Popover} label="About obsolete caches" text="Models of one database and all it uses, built before the project cache, and caches of another version of LCA Explorer. They are not opened any more: their databases are built again in the project cache." /></h3>
          ${list({ columnsKey: "storageCacheColumns", noun: "cache", rows: obsolete, rowKey: (o) => o.path,
            columns: [
              { key: "title", label: "Cache", value: (o) => o.title, tip: (o) => o.path, chip: openChip },
              { key: "reason", label: "Why", kind: "text", width: 220, value: (o) => o.reason },
              size("size", "Size", (o) => o.size),
            ] })}
          <div class="storage-bulk"><button class="link danger" disabled=${busy || obsolete.some((o) => o.open)}
            onClick=${() => ask("obsolete", null, `Delete the ${obsolete.length} obsolete caches (${fmtBytes(sum(obsolete))})?`)}>Delete all</button>
            ${confirmRow("obsolete", null)}</div>`}
        ${leftovers.length > 0 && html`
          <h3 class="dialog-head">Left-overs <span class="muted small">${fmtBytes(sum(leftovers))}</span></h3>
          ${list({ columnsKey: "storageLeftoverColumns", noun: "left-over", rows: leftovers, rowKey: (l) => l.path,
            columns: [
              { key: "title", label: "Folder or file", value: (l) => l.title, tip: (l) => l.path, chip: openChip },
              { key: "reason", label: "Why", kind: "text", width: 200, value: (l) => l.reason },
              size("size", "Size", (l) => l.size),
              { key: "actions", label: "", kind: "actions", sort: false, width: 90, value: () => "", cell: (l) => html`
                <button class="link danger" disabled=${busy || l.open} title=${l.open ? "An open database still reads it" : ""}
                  onClick=${() => ask("leftover", l.path, `Delete ${l.title} (${fmtBytes(l.size)})?`)}>Delete</button>
                ${confirmRow("leftover", l.path)}` },
            ] })}
          ${leftovers.some((l) => l.bulk) && html`<div class="storage-bulk"><button class="link danger" disabled=${busy}
            onClick=${() => ask("leftovers", null, `Delete what unfinished builds and rebuilds left (${fmtBytes(sum(leftovers.filter((l) => l.bulk)))})?`)}>Delete what builds left</button>
            ${confirmRow("leftovers", null)}</div>`}`}
        ${(projects.length > 0 || models.length > 0 || obsolete.length > 0) && html`<div class="storage-bulk">
          <button class="link danger" disabled=${busy || anyOpen} title=${anyOpen ? "Close the open databases first" : "Delete every cache and model: each database is built again when next opened"}
            onClick=${() => ask("all", null, `Delete all the caches and models (${fmtBytes(sum([...projects, ...models, ...obsolete, ...leftovers.filter((l) => l.bulk)]))})?`)}>Clear all app caches…</button>
          ${confirmRow("all", null)}</div>`}
        ${downloads.length > 0 && html`
          <h3 class="dialog-head">Downloads</h3>
          ${list({ columnsKey: "storageDownloadColumns", noun: "download", rows: downloads, rowKey: (d) => d.path,
            columns: [
              { key: "title", label: "Download", value: (d) => d.title, tip: (d) => d.path },
              size("size", "Size", (d) => d.size),
              { key: "actions", label: "", kind: "actions", sort: false, width: 90, value: () => "", cell: (d) => html`
                <button class="link danger" disabled=${busy || !d.size} title="Downloaded again when needed"
                  onClick=${() => ask("download", d.path, `Delete ${d.title} (${fmtBytes(d.size)})? Downloaded again when needed.`)}>Delete</button>
                ${confirmRow("download", d.path)}` },
            ] })}`}
        <h3 class="dialog-head">Brightway projects <span class="muted small">${fmtBytes(sum(listing.projects))}</span>
          <${Popover} label="About Brightway projects" text="The projects themselves (their databases, impact methods, search index, backups), for Activity Browser too. Delete one with Delete project… in Projects." /></h3>
        ${list({ columnsKey: "storageProjectColumns", noun: "project", rows: listing.projects, rowKey: (p) => p.path, initial: { key: "size", desc: true },
          columns: [
            { key: "name", label: "Project", value: (p) => p.name, tip: (p) => p.path, chip: (p) => (p.twofive ? "" : html` <span class="muted small">· Brightway 2</span>`) },
            size("size", "Size", (p) => p.size),
          ] })}`}
    <//>`;
}
