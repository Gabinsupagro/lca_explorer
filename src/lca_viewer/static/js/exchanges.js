// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Exchanges: their metadata (uncertainty, pedigree), the exchange window, the *Exchanges* panel.
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { request } from "./api.js";
import { fmt, fmtAmount, plural, unit } from "./format.js";
import { loadSetting } from "./prefs.js";
import { flowTitleNames, processNames } from "./names.js";
import { fromNature } from "./rows.js";
import { FlowIcon } from "./icons.js";
import { ListView } from "./list.js";
import { FloatingWindow, windowKeys } from "./windows.js";
import { AddExchange, DATASET_SECTIONS, diffMarks, EditState, exchangeKeys, Field, usersOf } from "./edit.js";
import { EditorContext } from "./state.js";
import { NodePicker } from "./search.js";
import { ProcessWindow } from "./process-window.js";

export {
  ExchangeMeta, ExchangeWindow, hasExchangeMeta, NO_ROWS, ProcessExchanges, suppliedTo, uncertaintyText
};

// ---------------------------------------------------------------- chart panel
// ---------------------------------------------------------------- exchange metadata (info window)
// Brightway's uncertainty type ids (stats_arrays)
const UNCERTAINTY_TYPES = ["undefined", "none", "lognormal", "normal", "uniform", "triangular", "Bernoulli",
  "discrete uniform", "Weibull", "gamma", "beta", "generalized extreme value", "Student's t"];
const PEDIGREE = [["reliability", "reliability"], ["completeness", "completeness"], ["temporal correlation", "time"],
  ["geographical correlation", "geography"], ["further technological correlation", "technology"]];

function uncertaintyText(e) {
  const type = e["uncertainty type"];
  if (type === undefined || type <= 1) return null;
  if (type === 2 && e.scale !== undefined) {
    const basic = e["scale without pedigree"];
    return `lognormal, σ = ${fmt(e.scale)} (GSD² = ${fmt(Math.exp(2 * e.scale))})${basic ? `; basic σ = ${fmt(basic)}` : ""}`;
  }
  if (type === 3 && e.scale !== undefined) return `normal, sd = ${fmt(e.scale)}`;
  const params = [["min", e.minimum], [type === 5 ? "mode" : "loc", type === 4 ? undefined : e.loc], ["max", e.maximum],
    ["scale", type === 5 ? undefined : e.scale], ["shape", e.shape]].filter(([, v]) => v !== undefined);
  return `${UNCERTAINTY_TYPES[type] ?? `type ${type}`}${params.length ? `: ${params.map(([k, v]) => `${k} ${fmt(v)}`).join(", ")}` : ""}`;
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
          ${PEDIGREE.map(([k, label]) => `${label} ${e.pedigree[k] ?? "–"}`).join(" · ")}</td></tr>`}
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
const pedigreeText = (e) => (e?.pedigree ? PEDIGREE.map(([k]) => e.pedigree[k] ?? "–").join(",") : "");
const pedigreeTip = (e) => (e?.pedigree ? PEDIGREE.map(([k, label]) => `${label} ${e.pedigree[k] ?? "–"}`).join(" · ") : undefined);
// The sections of the default layout ("nested", the Exchanges panel's setting): the technosphere (products, inputs,
// waste to treatment, avoided products) and the elementary flows (resources as inputs, emissions as outputs,
// one sub-section per compartment, air, water and soil first). The sections of the form are ``EXCHANGE_SECTIONS``.
// A section with no row is dropped; a parent counts the rows of its children.
const COMPARTMENT_ORDER = ["air", "water", "soil"];
const compartmentRank = (c) => (!c ? 99 : COMPARTMENT_ORDER.includes(c.toLowerCase()) ? COMPARTMENT_ORDER.indexOf(c.toLowerCase()) : 50);
function exchangeSections(shown, layout) {
  const of = (section) => shown.filter((r) => r.section === section);
  if (layout === "form") return EXCHANGE_SECTIONS.map(([key, label]) => ({ key, label, items: of(key) })).filter((s) => s.items.length);
  const emissions = of("emission");
  const compartments = [...new Set(emissions.map((r) => r.compartment || ""))]
    .sort((a, b) => compartmentRank(a) - compartmentRank(b) || a.localeCompare(b));
  const all = [
    { key: "tech", label: "Technosphere", items: [] },
    { key: "tech:product", label: "Products", parent: "tech", depth: 1, items: of("product") },
    { key: "tech:in", label: "Inputs", parent: "tech", depth: 1, items: of("technosphere") },
    { key: "tech:waste", label: "Outputs (waste)", parent: "tech", depth: 1, items: of("waste") },
    { key: "tech:avoided", label: "Avoided products", parent: "tech", depth: 1, items: of("avoided") },
    { key: "elem", label: "Elementary", items: [] },
    { key: "elem:in", label: "Inputs", parent: "elem", depth: 1, items: of("resource") },
    { key: "elem:out", label: "Outputs", parent: "elem", depth: 1, items: [] },
    ...compartments.map((c) => ({ key: `elem:out:${c}`, label: c ? `${c.charAt(0).toUpperCase()}${c.slice(1)}` : "No compartment",
      parent: "elem:out", depth: 2, items: emissions.filter((r) => (r.compartment || "") === c) })),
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
    ...exchanges.flows.map((f, i) => ({ key: `f${i}`, section: fromNature(f.categories?.[0]) ? "resource" : "emission", kind: "flow",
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
    return { ...rowOf(e, held, at), key: keys[i], exchangeIndex: i, typed: e, mark: mark(keys[i]),
      order: at >= 0 ? at : (held ? 1e6 : 2e6) + i };
  });
  const removed = (base?.exchanges || []).filter((e) => !form.exchanges.some((x) => x.id === e.id)).map((e, i) => {
    const at = place.get(e.id) ?? -1;
    return { ...rowOf(e, e, at), key: `exchange:${e.id}`, typed: null, held: e, mark: "removed", order: at >= 0 ? at : 1e6 + i };
  });
  return [...products, ...present, ...removed].sort((a, b) => a.order - b.order);
}
// ``onOpen(row, e)``: the window of its process or flow; ``onExchange(row, e)``: its exchange window; ``onUse(row, inTab)``:
// Enter (double-click) on a process or a flow (Ctrl/⌘: in a new tab). Its keys are those of the lists of the windows (``windowKeys``, and in a
// tab the docked window's).
// Its columns after the name are chosen as in every list (right-click on the headers), kept in the browser under
// ``exchangeColumns``: the location or compartment after the name (``place``), the amount, the unit, the comment; the
// uncertainty, the pedigree and the formula are hidden at first.
// ``edit``: the dataset as it is edited (``useWorking``), in a window in edit mode: the same list, its amounts, comments,
// uncertainty (SD²) and products typed in place, a row's *replace* and × at the right of its name, one more exchange
// from the line under the list. With ``edit.readOnly``, the dataset as staged, read (a dataset window).
function ProcessExchanges({ index, info, exchanges, edit, onOpen, onExchange, onUse }) {
  const ctx = useContext(EditorContext);
  const [replacing, setReplacing] = useState(null);  // the key of the row whose process or flow is being replaced
  const focusNew = useRef(false);  // an exchange was added: its amount takes the focus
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
  const nameCell = (r) => {
    if (r.mark === "removed") return html`<s>${r.name}</s>`;
    if (r.product) {
      return !fields ? html`${r.product.name}${several ? html` <span class="muted">${r.product.allocation} %</span>` : ""}` : html`
        <span class="product-fields"><${Field} value=${r.product.name} label="Product name" onValue=${(name) => set(r, { name })} />
          ${several && html`<${Field} className="share-field" value=${r.product.allocation} label="Allocation %" onValue=${(allocation) => set(r, { allocation })} />%`}</span>`;
    }
    if (fields && replacing === r.key) {
      return html`<span class="replace-picker" onClick=${(e) => e.stopPropagation()} onKeyDown=${(e) => { e.stopPropagation(); if (e.key === "Escape") setReplacing(null); }}>
        <${NodePicker} folder=${ctx.origin.folder} project=${ctx.origin.project} kind=${r.kind === "flow" ? r.section : "process"}
          placeholder=${`Replace ${r.typed.node.name} by…`} onPick=${(node) => { set(r, { node }); setReplacing(null); }} />
        <button class="link" onClick=${() => setReplacing(null)}>cancel</button></span>`;
    }
    return r.name;
  };
  // The buttons of a row, over the right of its name while it is pointed at: they take no room
  const actions = (r) => {
    if (!fields) return "";
    const button = (label, sign, run, disabled) => html`<button type="button" aria-label=${label} title=${label} disabled=${disabled}
      onClick=${(e) => { e.stopPropagation(); run(); }} onDblClick=${(e) => e.stopPropagation()} onKeyDown=${(e) => e.stopPropagation()}>${sign}</button>`;
    if (r.mark === "removed") {
      return html`<span class="row-actions shown">${button("Put this exchange back", "↺", () => edit.change((f) => f.exchanges.push(structuredClone(r.held))))}</span>`;
    }
    if (r.product) {
      return several ? html`<span class="row-actions">${button(inUse(r.product) ? "Another dataset uses this product: it cannot be removed" : "Remove this co-product",
        "×", () => edit.change((f) => f.products.splice(r.productIndex, 1)), inUse(r.product))}</span>` : "";
    }
    return replacing === r.key ? "" : html`<span class="row-actions">
      ${button(`Replace: link this exchange to another ${r.kind} (its amount, comment and uncertainty stay)`, "⇄", () => setReplacing(r.key))}
      ${button("Remove this exchange", "×", () => { setReplacing(null); edit.change((f) => f.exchanges.splice(r.exchangeIndex, 1)); })}</span>`;
  };
  const amountCell = (r) => {
    if (r.mark === "removed") return html`<s>${fmtAmount(r.shown)}</s>`;
    if (!fields) return r.typed.amount === "" ? "–" : fmtAmount(Number(r.typed.amount));
    const fresh = !r.product && !r.typed.id && r.typed.amount === "";
    return html`<${Field} value=${r.typed.amount} label=${`Amount of ${r.name}`} onValue=${(amount) => set(r, { amount })}
      inputRef=${fresh ? (el) => { if (el && focusNew.current) { focusNew.current = false; el.focus(); } } : undefined} />`;
  };
  const unitCell = (r) => (fields && r.product ? html`<${Field} value=${r.product.unit} label="Unit" list="bw-units" onValue=${(value) => set(r, { unit: value })} />` : unit(r.unit));
  const commentCell = (r) => (r.mark === "removed" || !fields ? oneLine(r.mark === "removed" ? r.comment : r.typed.comment)
    : html`<${Field} multiline value=${r.typed.comment} label=${`Comment on ${r.name}`} onValue=${(comment) => set(r, { comment })} />`);
  // the lognormal uncertainty is typed; another kind is shown, and kept
  const uncertaintyCell = (r) => {
    const recorded = uncertaintyText(r.ex) || "";
    if (r.product || r.mark === "removed" || r.ex?.["uncertainty type"] > 2) return recorded;
    if (!fields) return r.typed.sd2 ? `lognormal, SD² = ${r.typed.sd2}` : "";
    return html`<span class="sd2-field">SD² <${Field} value=${r.typed.sd2} label=${`SD² of ${r.name}`} placeholder="—" onValue=${(sd2) => set(r, { sd2 })} /></span>`;
  };
  const columns = [
    { key: "name", label: "Exchange", title: "Its process or flow: right-click for its window, double-click to use it in the tab; (i): the exchange (comment, uncertainty, pedigree)",
      value: (r) => r.name, tip: (r) => r.full, cell: edit ? nameCell : undefined, chip: edit ? actions : undefined },
    { key: "place", label: "Location / compartment", kind: "chip", title: "After the name: the location of a process, the compartment of a flow",
      value: (r) => r.place || "", cell: (r) => (!r.place ? "" : r.kind === "flow" ? html` <span class="muted small">${r.place}</span>` : html` <span class="loc-chip">${r.place}</span>`) },
    { key: "amount", label: "Amount", kind: "num", format: fmtAmount, title: "As recorded in the dataset (waste and avoided products positive)", value: (r) => r.shown, cell: edit ? amountCell : undefined },
    { key: "unit", label: "Unit", kind: "unit", width: 72, value: (r) => unit(r.unit), cell: edit ? unitCell : undefined },
    { key: "comment", label: "Comment", width: 220, title: "Comment on the exchange, on one line (hover it for all of it; i: the exchange window)",
      value: (r) => oneLine(r.comment), tip: (r) => r.comment?.trim() || undefined, cell: edit ? commentCell : undefined },
    { key: "uncertainty", label: "Uncertainty", width: 200, hidden: true, title: "Uncertainty distribution recorded on the exchange", value: (r) => uncertaintyText(r.ex) || "", cell: edit ? uncertaintyCell : undefined },
    { key: "pedigree", label: "Pedigree", width: 90, hidden: true, title: "Pedigree scores of the exchange: reliability, completeness, time, geography, technology",
      value: (r) => pedigreeText(r.ex), tip: (r) => pedigreeTip(r.ex) },
    { key: "formula", label: "Formula", width: 140, hidden: true, title: "Formula of the amount, as recorded", value: (r) => r.ex?.formula || "" },
  ];
  // a row of the dataset with no process or flow of the built database (added, replaced) has no window to open
  const opens = (run) => run && ((r, e) => r.index !== undefined && run(r, e));
  return html`
    <${ListView} key=${`dataset-${index ?? "new"}-${layout}`} noun="exchange" rows=${rows} rowKey=${(r) => r.key} sections=${sections}
      className=${`exchange-list ${fields ? "fields" : ""}`} empty="The dataset records no exchange." match=${(r) => `${r.name} ${r.full} ${r.comment || ""}`}
      filter=${built.length ? built.length > 8 : undefined} rowClass=${(r) => r.mark || ""}
      onOpen=${opens(onOpen)} onInfo=${onExchange} hasInfo=${(r) => !r.own && r.index !== undefined} onUse=${opens(onUse)} columns=${columns} columnsKey="exchangeColumns" />
    ${fields && html`<${AddExchange} working=${edit} onAdd=${() => { focusNew.current = true; }} />`}
    ${edit && !edit.readOnly && html`<${EditState} working=${edit} />`}`;
}
