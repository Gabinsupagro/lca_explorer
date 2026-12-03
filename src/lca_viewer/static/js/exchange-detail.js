// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The (i) of a row: its exchange, read under it (`DetailRow`, `InputExchange`, `FlowExchange`, `ExchangeMeta`).
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { exchangesStamp, request } from "./api.js";
import { fmtAmount, unit } from "./format.js";
import { ListColumnsContext } from "./list.js";
import { Editable, patchExchange, quickEdit } from "./edit.js";
import { EditorContext } from "./state.js";
import { pedigreeTip, uncertaintyText } from "./uncertainty.js";

export {
  DetailRow, ExchangeMeta, FlowExchange, InputExchange
};

// A row under a row, across its columns (``span``: how many, else those of its list). Its keys are its own. Esc closes
// it (``onClose()``) before anything else takes the key (a floating window would close, the tree drop its selection),
// from anywhere in its window; closed from inside it, the focus goes back to the row above
function DetailRow({ span, onClose, children }) {
  const columns = useContext(ListColumnsContext);
  const own = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e) => {
      const row = own.current, from = e.target;
      if (e.key !== "Escape" || !row?.offsetParent) return;  // (a hidden panel: not its key)
      const box = row.closest(".window, .floating-window");
      const inside = row.contains(from);
      if (!inside && (from.closest?.("input, textarea, select, [contenteditable]")
        || !(box?.contains(from) || (from === document.body && !row.closest(".floating-window"))))) return;
      e.preventDefault(); e.stopPropagation();
      if (inside) {
        const above = row.previousElementSibling;
        above?.focus({ preventScroll: true });  // (a row of the tree takes no focus: its window does)
        if (document.activeElement !== above) row.closest(".floating-window")?.focus({ preventScroll: true });
      }
      close.current();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  return html`<tr ref=${own} class="exchange-detail" tabindex="-1" onKeyDown=${(e) => e.stopPropagation()} onContextMenu=${(e) => e.stopPropagation()}>
    <td colspan=${span || columns?.length || 1}>${children}</td></tr>`;
}

const hasExchangeMeta = (e) => e.comment || e.pedigree || e.formula || e["uncertainty type"] > 1;

function ExchangeMeta({ e }) {
  const uncertainty = uncertaintyText(e);
  return html`
    <div class="exchange-meta">
      ${e.comment && html`<p class="text">${e.comment.trim()}</p>`}
      <table class="kv">
        ${uncertainty && html`<tr><th>Uncertainty</th><td>${uncertainty}</td></tr>`}
        ${e.pedigree && html`<tr><th>Pedigree</th><td title="Data quality scores, 1 (best) to 5">
          ${pedigreeTip(e.pedigree)}</td></tr>`}
        ${e.formula && html`<tr><th>Formula</th><td class="mono">${e.formula}</td></tr>`}
        ${e["variable name"] && html`<tr><th>Variable</th><td class="mono">${e["variable name"]}</td></tr>`}
      </table>
    </div>`;
}

// The input of process ``supplier``'s product in the datasets of ``parents`` (several under a merged row): amount,
// comment, uncertainty. ``editing``: the amounts are typed in place. ``children``: lines of the table above them
function InputExchange({ supplier, parents, method, editing, children }) {
  const ctx = useContext(EditorContext);
  const [link, setLink] = useState(null);  // [{ meta, inputs }], one per parent dataset using it
  const parentKey = parents.map((m) => m.index).join(",");
  useEffect(() => {
    setLink(null);
    if (!parents.length) return;
    let live = true;
    Promise.all(parents.map((m) => request(`/api/activity/${m.index}/exchanges?method=${method}&product=${supplier}`)
      .then((r) => ({ meta: m, inputs: r.inputs }))))
      .then((links) => live && setLink(links.filter((l) => l.inputs.length)))
      .catch(() => live && setLink(null));
    return () => { live = false; };
  }, [supplier, parentKey, method, exchangesStamp]);
  const editable = (meta) => editing && !ctx.locked.includes(meta.database);
  return html`
    <div class="exchange-info">
      <table class="kv">
        ${children}
        ${link?.map(({ meta, inputs }) => inputs.map((e) => html`
          <tr><th>Input</th><td>${editable(meta) && e.input
            ? html`<${Editable} value=${Math.abs(e.amount)} label=${`Amount in the dataset of ${meta.name}`}
                onCommit=${(t) => quickEdit(ctx, meta.database, meta.code, patchExchange(e.input, e.amount, t))} />`
            : html`<span title=${editing && !e.input ? "Build the project again once, to edit amounts here" : undefined}>${fmtAmount(Math.abs(e.amount))}</span>`} ${unit(e.unit)} in the dataset of ${meta.name}
            <span class="loc-chip">${meta.location}</span>${e.type !== "technosphere" ? html` <span class="muted">(${e.type})</span>` : ""}</td></tr>`))}
      </table>
      ${link?.map(({ meta, inputs }) => inputs.filter(hasExchangeMeta).map((e) => html`
        ${link.length > 1 && html`<p class="muted">In the dataset of ${meta.name} <span class="loc-chip">${meta.location}</span></p>`}
        <${ExchangeMeta} e=${e} />`))}
      ${link && !link.some((l) => l.inputs.some(hasExchangeMeta)) && html`
        <p class="text muted">No comment or uncertainty recorded for this exchange.</p>`}
    </div>`;
}

// The exchange of a flow in the datasets of ``activities`` (the processes emitting it): amount, comment, uncertainty,
// pedigree, formula, one per process (a merged or grouped emitter) and per flow of ``flows`` (a substance over several
// compartments). ``onOpen(index, e)``: a process, when there are several
function FlowExchange({ flows, activities = [], method, onOpen }) {
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const of = activities.join(",");
  useEffect(() => {
    let live = true;
    setFound(null);
    setError(null);
    Promise.all(flows.map((f) => request(`/api/flow/${f}?method=${method}&activities=${of}`)))
      .then((list) => live && setFound(list)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [flows.join(","), of, method, exchangesStamp]);
  const sections = (found || []).flatMap((f) => f.exchanges.filter((x) => x.amount !== 0 || x.exchanges.length).map((x) => ({ flow: f, ...x })));
  return html`
    <div class="exchange-info">
      ${error && html`<div class="error">${error}</div>`}
      ${!found && !error && html`<p class="text muted">…</p>`}
      ${found && sections.length === 0 && html`<p class="text muted">No exchange of this flow in these datasets.</p>`}
      ${sections.map(({ flow, activity, exchanges, amount }) => html`
        <section key=${`${flow.index}-${activity.index}`}>
          ${sections.length > 1 && html`<h4>${flow.place} in ${onOpen
            ? html`<a href="#" onClick=${(e) => { e.preventDefault(); onOpen(activity.index, e); }}>${activity.name}</a>` : activity.name}
            <span class="loc-chip">${activity.location}</span></h4>`}
          <table class="kv"><tr><th>Amount</th><td>${fmtAmount(exchanges[0]?.amount ?? amount)} ${unit(exchanges[0]?.unit || flow.unit)}
            ${" "}<span class="muted">${exchanges[0] ? "as recorded in the dataset" : "per operation of the process (matrix)"}</span></td></tr></table>
          ${exchanges.length === 0 ? html`<p class="text muted">${flow.exchanges_available
            ? "No comment or uncertainty recorded for this exchange."
            : flow.exchanges_pending ? "Reading the exchanges of the project (comments, uncertainty)… open it again in a moment."
            : "This model has no exchange metadata — rebuild it to see comments and uncertainty."}</p>`
            : exchanges.map((e) => (hasExchangeMeta(e) ? html`<${ExchangeMeta} e=${e} />` : html`<p class="text muted">No comment or uncertainty recorded for this exchange.</p>`))}
        </section>`)}
    </div>`;
}
