// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The flow window and flow tab (glossary 1.3): its panels *Factors*, *Emitted by*, *Same substance* (Edit mode: js/flow-edit.js; its compare window: js/object-compare.js).
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { activityOf, request, useGet } from "./api.js";
import { count, fmt, fmtAmount, unit } from "./format.js";
import {
  dragProcess, EditorContext, PicksContext, TabUseContext, WindowsContext
} from "./state.js";
import { flowHeaderLine, flowTitleNames, methodLabel, methodTitle } from "./names.js";
import { FlowIcon } from "./icons.js";
import { EmptyState } from "./overlays.js";
import { PanelBar, useKeptScroll, usePanelScroll } from "./controls.js";
import { ListView } from "./list.js";
import { Window, windowKeys } from "./windows.js";
import { DetailRow, FlowExchange } from "./exchange-detail.js";
import { editKeys } from "./edit.js";
import { FlowForm, useFlowEdit } from "./flow-edit.js";

export {
  FlowTab
};

// The flow itself (``/api/flow``), asked again when the flow or the method changes
function useFlowInfo(index, method) {
  // The Brightway project the model was built from: the flow's metadata (CAS, synonyms…) of models built before
  // they were kept in the model
  const { origin } = useContext(EditorContext);
  const project = origin ? `&folder=${encodeURIComponent(origin.folder)}&project=${encodeURIComponent(origin.project)}` : "";
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (index == null) return;
    let live = true;
    setError(null);
    request(`/api/flow/${index}?method=${method}${project}`).then((i) => live && setInfo(i)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [index, method, project]);
  return { info: info?.index === index ? info : null, error };
}

const flowPanelsOf = (info) => (info ? [
  { id: "factors", label: "Factors", count: info.factors.length, icon: "factors" },
  { id: "emitters", label: info.resource ? "Taken by" : "Emitted by", count: info.emitters, icon: "emitters" },
  info.same_substance > 0 && { id: "same", label: "Same substance", count: info.same_substance, icon: "same" },
  { id: "metadata", label: "Information", icon: "information" },
].filter(Boolean) : []);

// The title of a flow: its icon, name and compartment (what the flow is, as the name: plain text) and, if it carries
// one, its location (a chip, as a process's); under it, its header line (*Settings* › *Names*; by default its kind and
// unit) (the ``head`` of its window header: see ``WindowHeader``)
function flowHead(info) {
  if (!info) return { name: "…" };
  const names = flowTitleNames(info);
  return {
    mark: html`<${FlowIcon} resource=${info.resource} size=${13} /> `, nameClass: "flow-title",
    name: html`${names.main}${names.qual && html`<span class="flow-compartment">, ${names.qual}</span>`}`,
    tip: [names.main, names.qual].filter(Boolean).join(", "),
    chips: info.location && html`<span class="loc-chip" title="Location of the flow">${info.location}</span>`,
    subtitle: flowHeaderLine(info),
  };
}

// The panels of a flow (window and tab): ``shown`` is the panel; ``onActivity(index, e)``: a process opened (its window),
// the (i) of an emitter: its exchange of this flow, under it; ``onFlow(index)``: another flow of
// the same substance; ``onModel(method, e)``: the impact model window of a method that characterises it (the cycle process →
// flow → model → flow…)
function FlowPanels({ info, shown, method, methods, scope, scoped, onActivity, onFlow, onModel, edit, body }) {
  const use = useContext(TabUseContext);  // a double-click (Enter) on a row
  const [all, setAll] = useState(false);
  const [detail, setDetail] = useState(null);  // the emitter whose exchange is open under it
  const root = scoped && scope ? `&root=${scope.index}&amount=${scope.amount ?? 1}` : "";
  const index = info.index;
  const emitters = useGet(`/api/flow/${index}/emitters?limit=${all ? 2000 : 50}${root}`, shown === "emitters");
  const same = useGet(`/api/flow/${index}/same-substance?method=${method}`, shown === "same");
  useEffect(() => { setAll(false); setDetail(null); }, [index]);
  const u = unit(info.unit);
  const error = emitters.error || same.error;
  const d = info.description || {};
  const inChain = scoped && scope;
  return html`
    <div class="info-body" ref=${body}>
      ${error && html`<div class="error">${error}</div>`}
      ${shown === "factors" && html`
        <section>
          <${ListView} key=${`factors-${index}`} columnsKey="flowFactorColumns" noun="model" empty="No method of this model characterises this flow."
            rows=${info.factors.map((f) => ({ ...f, label: methodTitle(methods[f.method]), unit: `${methods[f.method].unit} / ${u}` }))}
            rowKey=${(f) => f.method} rowClass=${(f) => (f.method === method ? "current" : "")}
            onOpen=${onModel ? (f, e) => onModel(f.method, e) : null} onUse=${use && ((f, inTab) => use.model(f.method, inTab))}
            columns=${[
              { key: "method", label: "Model", title: "The impact categories of the methods of this project that characterise the flow: open one for all its flows",
                value: (f) => f.label, tip: (f) => `${methods[f.method].name.join(" | ")} [${methods[f.method].unit}]: its impact model window` },
              { key: "cf", label: "Factor", kind: "num", value: (f) => f.cf, ...(edit?.factor ? { width: 130, cell: edit.factor } : {}) },
              { key: "unit", label: "Unit", kind: "unit", width: 150, value: (f) => f.unit },
            ]} />
        </section>`}
      ${shown === "emitters" && html`
        <section>
          ${!emitters.data ? html`<${EmptyState} busy>Reading the exchanges…<//>` : html`
            <${ListView} key=${`emitters-${index}`} columnsKey="emittersColumns" noun="process" empty="No process of the project has an exchange of this flow."
              rows=${emitters.data.emitters} rowKey=${(p) => p.index} drag=${(p) => dragProcess(p.index)}
              onOpen=${(p, e) => onActivity(p.index, e)} onInfo=${(p) => setDetail((k) => (k === p.index ? null : p.index))}
              rowClass=${(p) => (detail === p.index ? "unfolded" : "")}
              below=${(p) => detail === p.index && html`<${DetailRow} key=${`d:${p.index}`} onClose=${() => setDetail(null)}>
                <${FlowExchange} flows=${[index]} activities=${[p.index]} method=${method} /><//>`}
              onUse=${use && ((p, inTab) => use.process(p.index, inTab))}
              columns=${[
                { key: "name", label: "Process", value: (p) => p.name, chip: (p) => html`<span class="loc-chip">${p.location}</span>`,
                  tip: (p) => `${p.reference_product} | ${p.name} | ${p.location}` },
                { key: "per_unit", label: "Per unit", kind: "num", format: fmtAmount, title: "Amount per unit of the process's product, as in its dataset", value: (p) => p.per_unit },
                { key: "unit", label: "Unit", kind: "unit", value: (p) => `${u}/${unit(p.unit)}` },
                ...(inChain ? [
                  { key: "amount", label: "In chain", kind: "num", format: fmtAmount, title: `In the product system of ${scope.name} (B·s)`, value: (p) => p.amount || null },
                  { key: "chain_unit", label: "Unit", kind: "unit", value: (p) => (p.amount ? u : "") },
                  { key: "share", label: "Share", kind: "share", title: "Share of the amount in the product system", value: (p) => p.share || null },
                ] : []),
              ]}
              more=${emitters.data.count > emitters.data.emitters.length && !all
                && html`<button class="link" onClick=${() => setAll(true)}>Show all ${emitters.data.count}</button>`} />`}
        </section>`}
      ${shown === "same" && html`
        <section>
          ${!same.data ? html`<${EmptyState} busy>…<//>` : html`
            <p class="muted">${info.name} in each compartment of the model, with its factor in ${methodLabel(methods[method])}: a factor in one
              and none in another often means a method that does not cover a compartment.</p>
            <${ListView} key=${`same-${index}`} columnsKey="sameSubstanceColumns" noun="flow" rows=${same.data.flows} rowKey=${(f) => f.flow} rowClass=${(f) => (f.current ? "current" : "")}
              onOpen=${(f, e) => !f.current && onFlow(f.flow, e)} onUse=${use && ((f, inTab) => use.flow({ flow: f.flow }, inTab))}
              columns=${[
                { key: "compartment", label: "Compartment", value: (f) => f.compartment || "–",
                  chip: (f) => (f.current ? html`<span class="muted">this flow</span>` : "") },
                { key: "emitters", label: "Processes", kind: "num", format: String, title: "Processes with an exchange of it", value: (f) => f.emitters },
                { key: "cf", label: "Factor", kind: "num", value: (f) => (f.cfs[0] === 0 ? null : f.cfs[0]),
                  cell: (f) => (f.cfs[0] === 0 ? html`<span class="muted">none</span>` : fmt(f.cfs[0])) },
                { key: "unit", label: "Unit", kind: "unit", width: 150, value: (f) => (f.cfs[0] === 0 ? "" : `${methods[method].unit} / ${u}`) },
              ]} />`}
        </section>`}
      ${shown === "metadata" && edit?.working && html`<${FlowForm} working=${edit.working} info=${info} />`}
      ${shown === "metadata" && !edit?.working && html`
        <section>
          <table class="kv">
            <tr><th>Name</th><td>${info.name}</td></tr>
            ${d.cas && html`<tr><th>CAS number</th><td class="mono">${d.cas}</td></tr>`}
            ${d.formula && html`<tr><th>Formula</th><td class="mono">${d.formula}</td></tr>`}
            ${d.synonyms && html`<tr><th>Synonyms</th><td>${d.synonyms.join("; ")}</td></tr>`}
            ${info.database && html`<tr><th>Biosphere database</th><td>${info.database}</td></tr>`}
            <tr><th>Compartment</th><td>${info.compartment || "–"}</td></tr>
            <tr><th>Subcompartment</th><td>${info.subcompartment || "–"}</td></tr>
            <tr><th>Location</th><td>${info.location || html`<span class="muted">none (the flow carries no location)</span>`}</td></tr>
            <tr><th>Unit</th><td>${info.unit}</td></tr>
            <tr><th>Type</th><td>${info.resource ? "Resource (from nature)" : "Emission (to nature)"}</td></tr>
            ${d.comment && html`<tr><th>Comment</th><td>${d.comment}</td></tr>`}
            ${info.id && html`<tr><th>Database id</th><td class="mono">${info.id}</td></tr>`}
          </table>
          ${!d.cas && !d.synonyms && html`<p class="text muted">No CAS number or synonym: the biosphere record has none, or the model was
            built before they were kept and is not opened from its Brightway project (rebuild it, or open it from <i>Projects</i>).</p>`}
        </section>`}
    </div>`;
}

// The flow window (Space on a flow; no exchange data: that is i), floating or ``docked`` (a flow tab, ``FlowTab``,
// which keeps its flow and panel: ``current`` / ``setCurrent``, ``panel`` / ``setPanel``). ``target.flows``: several
// flows of one substance (compartment chips). Floating, it docks: the dock icon of its header, Ctrl/⌘+Enter, or dragged
// by its header to a tab bar or the edge of a pane (``onOpenTab``). Its panels open: a process (``onOpen(index, e)``), an
// impact model (``onModel(method, e)``), another flow of the same substance
// (``onFlow(index, e)``; by default it replaces this one, in place). ``onInfo(info)``: the flow, once read.
function FlowWindow({ target, windowKey, win, docked, current: keptFlow, setCurrent: setKeptFlow, panel, setPanel, onInfo, method, methods, chartMethods, scope,
  onClose, onOpen, onModel, onFlow, onOpenTab, onBack }) {
  const [ownFlow, setOwnFlow] = useState(target.flow);
  const [ownPanel, setOwnPanel] = useState(target.tab || null);
  const [current, setCurrent] = setKeptFlow ? [keptFlow, setKeptFlow] : [ownFlow, setOwnFlow];
  const [tab, setTab] = setPanel ? [panel, setPanel] : [ownPanel, setOwnPanel];
  const scoped = !!scope;  // opened from a process tab: its panels are in that product system
  useEffect(() => { setOwnFlow(target.flow); setOwnPanel(target.tab || null); }, [target.flow, target.x, target.y]);
  const { info, error } = useFlowInfo(current, method);
  const windows = useContext(WindowsContext);
  const edit = useFlowEdit(info, windowKey, methods);
  useEffect(() => { if (info) onInfo?.(info); }, [info]);
  const tabs = flowPanelsOf(info);
  const shown = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id;
  const body = useRef(null);
  usePanelScroll(body, shown, current);  // each panel where it was left; another flow: from the top
  const asTab = !docked && info && onOpenTab ? (place) => {
    onOpenTab({ flow: current, name: info.name, place: info.place, unit: info.unit, resource: info.resource, scope: scoped ? scope : null }, place);
    onClose();
  } : null;
  // Docked: ↑ on the first row goes back to the active panel of its panel bar, and nothing closes it
  const keys = windowKeys({ tabs, shown, setTab, body, onClose: docked ? () => {} : onClose,
    toTabs: docked ? () => body.current?.closest(".window")?.querySelector(".panel-bar button.active")?.focus() : undefined });
  return html`
    <${Window} docked=${docked} target=${target} win=${win} label="Flow" className=${`flow-window ${edit.editing ? "editing" : ""}`} width=${720} onClose=${onClose} onBack=${onBack}
      onDock=${asTab} edit=${edit.button}
      compare=${info && windowKey ? { run: () => windows.compare(windowKey),
        title: "Compare (c): this flow beside the other open ones, in a compare window" } : null}
      onKeyDown=${(e) => {
        // Ctrl/⌘+Enter: the flow in a new tab
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && asTab) { e.preventDefault(); e.stopPropagation(); asTab(); return; }
        editKeys(edit.button, keys)(e);
      }}
      head=${{ ...flowHead(info), ...(edit.staged || edit.locked ? { chips: html`${flowHead(info).chips}
        ${edit.staged && html`<span class="chip">changes staged</span>`}${edit.locked && html`<span class="chip" title="Its database is locked">🔒 locked</span>`}` } : {}),
        extra: target.flows?.length > 1 && html`
        <div class="flow-compartments" role="group" aria-label="Compartment">${target.flows.map((f, i) => html`
          <button class=${`chip ${f === current ? "active" : ""}`} onClick=${() => setCurrent(f)}>${target.labels?.[i] || `flow ${i + 1}`}</button>`)}</div>` }}>
      ${error && html`<div class="error">${error}</div>`}
      ${info && html`
        <${PanelBar} panels=${tabs} current=${shown} setCurrent=${setTab} label="Panels of the flow" />
        <${FlowPanels} info=${info} shown=${shown} method=${method} methods=${methods} chartMethods=${chartMethods} scope=${scope} scoped=${scoped}
          onActivity=${onOpen} onFlow=${onFlow || setCurrent} onModel=${onModel} edit=${edit} body=${body} />`}
    <//>`;
}

// A flow as a tab: its flow window docked in the pane (no tree). Its state: { flow: { flow, name, place, unit, resource,
// scope, tab } }. It has floating windows of its own, as a process tab: a process or a model opened from
// its panels (and the impact model window of the Methods panel while it has the focus), followed from one to the next
// in one history.
function FlowTab({ id, info: model, initial, visible, onSave, onTitle, onOpenTab, onReplace, onBack, float }) {
  const picks = useContext(PicksContext);
  const windows = useContext(WindowsContext);
  // A link of the window: floating, it shows it in place (← comes back); docked, in a floating window
  const openLink = (target) => (float ? float.follow(target) : windows.open(target, id));
  const start = initial?.state?.flow || initial?.flow;
  const [current, setCurrent] = useState(start.flow);
  const [scope] = useState(start.scope || null);
  const scoped = !!start.scope;
  const [tab, setTab] = useState(start.tab || null);
  const [info, setInfo] = useState(null);  // the flow, as its window read it (``onInfo``)
  useEffect(() => {
    if (!info) return;
    const flow = { flow: current, name: info.name, place: info.place, unit: info.unit, resource: info.resource, scope: scoped ? scope : null, tab };
    onSave(id, { flow });
    onTitle(id, { name: info.name, location: info.place, flow: current, resource: info.resource });
  }, [info, scoped, tab]);
  const at = (e) => ({ x: e?.clientX ?? window.innerWidth / 3, y: e?.clientY ?? 120 });
  // A double-click (Enter) on a row: what it names takes the place of this flow (← comes back); Ctrl/⌘: a new tab
  const open = (inTab) => (inTab ? onOpenTab : onReplace);
  const use = {
    process: (index, inTab) => activityOf(index, picks.method).then((found) => { open(inTab)(id, found); }).catch(() => {}),
    flow: (target, inTab) => open(inTab)(id, { ...target, scope: scoped ? scope : null, tab }),
    model: (method, inTab) => open(inTab)(id, { model: { method } }),
  };
  const view = useRef(null);
  useKeptScroll(view, visible);  // behind another tab, it keeps where its parts were scrolled
  return html`
    <${TabUseContext.Provider} value=${use}>
    <div class="tab-view" ref=${view} style=${{ display: visible ? "" : "none" }}>
      <${FlowWindow} docked=${!float} windowKey=${float?.key ?? id} target=${{ flow: start.flow, flows: start.flows, labels: start.labels, ...(float ? float.target : {}) }}
        win=${float?.win} onClose=${float?.onClose} onBack=${onBack || float?.onBack} onOpenTab=${float ? (root, place) => float.onDock(place) : undefined}
        current=${current} setCurrent=${setCurrent} panel=${tab} setPanel=${setTab} onInfo=${setInfo}
        method=${start.method ?? picks.method} methods=${model.methods} chartMethods=${picks.chartMethods} scope=${scope}
        onFlow=${(flow, e) => openLink({ flow, ...at(e) })}
        onOpen=${(index, e) => openLink({ index, row: null, ...at(e) })}
        onModel=${(category, e) => openLink({ category, ...at(e) })} />
    </div>
    <//>`;
}
