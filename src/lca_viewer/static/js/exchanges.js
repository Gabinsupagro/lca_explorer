// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Exchanges: their metadata (uncertainty, pedigree), the exchange window, the *Exchanges* panel.
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { request } from "./api.js";
import { fmtAmount, plural, unit } from "./format.js";
import { loadSetting } from "./prefs.js";
import { flowTitleNames, processNames, secondaryName } from "./names.js";
import { FlowIcon } from "./icons.js";
import { ListColumnsContext, ListView } from "./list.js";
import { FloatingWindow, windowKeys } from "./windows.js";
import { AddExchange, DATASET_SECTIONS, diffMarks, EditState, exchangeKeys, Field, usersOf } from "./edit.js";
import { EditorContext, WindowsContext } from "./state.js";
import { emptyQuery, newCondition } from "./query.js";
import { NodePicker } from "./search.js";
import { UnitField } from "./suggest.js";
import { pedigreeText, pedigreeTip, uncertaintySummary, uncertaintyText } from "./uncertainty.js";
import { ExchangeEditor } from "./exchange-editor.js";
import { ProcessWindow } from "./process-window.js";

export {
  ExchangeMeta, ExchangeWindow, hasExchangeMeta, NO_ROWS, ProcessExchanges, suppliedTo
};

// ---------------------------------------------------------------- chart panel
// ---------------------------------------------------------------- exchange metadata (info window)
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

// i on a flow: its exchange in the dataset of the process emitting it (amount, comment, uncertainty, pedigree,
// formula), one per process (a merged or grouped emitter) and per flow (a substance over several compartments)
const NO_ROWS = new Map();
// An exchange in a floating window of the workspace: of a flow in datasets (``FlowExchangeWindow``), or the input of a
// process in a tree (``ProcessWindow`` with ``target.exchange``, and what the tree gave it: ``target.context``)
function ExchangeWindow({ target, info, method, float }) {
  const common = { target, win: float.win, onClose: float.onClose, onBack: float.onBack };
  if (target.flow !== undefined) return html`<${FlowExchangeWindow} ...${common} method=${method} methods=${info.methods}
      onOpen=${(index) => float.follow({ index, row: null })} onFlow=${float.follow} />`;
  return html`<${ProcessWindow} ...${common} windowKey=${float.key} model=${info} method=${method} methodInfo=${info.methods[method]}
      rootImpact=${target.context?.rootImpact ?? 0} onFollow=${float.follow} onOpenTab=${float.openTab} onUseAsRoot=${float.useInTab} />`;
}

function FlowExchangeWindow({ target, win, method, methods, onClose, onOpen, onFlow, onBack }) {
  const flowIds = target.flows?.length ? target.flows : [target.flow];
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const body = useRef(null);
  const activities = (target.activities || []).join(",");
  useEffect(() => {
    let live = true;
    setFound(null);
    Promise.all(flowIds.map((f) => request(`/api/flow/${f}?method=${method}&activities=${activities}`)))
      .then((list) => live && setFound(list)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [flowIds.join(","), activities, method]);
  const first = found?.[0];
  const sections = (found || []).flatMap((f) => f.exchanges.filter((x) => x.amount !== 0 || x.exchanges.length).map((x) => ({ flow: f, ...x })));
  const single = sections.length === 1 ? sections[0] : null;
  return html`
    <${FloatingWindow} target=${target} win=${win} label="Exchange" className="flow-window exchange-window" onClose=${onClose} onBack=${onBack}
      onKeyDown=${windowKeys({ tabs: [], shown: null, setTab: () => {}, body, onClose, exchange: true })}
      head=${{ nameClass: "flow-title", mark: first && html`<${FlowIcon} resource=${first.resource} size=${13} /> `,
        name: single ? html`Exchange of <a href="#" title="The flow (Space)" onClick=${(e) => { e.preventDefault(); onFlow({ flow: single.flow.index }); }}>${single.flow.name}</a>
            in ${single.activity.name} <span class="loc-chip">${single.activity.location}</span>`
          : first ? html`Exchanges of <a href="#" title="The flow (Space)" onClick=${(e) => { e.preventDefault(); onFlow({ flow: first.index, flows: target.flows, labels: target.labels }); }}>${first.name}</a>` : "…",
        subtitle: first && `Exchange · ${single ? single.flow.place || "no compartment" : `${sections.length} exchanges`} · ${unit(first.unit)}` }}>
      ${error && html`<div class="error">${error}</div>`}
      <div class="info-body" ref=${body}>
        ${found && sections.length === 0 && html`<p class="text muted">No exchange of this flow in these datasets.</p>`}
        ${sections.map(({ flow, activity, exchanges, amount }) => html`
          <section key=${`${flow.index}-${activity.index}`}>
            ${!single && html`<h4>${flow.place} in <a href="#" onClick=${(e) => { e.preventDefault(); onOpen(activity.index); }}>${activity.name}</a>
              <span class="loc-chip">${activity.location}</span></h4>`}
            <table class="kv"><tr><th>Amount</th><td>${fmtAmount(exchanges[0]?.amount ?? amount)} ${unit(exchanges[0]?.unit || flow.unit)}
              <span class="muted">${exchanges[0] ? "as recorded in the dataset" : "per operation of the process (matrix)"}</span></td></tr></table>
            ${exchanges.length === 0 ? html`<p class="text muted">${flow.exchanges_available
              ? "No comment or uncertainty recorded for this exchange."
              : flow.exchanges_pending ? "Reading the exchanges of the database (comments, uncertainty)… open it again in a moment."
              : "This model has no exchange metadata — rebuild it to see comments and uncertainty."}</p>`
              : exchanges.map((e) => (hasExchangeMeta(e) ? html`<${ExchangeMeta} e=${e} />` : html`<p class="text muted">No comment or uncertainty recorded for this exchange.</p>`))}
          </section>`)}
      </div>
    <//>`;
}

// The processes in whose dataset a row (or a bundle's members) is an input: the nearest
// process or merged row above it, past group and others rows
function suppliedTo(row, rowsById) {
  let p = row && rowsById.get(row.parent);
  while (p && (p.kind === "group" || p.kind === "others")) p = rowsById.get(p.parent);
  return p?.kind === "process" && p.meta ? [p.meta] : p?.kind === "merged" ? p.metas || [] : [];
}

// The Exchanges panel of a process window: its exchanges as its dataset records them, each in a section of a dataset
// (its products, then DATASET_SECTIONS), drawn in the layout of the setting (``exchangeSections``). The type of an input is read as the tree reads it
// (``flowTypeOf``): from a waste treatment, waste; a substitution or a negative input, an avoided product; waste and
// avoided products are shown positive.
const EXCHANGE_SECTIONS = [["product", "Products"], ...DATASET_SECTIONS.map(([key, label]) => [key, label])];
function inputSection(e) {
  if (e.waste) return "waste";
  if (e.type === "substitution") return "avoided";
  if (e.type === "production" || e.type === "generic production") return "product";  // a co-product
  return e.amount < 0 ? "avoided" : "technosphere";
}
const oneLine = (text) => (text || "").replace(/\s+/g, " ").trim();
// The sections of the default layout ("nested", the Exchanges panel's setting): the technosphere (products, inputs,
// waste to treatment, avoided products) and the elementary flows (resources as inputs, emissions as outputs,
// those to air, water and soil first). The sections of the form are ``EXCHANGE_SECTIONS``.
// A section with no row is dropped; a parent counts the rows of its children.
const COMPARTMENT_ORDER = ["air", "water", "soil"];
const compartmentRank = (c) => (!c ? 99 : COMPARTMENT_ORDER.includes(c.toLowerCase()) ? COMPARTMENT_ORDER.indexOf(c.toLowerCase()) : 50);
function exchangeSections(shown, layout) {
  const of = (section) => shown.filter((r) => r.section === section);
  if (layout === "form") return EXCHANGE_SECTIONS.map(([key, label]) => ({ key, label, items: of(key) })).filter((s) => s.items.length);
  const rank = (r) => compartmentRank(r.compartment);
  const emissions = of("emission").sort((a, b) => rank(a) - rank(b) || (a.compartment || "").localeCompare(b.compartment || ""));
  const all = [
    { key: "tech", label: "Technosphere", items: [] },
    { key: "tech:product", label: "Products", parent: "tech", depth: 1, items: of("product") },
    { key: "tech:in", label: "Inputs", parent: "tech", depth: 1, items: of("technosphere") },
    { key: "tech:waste", label: "Outputs (waste)", parent: "tech", depth: 1, items: of("waste") },
    { key: "tech:avoided", label: "Avoided products", parent: "tech", depth: 1, items: of("avoided") },
    { key: "elem", label: "Elementary", items: [] },
    { key: "elem:in", label: "Inputs", parent: "elem", depth: 1, items: of("resource") },
    { key: "elem:out", label: "Outputs", parent: "elem", depth: 1, items: emissions },
  ];
  const total = (s) => s.items.length + all.filter((c) => c.parent === s.key).reduce((n, c) => n + total(c), 0);
  return all.filter((s) => total(s) > 0).map((s) => ({ ...s, count: plural(total(s), "exchange") }));
}
// A process named by the *Name display* (``processNames``: by default its product, the location as the chip); its
// tooltip gives the activity and the product. A flow likewise.
const named = (m) => {
  const n = processNames(m);
  return { name: n.main, place: n.qual, full: [m.name, m.reference_product && m.reference_product !== m.name && `product: ${m.reference_product}`, m.location].filter(Boolean).join(" · ") };
};
const namedFlow = (f) => {
  const n = flowTitleNames({ name: f.name, place: (f.categories || []).join(", ") });
  return { name: n.main, place: n.qual, compartment: f.categories?.[0] || "", full: [f.name, ...(f.categories || [])].join(" · ") };
};
// The rows of the exchanges the built database records (``/api/activity/{index}/exchanges``)
function builtRows(index, info, exchanges) {
  if (!exchanges?.available) return [];
  const positive = (section, amount) => (section === "waste" || section === "avoided" ? Math.abs(amount) : amount);
  const p = exchanges.production;
  return [
    ...(p ? [{ key: "production", section: "product", kind: "process", own: true, index, ...named(info),
      amount: p.amount, unit: p.unit ?? info.unit, comment: p.comment, ex: p }] : []),
    ...exchanges.inputs.map((e, i) => ({ key: `p${i}`, section: inputSection(e), kind: "process", index: e.index, ...named(e),
      amount: e.amount, unit: e.unit, comment: e.comment, ex: e })),
    ...exchanges.flows.map((f, i) => ({ key: `f${i}`, section: f.resource ? "resource" : "emission", kind: "flow",
      index: f.index, ...namedFlow(f), amount: f.amount, unit: f.unit, comment: f.comment, ex: f })),
  ].map((r) => ({ ...r, shown: positive(r.section, r.amount ?? 0) }));
}
// The rows of a dataset being edited (``working``, see ``useWorking``), each in the place of the row of the built
// database (``built``) that stands for the same exchange, so that nothing moves when editing starts; the exchanges
// added come last in their section. What a row sorts and filters on is what the project holds (``amount``,
// ``comment``), so that no row moves while it is typed in; ``typed``: what is edited (null: removed).
function editedRows(info, working, built) {
  const { base, form } = working;
  const taken = new Set();
  const linkedTo = (r, database, code) => r.ex?.input?.[0] === database && r.ex.input[1] === code;
  // The built row, not taken yet, that passes ``test``; the one of the closest amount
  const take = (test, amount) => {
    let best = -1;
    const off = (i) => Math.abs(Math.abs(built[i].amount) - Math.abs(Number(amount)));
    built.forEach((r, i) => { if (!taken.has(i) && test(r) && (best < 0 || off(i) < off(best))) best = i; });
    if (best >= 0) taken.add(best);
    return best;
  };
  const productPlace = new Map((base?.products || []).map((p, i) => [p.code, take((r) => r.section === "product"
    && (base.products.length === 1 || linkedTo(r, working.entry.database, p.code)), p.amount)]).filter(([, at]) => at >= 0));
  const place = new Map((base?.exchanges || []).map((e) => [e.id, take((r) => r.section !== "product"
    && linkedTo(r, e.node.database, e.node.code), e.amount)]).filter(([, at]) => at >= 0));
  const mark = diffMarks(base, form);
  const keys = exchangeKeys(form);
  const nameOf = (section, node) => (section === "resource" || section === "emission"
    ? { kind: "flow", ...namedFlow(node) } : { kind: "process", ...named(node) });
  const rowOf = (e, held, at) => {
    const found = built[at];
    const same = !!found && linkedTo(found, e.node.database, e.node.code);  // not replaced by another
    return { section: e.section, ...(same ? { kind: found.kind, name: found.name, place: found.place, compartment: found.compartment, full: found.full,
      index: found.index, ex: found.ex }
      : { ...nameOf(e.section, e.node), ex: {} }), node: e.node, unit: e.node.unit,
      amount: held ? Number(held.amount) : null, shown: held ? Number(held.amount) : null, comment: held?.comment };
  };
  const products = form.products.map((p, i) => {
    const at = productPlace.get(p.code) ?? -1;
    const found = built[at];
    const held = base?.products.find((x) => x.code && x.code === p.code);
    const own = !found || !!found.own;
    return { key: `product:${p.code || i}`, section: "product", kind: "process", own, index: own ? undefined : found.index,
      name: found?.name ?? p.name, place: found?.place ?? processNames({ ...info, location: form.process.location }).qual, full: found?.full ?? p.name,
      ex: found?.ex || {}, product: p, productIndex: i, amount: held ? Number(held.amount) : null, shown: held ? Number(held.amount) : null,
      unit: p.unit, comment: held?.comment, typed: p, mark: mark(`product:${p.code || i}`), order: at >= 0 ? at : built.length + i };
  });
  const present = form.exchanges.map((e, i) => {
    const held = e.id ? base?.exchanges.find((x) => x.id === e.id) : null;
    const at = e.id ? place.get(e.id) ?? -1 : -1;
    // (an added one is keyed by its place: linked to another process, it stays the same row, with the focus)
    return { ...rowOf(e, held, at), key: e.id ? keys[i] : `new:${i}`, exchangeIndex: i, typed: e, mark: mark(keys[i]),
      order: at >= 0 ? at : (held ? 1e6 : 2e6) + i };
  });
  const removed = (base?.exchanges || []).filter((e) => !form.exchanges.some((x) => x.id === e.id)).map((e, i) => {
    const at = place.get(e.id) ?? -1;
    return { ...rowOf(e, e, at), key: `exchange:${e.id}`, typed: null, held: e, mark: "removed", order: at >= 0 ? at : 1e6 + i };
  });
  return [...products, ...present, ...removed].sort((a, b) => a.order - b.order);
}
// The name of a product being typed, in the place of the name and as wide as it; ``onDone()``: Enter, Esc, or left
function NameField({ value, onValue, onDone }) {
  const input = useRef(null);
  useEffect(() => { input.current.focus(); input.current.select(); }, []);
  const keys = (e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onDone(); } };
  return html`<span class="grow" data-value=${value} onKeyDownCapture=${keys} onFocusOut=${onDone}>
    <${Field} value=${value} label="Product name" size="1" inputRef=${input} onValue=${onValue} /></span>`;
}
// A row under a row of the list, across its columns. Its keys are its own; Esc: ``onLeave(row)``, the row above it
function DetailRow({ onLeave, children }) {
  const columns = useContext(ListColumnsContext);
  const leave = (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault(); e.stopPropagation();
    onLeave(e.currentTarget.previousElementSibling);
  };
  return html`<tr class="exchange-detail" onKeyDownCapture=${leave} onKeyDown=${(e) => e.stopPropagation()} onContextMenu=${(e) => e.stopPropagation()}>
    <td colspan=${columns?.length || 1}>${children}</td></tr>`;
}
// The keys of a row being edited and of the fields in it (not of the search in its name). On the row: → into its first
// field. In a field: ↑/↓, and Enter but in a comment, the same column of the row above or below; ← and → past the end
// of its text (or with all of it selected) the field before or after; Esc back to the row
const ROW_FIELDS = "td input.field, td textarea.field";
function rowFieldKeys(e) {
  const row = e.currentTarget, at = e.target;
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || at.closest(".node-field")) return;
  const fields = [...row.querySelectorAll(ROW_FIELDS)].filter((f) => !f.closest(".node-field"));
  const used = () => { e.preventDefault(); e.stopPropagation(); };
  const go = (to) => { if (!to) return; to.focus(); to.select(); to.scrollIntoView({ block: "nearest" }); };
  if (at === row) {
    if (e.key === "ArrowRight" && fields.length) { used(); go(fields.find((f) => !f.closest("td.name")) || fields[0]); }
    return;
  }
  if (!fields.includes(at)) return;
  const text = at.value, start = at.selectionStart, end = at.selectionEnd;
  const all = start === 0 && end === text.length;
  const suggests = at.getAttribute("role") === "combobox";  // ↑/↓ and Enter choose among its suggestions
  if (e.key === "Escape" && !(suggests && at.getAttribute("aria-expanded") === "true")) { used(); row.focus({ preventScroll: true }); return; }
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const right = e.key === "ArrowRight";
    if (!all && (right ? start !== text.length : end !== 0)) return;
    used();
    const next = fields[fields.indexOf(at) + (right ? 1 : -1)];
    if (next) go(next); else if (!right) row.focus({ preventScroll: true });
    return;
  }
  const down = e.key === "ArrowDown" || (e.key === "Enter" && at.tagName !== "TEXTAREA");
  if (suggests || !(down || e.key === "ArrowUp")) return;
  // in a comment of several lines, ↑/↓ move between them first
  if (at.tagName === "TEXTAREA" && !all && (down ? text.indexOf("\n", end) >= 0 : text.lastIndexOf("\n", start - 1) >= 0)) return;
  used();
  const column = at.closest("td").cellIndex;
  let other = row;
  const sibling = () => (down ? other.nextElementSibling : other.previousElementSibling);
  while ((other = sibling())) {
    const field = other.matches("tr.exchange") && other.cells[column]?.querySelector("input.field, textarea.field");
    if (field) { go(field); return; }
  }
}
// ``onOpen(row, e)``: the window of its process or flow; ``onExchange(row, e)``: its exchange window; ``onUse(row, inTab)``:
// Enter (double-click) on a process or a flow (Ctrl/⌘: in a new tab). Its keys are those of the lists of the windows (``windowKeys``, and in a
// tab the docked window's).
// Its columns after the name are chosen as in every list (right-click on the headers), kept in the browser under
// ``exchangeColumns``: the location or compartment after the name (``place``), the amount, the unit, the comment; the
// uncertainty, the pedigree and the formula are hidden at first. Right after the name of a row, its buttons: (i), its
// details (the exchange window).
// ``edit``: the dataset as it is edited (``useWorking``), in a window in edit mode (``windowKey``): the same list, the
// amount and the comment of every row typed in place. Each row shows ⇄ and ×: ⇄ (a double-click, Enter) searches
// another process or flow in the place of its name, filtered on its product (a flow: its name) to start with; × removes
// it. A right-click (Space) opens the window of its process or flow; no row is used in the tab. A product: a
// double-click types its name. The fields of an exchange open under its row only by its (i) (or i, which
// enters them), in a frame around both. One more exchange from the line under the list. Keys: ``rowFieldKeys``. With
// ``edit.readOnly``, the dataset as staged, read (a dataset window).
function ProcessExchanges({ index, info, exchanges, edit, windowKey, onOpen, onExchange, onUse }) {
  const ctx = useContext(EditorContext);
  const [unfolded, setUnfolded] = useState(null);  // the key of the row whose fields are open under it
  const focusNew = useRef(false);  // an exchange was added: its amount takes the focus
  const [naming, setNaming] = useState(null);  // the key of the row whose name is being searched (a product: typed)
  const namingRow = useRef(null);  // its row, which takes the focus back
  const windows = useContext(WindowsContext);
  const built = builtRows(index, info, exchanges);
  const rows = edit ? editedRows(info, edit, built) : built;
  const fields = !!edit && !edit.readOnly && !edit.locked && !edit.deleted;
  const layout = loadSetting("exchangeSections", "nested");
  const sections = (shown) => exchangeSections(shown, layout);
  if (!edit && !exchanges.available) return html`<p class="muted">${exchanges.pending
    ? "Reading the exchanges of the database (comments, uncertainty)… they show here in a moment."
    : "This model has no exchanges recorded: build it again to see them."}</p>`;
  // ---- what a row being edited shows in its cells
  const set = (r, values) => edit.change((form) => Object.assign(r.product ? form.products[r.productIndex] : form.exchanges[r.exchangeIndex], values));
  const several = edit?.form.products.length > 1;
  const users = edit ? usersOf(ctx, edit.read) : [];
  const inUse = (p) => !!p.code && users.some((u) => u.uses[1] === p.code);
  const toggle = (r) => setUnfolded((key) => (key === r.key ? null : r.key));
  // i: into what is open under the row
  const enter = (r, e) => {
    if (r.product || r.mark === "removed") return;
    const row = e.currentTarget;
    setUnfolded(r.key);
    requestAnimationFrame(() => requestAnimationFrame(() => row.nextElementSibling?.querySelector("input, textarea, button, select")?.focus()));
  };
  const rowProps = () => ({ onKeyDownCapture: rowFieldKeys });
  const kindOf = (r) => (r.kind === "flow" ? r.section : r.section === "waste" ? "waste" : "process");  // what its search looks through
  const keep = (e) => e.stopPropagation();  // a gesture in the field of a row is no gesture of the row
  const startNaming = (r) => {
    if (r.mark === "removed") return;
    namingRow.current = document.activeElement?.closest("tr.exchange");
    setNaming(r.key);
  };
  const stopNaming = () => {
    setNaming(null);
    const row = namingRow.current;
    requestAnimationFrame(() => { if (document.activeElement === document.body && row?.isConnected) row.focus({ preventScroll: true }); });
  };
  const remove = (r) => { setUnfolded(null); edit.change((f) => f.exchanges.splice(r.exchangeIndex, 1)); };
  const restore = (r) => edit.change((f) => f.exchanges.push(structuredClone(r.held)));
  const removeProduct = (r) => edit.change((f) => f.products.splice(r.productIndex, 1));
  // The name of a row; in edit mode, searched (a product: typed) once asked for (``startNaming``: ⇄, a double-click)
  const typing = (field) => html`<span class="node-field" onClick=${keep} onDblClick=${keep} onMouseDown=${keep} onContextMenu=${keep} onKeyDown=${keep}>${field}</span>`;
  // what the search starts from: the processes making its product, the flows of its name
  const startingFilters = (r) => {
    const { node } = r.typed;
    const [field, wanted] = r.kind === "flow" ? ["name", node.name] : ["reference_product", node.reference_product || node.name];
    return { ...emptyQuery(field, "contains"), conditions: [newCondition(field, "contains", wanted)] };
  };
  const nameCell = (r) => {
    if (r.mark === "removed") return html`<s>${r.name}</s>`;
    if (r.product) {
      return !fields ? html`${r.product.name}${several ? html` <span class="muted">${r.product.allocation} %</span>` : ""}` : html`
        <span class="product-fields">${naming === r.key
          ? typing(html`<${NameField} value=${r.product.name} onValue=${(name) => set(r, { name })} onDone=${stopNaming} />`)
          : r.product.name || html`<span class="muted">unnamed</span>`}
          ${several && html`<${Field} className="share-field" value=${r.product.allocation} label="Allocation %" onValue=${(allocation) => set(r, { allocation })} />%`}</span>`;
    }
    if (!fields || naming !== r.key) return r.name;
    return typing(html`<${NodePicker} folder=${ctx.origin.folder} project=${ctx.origin.project} kind=${kindOf(r)} value=${r.name} label=${`${r.kind === "flow" ? "Flow" : "Process"} of the exchange`}
      placeholder=${`${r.name}: type to search another ${r.kind === "flow" ? "flow" : "process"}`} startingFilters=${startingFilters(r)} autoFocus onClose=${stopNaming}
      onPick=${(node) => set(r, { node })} />`);
  };
  // The details of a row, its (i): the exchange window; in edit mode all its fields, under it
  const detailed = (r) => (fields ? !r.product && r.mark !== "removed" : !r.own && r.index !== undefined);
  const details = (r, e) => (fields ? toggle(r) : onExchange(r, e));
  // The buttons of a row, right after its name: (i) where it has details; in edit mode ⇄ and × on every row (a removed
  // one: ↺)
  const actions = (r) => {
    const button = (label, sign, run, disabled, rest = {}) => html`<button type="button" aria-label=${label} title=${label} disabled=${disabled} ...${rest}
      onClick=${(e) => { e.stopPropagation(); run(e); }} onDblClick=${(e) => e.stopPropagation()} onKeyDown=${(e) => e.stopPropagation()}>${sign}</button>`;
    const info = detailed(r) && (fields || onExchange) && button("The exchange: amount, comment, uncertainty, pedigree (i)", "i", (e) => details(r, e), false,
      { class: "info-btn", "aria-label": `Details of ${r.name}`, "aria-expanded": fields ? unfolded === r.key : undefined });
    if (!fields) return info ? html`<span class="row-actions">${info}</span>` : "";
    if (r.mark === "removed") return html`<span class="row-actions">${button("Put this exchange back", "↺", () => restore(r))}</span>`;
    if (r.product) {
      const kept = !several ? "A dataset keeps its product" : inUse(r.product) ? "Another dataset uses this product: it cannot be removed" : null;
      return html`<span class="row-actions">${button("A product is not swapped: double-click it to rename it", "⇄", () => {}, true)}
        ${button(kept || "Remove this co-product", "×", () => removeProduct(r), !!kept)}</span>`;
    }
    return html`<span class="row-actions">${info}
      ${button(r.kind === "flow" ? "Swap: search another flow (the rest of the exchange stays)" : "Swap: search another process (the rest of the exchange stays)", "⇄", () => startNaming(r))}
      ${button("Remove this exchange", "×", () => remove(r))}</span>`;
  };
  const amountCell = (r) => {
    if (r.mark === "removed") return html`<s>${fmtAmount(r.shown)}</s>`;
    if (!fields) return r.typed.amount === "" ? "–" : fmtAmount(Number(r.typed.amount));
    const fresh = !r.product && !r.typed.id && r.typed.amount === "";
    return html`<${Field} value=${r.typed.amount} label=${`Amount of ${r.name}`} onValue=${(amount) => set(r, { amount })}
      inputRef=${fresh ? (el) => { if (el && focusNew.current) { focusNew.current = false; el.focus(); } } : undefined} />`;
  };
  const unitCell = (r) => (fields && r.product ? html`<${UnitField} value=${r.product.unit} onValue=${(value) => set(r, { unit: value })} />` : unit(r.unit));
  const commentCell = (r) => (r.mark === "removed" || !fields ? oneLine(r.mark === "removed" ? r.comment : r.typed.comment)
    : html`<${Field} multiline value=${r.typed.comment} label=${`Comment on ${r.name}`} onValue=${(comment) => set(r, { comment })} />`);
  // The uncertainty and pedigree as typed: a click opens the fields of the exchange, where they are chosen
  const opened = (r, text, label) => (!fields ? text : html`<button type="button" class="link cell-open" aria-label=${`${label} of ${r.name}`}
    onClick=${(e) => { e.stopPropagation(); toggle(r); }}>${text || "—"}</button>`);
  const exchangeCell = (draw) => (r) => (r.product || r.mark === "removed" ? "" : draw(r));
  const uncertaintyCell = exchangeCell((r) => opened(r, uncertaintySummary(r.typed.uncertainty), "Uncertainty"));
  const pedigreeCell = exchangeCell((r) => opened(r, pedigreeText(r.typed.pedigree), "Pedigree"));
  const formulaCell = exchangeCell((r) => (!fields ? r.typed.formula
    : html`<${Field} value=${r.typed.formula} label=${`Formula of ${r.name}`} onValue=${(formula) => set(r, { formula })} />`));
  // Under a row: all the fields of its exchange (Esc: closed, the focus back on its row)
  const below = (r) => {
    if (!fields || unfolded !== r.key || r.product || r.mark === "removed") return null;
    return html`<${DetailRow} key=${r.key} onLeave=${(row) => { setUnfolded(null); row?.focus({ preventScroll: true }); }}>
      <${ExchangeEditor} exchange=${r.typed} held=${edit.base?.exchanges.find((x) => x.id === r.typed.id)} onChange=${(values) => set(r, values)} /><//>`;
  };
  // The window of the process or flow of a row being edited. A row linked since the build has no index: its process is
  // looked up by its database and code
  const see = async (r, at) => {
    const flow = r.kind === "flow";
    let found = r.index;
    if (found === undefined && !flow) {
      const is = (field) => ({ field, op: "eq", value: r.node[field] });
      const hit = await request("/api/search", { predicate: { all: [is("database"), is("code")] }, limit: 1 }).catch(() => null);
      found = hit?.results[0]?.index;
    }
    if (found === undefined) { window.alert(`${r.name} is not in the database as built: apply the changes and rebuild to see it.`); return; }
    windows.open({ ...(flow ? { flow: found } : { index: found, row: null }), x: at.x, y: at.y }, windowKey);
  };
  const openWindow = (r, e) => {
    if (r.product) return;  // the window being edited is its process's
    const box = e.currentTarget.getBoundingClientRect();  // (Space: under the row)
    see(r, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: box.left + 60, y: box.bottom });
  };
  // a row of the dataset with no process or flow of the built database (added, replaced) has no window to open
  const opens = (run) => run && ((r, e) => r.index !== undefined && run(r, e));
  const columns = [
    { key: "name", label: "Exchange", title: fields ? "Its process or flow: ⇄ or double-click to swap it, right-click for its window"
      : "Its process or flow: right-click for its window, double-click to use it in the tab; (i): the exchange (comment, uncertainty, pedigree)",
      value: (r) => r.name, tip: (r) => r.full, cell: edit ? nameCell : undefined, chip: actions },
    { key: "place", label: "Location / compartment", kind: "chip", title: "After the name: the location of a process, the compartment of a flow",
      value: (r) => r.place || "", cell: (r) => secondaryName(r.place) },
    { key: "amount", label: "Amount", kind: "num", format: fmtAmount, title: "As recorded in the dataset (waste and avoided products positive)", value: (r) => r.shown, cell: edit ? amountCell : undefined },
    { key: "unit", label: "Unit", kind: "unit", width: 72, value: (r) => unit(r.unit), cell: edit ? unitCell : undefined },
    { key: "comment", label: "Comment", width: 220, title: "Comment on the exchange, on one line (hover it for all of it)",
      value: (r) => oneLine(r.comment), tip: (r) => r.comment?.trim() || undefined, cell: edit ? commentCell : undefined },
    { key: "uncertainty", label: "Uncertainty", width: 200, hidden: true, title: "Uncertainty distribution recorded on the exchange", value: (r) => uncertaintyText(r.ex) || "", cell: edit ? uncertaintyCell : undefined },
    { key: "pedigree", label: "Pedigree", width: 90, hidden: true, title: "Pedigree scores of the exchange: reliability, completeness, time, geography, technology",
      value: (r) => pedigreeText(r.ex?.pedigree), tip: (r) => pedigreeTip((r.typed || r.ex)?.pedigree), cell: edit ? pedigreeCell : undefined },
    { key: "formula", label: "Formula", width: 140, hidden: true, title: "Formula of the amount, as recorded", value: (r) => r.ex?.formula || "", cell: edit ? formulaCell : undefined },
  ];
  return html`
    <${ListView} key=${`dataset-${index ?? "new"}-${layout}`} noun="exchange" rows=${rows} rowKey=${(r) => r.key} sections=${sections}
      className=${`exchange-list ${fields ? "fields" : ""}`} empty="The dataset records no exchange." match=${(r) => `${r.name} ${r.full} ${r.comment || ""}`}
      filter=${built.length ? built.length > 8 : undefined} rowClass=${(r) => `${r.mark || ""} ${fields && unfolded === r.key ? "unfolded" : ""}`}
      hint=${fields ? "Double-click or Enter: swap it (a product: rename it) · Right-click or Space: its window · →: its fields · i: its details" : undefined}
      onOpen=${fields ? openWindow : opens(onOpen)} onUse=${edit ? (fields ? startNaming : undefined) : opens(onUse)}
      onInfo=${fields ? enter : onExchange ? details : undefined} hasInfo=${detailed} infoButton=${false} below=${below}
      rowProps=${fields ? rowProps : undefined} rowIndent=${1}
      columns=${columns} columnsKey="exchangeColumns" />
    ${fields && html`<${AddExchange} working=${edit} onAdd=${() => { focusNew.current = true; }} />`}
    ${edit && !edit.readOnly && html`<${EditState} working=${edit} />`}`;
}
