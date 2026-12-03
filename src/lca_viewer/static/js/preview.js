// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Preview and Update Brightway (glossary 4.4): the two actions on the staged changes, the banner of a preview, the report of what the rebuild gave instead.
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { goTo, openProject, serverRequest } from "./api.js";
import { count, plural } from "./format.js";
import { EditorContext } from "./state.js";
import { settleDrafts } from "./edit.js";

export { PreviewBanner, StagedActions };

const PREVIEW_TIP = "Show the results with the staged amounts, in this app only: nothing is written to Brightway. Other programs (notebooks, Activity Browser) do not see a preview";
const UPDATE_TIP = "Write the staged changes into the Brightway project, process it and build it again: this can take several minutes on large databases. Other programs (notebooks, Activity Browser) do not see a preview: they see the changes once Brightway is updated";

// ---------------------------------------------------------------- the action under way
// One at a time, shared by the banner and the *Changes* panel: ``busy`` ("preview", "update", "discard"), the update's
// ``job``, what went wrong, and what is staged when none of it can be previewed (``nothing``)
let action = { busy: null, job: null, error: null, nothing: null };
const listeners = new Set();
function setAction(change) {
  action = { ...action, ...change };
  listeners.forEach((listen) => listen());
}
function useAction() {
  const [, setStamp] = useState(0);
  useEffect(() => {
    const listen = () => setStamp((n) => n + 1);
    listeners.add(listen);
    return () => listeners.delete(listen);
  }, []);
  return action;
}
// The page read again: what the server serves changed (the workspace is restored)
const reopen = () => goTo(location.href);

async function act(ctx, busy, run) {
  if (action.busy) return;
  setAction({ busy, job: null, error: null, nothing: null });
  try {
    await settleDrafts(ctx);
    await run({ folder: ctx.origin.folder, project: ctx.origin.project });
  } catch (e) {
    setAction({ busy: null, error: e.message });
  }
}
const previewChanges = (ctx) => act(ctx, "preview", async (where) => {
  const view = await serverRequest("/api/brightway/preview", where);
  if (!view.nothing) { reopen(); return; }
  ctx.showStaged(view);
  setAction({ busy: null, nothing: view.nothing });
});
const discardPreview = (ctx) => act(ctx, "discard", async (where) => {
  await serverRequest("/api/brightway/preview/discard", where);
  reopen();
});
const updateBrightway = (ctx) => act(ctx, "update", async (where) => {
  follow(await serverRequest("/api/brightway/apply", { ...where, rebuild: true }), ctx.onApplied);
});
function follow(job, onApplied) {
  setAction({ job });
  setTimeout(() => serverRequest(`/api/jobs/${job.id}`).then((j) => {
    // opened as soon as it can be, unless it still has to be compared with the preview
    if ((j.status === "done" || (j.ready && !j.compares)) && j.key) { setAction({ job: j }); openProject(j.key); return; }
    if (j.status === "running") { follow(j, onApplied); return; }
    setAction({ busy: null, job: j });
    onApplied();  // made, not rebuilt: what is out of date now shows
  }).catch((e) => setAction({ busy: null, job: { ...job, status: "failed", error: e.message } })), 700);
}

// The update under way, or how it ended
function UpdateJob({ job }) {
  const [log, setLog] = useState(false);
  return html`
    <div class=${`load-job ${job.status}`}>
      <div class="load-job-head">
        ${job.status === "running" && html`<span class="spinner" aria-hidden="true"></span>`}
        <span>${job.status === "failed" ? html`<b>It failed.</b> ${job.error}` : job.message}</span>
        ${job.log?.length > 0 && html`<button class="link" onClick=${() => setLog(!log)}>${log ? "Hide details" : "Details"}</button>`}
      </div>
      ${log && html`<pre class="load-log">${job.log.slice(-40).join("\n")}</pre>`}
    </div>`;
}

// What of the staged changes a preview does not show
function LeftOut({ items }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 3);
  return html`
    <ul class="preview-left">
      ${shown.map((x) => html`<li><b>${x.title}</b>: ${x.what}</li>`)}
      ${items.length > 3 && html`<li><button class="link" onClick=${() => setAll(!all)}>${all ? "Show fewer" : `and ${items.length - 3} more`}</button></li>`}
    </ul>`;
}

// ---------------------------------------------------------------- in the Changes panel
// *Preview* and *Update Brightway*, with what they say back. ``blocked``: something typed cannot be staged
function StagedActions({ changes, blocked }) {
  const ctx = useContext(EditorContext);
  const { busy, job, error, nothing } = useAction();
  const off = !changes || blocked || !!busy;
  return html`
    <div class="edit-apply">
      ${error && html`<div class="error">${error}</div>`}
      ${nothing && html`<div class="edit-warning"><b>Nothing to preview.</b><${LeftOut} items=${nothing} /></div>`}
      ${job && html`<${UpdateJob} job=${job} />`}
      <div class="form-actions">
        <button disabled=${off} onClick=${() => previewChanges(ctx)} title=${PREVIEW_TIP}>${busy === "preview" ? "Previewing…" : "Preview"}</button>
        <button class="primary" disabled=${off} onClick=${() => updateBrightway(ctx)} title=${UPDATE_TIP}>${busy === "update" ? "Updating…" : "Update Brightway"}</button>
      </div>
    </div>`;
}

// ---------------------------------------------------------------- under the title bar
// How the rebuilt results compare with what the preview showed
function Compared({ found, onDismiss }) {
  const { processes, different, largest, examples, left_out } = found;
  return html`
    <div class=${`preview-banner ${different ? "differs" : "matches"}`} role="status">
      <span><b>Brightway updated.</b> ${!processes ? "The rebuilt results could not be compared with the preview."
        : !different ? `The rebuilt results match the preview (${plural(processes, "process", "processes")} compared).`
        : `The rebuilt results differ from the preview for ${count(different)} of ${plural(processes, "process", "processes")}, by up to ${(100 * largest).toPrecision(2)} %: ${examples.join("; ")}${different > examples.length ? "…" : ""}.`}
        ${different > 0 && left_out && " The preview left some changes out, so differences are expected."}</span>
      <span class="spacer"></span>
      <button onClick=${onDismiss}>Dismiss</button>
    </div>`;
}

// While the app shows a preview: that it and Brightway differ, what is left out, and what to do
function PreviewBanner() {
  const ctx = useContext(EditorContext);
  const { busy, job, error } = useAction();
  const preview = ctx.preview;
  const shown = useRef(false);
  // The last staged change taken back: the server dropped the preview, the page still shows its results
  useEffect(() => {
    if (shown.current && !preview && !ctx.staged.length && !action.busy) reopen();
    shown.current = !!preview;
  }, [!!preview, ctx.staged.length]);
  if (!ctx.origin) return null;
  if (!preview) {
    if (!ctx.compared) return null;
    const dismiss = () => serverRequest("/api/brightway/compared/dismiss", { folder: ctx.origin.folder, project: ctx.origin.project }).then(ctx.showStaged);
    return html`<${Compared} found=${ctx.compared} onDismiss=${dismiss} />`;
  }
  return html`
    <div class="preview-banner" role="status">
      <b>Preview: ${plural(ctx.staged.length, "change")} not in Brightway</b>
      <span class="muted">${preview.stale ? "Edited since: preview again to show the staged amounts."
        : `Results changed for ${plural(preview.affected, "process", "processes")}, marked ◆.`}</span>
      <span class="spacer"></span>
      ${preview.stale && html`<button disabled=${!!busy} onClick=${() => previewChanges(ctx)} title=${PREVIEW_TIP}>${busy === "preview" ? "Previewing…" : "Preview again"}</button>`}
      <button class="primary" disabled=${!!busy} onClick=${() => updateBrightway(ctx)} title=${UPDATE_TIP}>${busy === "update" ? "Updating…" : "Update Brightway"}</button>
      <button disabled=${!!busy} onClick=${() => discardPreview(ctx)} title="Back to the results of the project as it is in Brightway. The changes stay staged">Discard preview</button>
      ${preview.left_out.length > 0 && html`<div class="preview-more"><span>Not in this preview:</span><${LeftOut} items=${preview.left_out} /></div>`}
      ${job && html`<div class="preview-more"><${UpdateJob} job=${job} /></div>`}
      ${error && html`<div class="preview-more error">${error}</div>`}
    </div>`;
}
