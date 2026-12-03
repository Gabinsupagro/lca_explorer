// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The impact model window and tab: its flows, factors, *Unlinked flows* (Edit mode: js/model-edit.js; its compare window: js/object-compare.js).
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { activityOf, useRequest } from "./api.js";
import { count, downloadCsv, fmt, unit } from "./format.js";
import { PicksContext, TabUseContext, WindowsContext } from "./state.js";
import { familyKey, methodLabel, methodTitle } from "./names.js";
import { ModelIcon } from "./icons.js";
import { EmptyState, Popover } from "./overlays.js";
import { Fold, useKeptScroll } from "./controls.js";
import { ListView } from "./list.js";
import { Window, windowKeys } from "./windows.js";
import { editKeys } from "./edit.js";
import { useModelEdit } from "./model-edit.js";

export {
  CATEGORY_LIMIT, CATEGORY_ORGANIZE, ModelTab, modelTitle, organizeFlows, UnlinkedFlows
};

const CATEGORY_LIMIT = 300;  // rows drawn before "Show all"
// How the rows of the impact model window can be arranged: each flow keeps its row; sections gather the flows of a substance,
// a compartment or a location under a header, in the order of their first (largest) flow; *no location* last
const CATEGORY_ORGANIZE = [
  ["", "Factor", "One list, the largest relative factor first"],
  ["name", "Substance", "A section per substance: its flows in each compartment"],
  ["top", "Compartment", "A section per compartment (air, water, soil, natural resource…)"],
  ["sub", "Subcompartment", "A section per compartment and subcompartment"],
  ["location", "Location", "A section per location of the flows (regionalised flows, as LC-IMPACT or IMPACT World+ make); the flows without one under \"no location\", last"],
];
function organizeFlows(items, by) {
  if (!by) return null;
  const key = (it) => (by === "name" ? `${it.name}\u0000${it.unit}` : by === "top" ? it.top || "" : by === "location" ? it.location || ""
    : `${it.top || ""}\u0000${it.sub || ""}`);
  const label = (it) => (by === "name" ? it.name : by === "top" ? it.top || "(unspecified)" : by === "location" ? it.location || "no location"
    : [it.top, it.sub || "unspecified"].filter(Boolean).join(" · "));
  const sections = new Map();
  for (const it of items) {
    const k = key(it);
    if (!sections.has(k)) sections.set(k, { key: k, label: label(it), unit: it.unit, items: [] });
    sections.get(k).items.push(it);
  }
  const list = [...sections.values()];
  return by === "location" ? [...list.filter((s) => s.key), ...list.filter((s) => !s.key)] : list;
}

// The factors of the model(s) of a window on flows that are not in it (dropped by the calculation, recorded when the
// model is built): folded under the table, each with what the model has under that name. ``sides``: [{ key, tag, m (the
// method), data: { count, items } }], several in a compare window, each row tagged with its own
function UnlinkedFlows({ sides, open, setOpen, words }) {
  const several = sides.length > 1;
  const rows = sides.flatMap((s) => s.data.items.map((it) => ({ ...it, side: s })))
    .filter((it) => words.every((w) => `${it.name} ${it.compartment}`.toLowerCase().includes(w)));
  const summary = sides.map((s) => `${several ? `${s.tag} ` : ""}${s.data.count}`).join(" · ");
  const match = (it) => (it.match_kind === "same" ? html`<span title="A flow of the model has the same name and compartments (another biosphere version?)">same flow</span>`
    : it.match_kind === "name" ? html`<span title=${`A flow of the model has the same name: ${it.match.name} (${it.match.compartment})`}>same name · <span class="muted">${it.match.compartment}</span></span>`
    : html`<span class="muted">–</span>`);
  const tag = (side) => several && html`<span class=${`role-tag ${side.tag === "ref." ? "ref" : "comp"}`}>${side.tag}</span> `;
  return html`
    <${Fold} className="model-unlinked" title="Unlinked flows" shown=${open} setShown=${setOpen} count=${summary}
      tip="Factors of the impact model on flows that no process of the project exchanges: the calculation drops them">
        <${ListView} columnsKey="unlinkedColumns" noun="factor" filter=${false} rows=${rows} rowKey=${(it) => `${it.side.key}:${it.name}:${it.compartment}`}
          empty="No factor on a flow outside the model."
          columns=${[
            { key: "name", label: "Flow", value: (it) => `${it.name} ${it.compartment}`,
              cell: (it) => html`${tag(it.side)}${it.name} <span class="muted">${it.compartment}</span>` },
            { key: "cf", label: "Factor", kind: "num", value: (it) => it.cf },
            { key: "unit", label: "Unit", kind: "unit", width: 150, value: (it) => `${it.side.m.unit} / ${unit(it.unit)}` },
            { key: "match", label: "In the model", width: 170, title: "What the model has under that name", value: (it) => it.match_kind || "", cell: match },
          ]} />
        ${sides.some((s) => s.data.count > s.data.items.length) && html`<p class="note">The largest ${sides[0].data.items.length} of each method.</p>`}
    <//>`;
}

// The **impact model window**: a model (an impact category of an LCIA method, e.g. the climate change of EF v3.1) seen from its
// elementary flows, in the whole database: the flows of the model that it characterises, their factor, the factor
// relative to the largest one of the same unit and how many processes emit them directly. *Organize by* arranges them in
// sections (substance, compartment, location). Its compare icon (c) opens a compare window of impact models; its pencil
// (e) edits a model of the methods library (``useModelEdit``). A flow's right-click (Space): its window
// (``onFlow(target, event)``); its double-click (Enter): its flow tab (``TabUseContext``). Drawn in its window
// (``ModelWindow``, floating or docked in a model tab): ``frame({ head, menu, edit, body, state, children })`` draws the
// window around it (``body``: the ref of the scrolling list, for the keys; ``state``: { method, organize }, what a tab
// keeps). ``initial``: { organize } it starts with; ``onState``: it changed. ``windowKey``: the window, for its pencil.
// Not in the product system of the process of the tab, for now: a floating window would follow the focus of the tab.
function ModelView({ info, method, windowKey, initial = {}, onState, onFlow, frame }) {
  const use = useContext(TabUseContext);  // a double-click (Enter) on a flow
  const methods = info.methods;
  const [organize, setOrganize] = useState(initial.organize || "");
  const [filter, setFilter] = useState("");
  const [outside, setOutside] = useState(false);  // the factors on flows not in the model, unfolded
  useEffect(() => { onState?.({ organize }); }, [organize]);
  const { data, error } = useRequest("/api/category", { method });
  const body = useRef(null);
  const a = methods[method];
  const edit = useModelEdit(a, windowKey);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const items = data ? data.items : [];
  // Organize by location: models built before the flows kept their location cannot (the option is hidden)
  const located = !!data?.locations;
  const by = organize === "location" && !located ? "" : organize;
  // its window shows its factor in this model, not in the method of the tab
  const flowTarget = (it) => ({ flow: it.flows[0], flows: it.flows, labels: it.compartments, method });
  const shownItems = items.filter((it) => words.every((w) => `${it.name} ${it.compartment} ${it.location || ""}`.toLowerCase().includes(w)));
  const csv = () => downloadCsv(`model-${methodLabel(a).replace(/[^\w-]+/g, "_")}.csv`,
    ["name", "compartment", ...(located ? ["location"] : []), "unit", "factor", "relative", "emitters"],
    shownItems.map((it) => [it.name, it.compartment, ...(located ? [it.location ?? ""] : []), it.unit, it.a.max, it.a.rel, it.emitters]),
    [`# ${methodTitle(a)} (${a.unit})`, "# whole database"]);
  // in a section, the row says what the header does not
  const flowLabel = (it) => (by === "name" ? html`${it.compartment}`
    : by === "top" ? html`${it.name} <span class="muted">${it.sub || ""}</span>`
    : by === "sub" ? html`${it.name}`
    : html`${it.name} <span class="muted">${it.compartment}</span>`);
  const range = (list) => {
    const v = list.map((it) => it.a.max).filter((x) => x);
    if (!v.length) return "–";
    const lo = Math.min(...v), hi = Math.max(...v);
    return lo === hi ? fmt(hi) : `${fmt(lo)} … ${fmt(hi)}`;
  };
  const columns = [
    { key: "flow", label: by === "name" ? "Substance / compartment" : by ? "Section / flow" : "Flow", value: (it) => `${it.name} ${it.compartment}`,
      cell: flowLabel, chip: (it) => (it.location && by !== "location" ? html`<span class="loc-chip" title="Location of the flow">${it.location}</span>` : "") },
    { key: "factor", label: "Factor", kind: "num", width: edit.cell ? 130 : undefined, title: `${methodTitle(a)} (${a.unit})`, value: (it) => it.a.max,
      ...(edit.cell ? { cell: edit.cell } : {}) },
    { key: "unit", label: "Unit", kind: "unit", width: 150, value: (it) => `${a.unit} / ${unit(it.unit)}` },
    { key: "rel", label: "Relative", kind: "share", title: "Relative to the largest factor of the same unit", value: (it) => it.a.rel },
    { key: "emitters", label: "Emitters", kind: "num", format: String, width: 76, title: "Processes emitting it directly, in the whole database", value: (it) => it.emitters },
  ];
  // a substance's header: the range of its factors under the factor columns
  const sectionCells = (s) => (by !== "name" ? null
    : { factor: html`<td class="num">${range(s.items)}</td>`, unit: html`<td class="unit">${a.unit} / ${unit(s.unit)}</td>` });
  const head = {
    mark: html`<span class="kind-mark model" title="Impact model: one indicator of an impact method, seen from its elementary flows"><${ModelIcon} /></span>`,
    name: methodLabel(a),
    chips: edit.changed && html`<span class="chip">changes staged</span>`,
    subtitle: `Model · ${familyKey(a)} · ${a.unit}` };
  return frame({ head, body, state: { method, organize }, edit: edit.button, editing: edit.editing,
    menu: [...edit.menu, { label: "Export CSV", run: csv, title: "The rows of the table (all of them, filtered)" }],
    children: html`
      <div class="model-controls">
        <div class="view-group" role="group" aria-label="Organize by">
          <span class="view-group-label">Organize by</span>
          <span class="segmented">
            ${CATEGORY_ORGANIZE.filter(([k]) => k !== "location" || located).map(([k, label, hint]) => html`
              <button class=${by === k ? "primary" : ""} aria-pressed=${by === k} title=${hint} onClick=${() => setOrganize(k)}>${label}</button>`)}
          </span>
          ${data && !located && html`<span class="muted hint-rebuild" title="This model was built before the flows kept their location: build it again for Organize by location">Location: rebuild to see locations</span>`}
        </div>
        <${Popover} label="About this table" text=${`The flows of this model that the method characterises, in the whole database. Relative: the factor over the largest of the method among the flows of the same unit. Emitters: the processes emitting (or taking) the flow directly. Factors of the method on flows that are not in the model are under the table${data && !data.unlinked ? " once the model is rebuilt (it did not record them)" : ""}. A right-click on a flow (or Space) opens its window, a double-click (or Enter) its flow tab.`} />
      </div>
      ${error && html`<div class="error">${error}</div>`}
      ${edit.status}
      <div class="info-body" ref=${body}>
        ${edit.panel}
        ${!data && !error && html`<${EmptyState} busy>Reading the factors…<//>`}
        ${data && html`
          <${ListView} key=${`${method}-${by}`} columnsKey="modelColumns" noun="flow" filter rows=${items} columns=${columns} limit=${CATEGORY_LIMIT}
            rowKey=${(it) => it.flows[0]} rowClass=${() => (by ? "in-section" : "")}
            match=${(it) => `${it.name} ${it.compartment} ${it.location || ""}`} query=${filter} setQuery=${setFilter}
            sections=${by ? (rows) => organizeFlows(rows, by).map((s) => ({ ...s, cells: sectionCells(s) })) : null}
            empty="No flow of the model has a factor in this method." onOpen=${(it, e) => onFlow(flowTarget(it), e)}
            onUse=${use && ((it, inTab) => use.flow({ flow: it.flows[0] }, inTab))} />
          ${data.unlinked?.a && html`<${UnlinkedFlows} sides=${[{ key: "a", tag: "", m: a, data: data.unlinked.a }]} open=${outside} setOpen=${setOutside} words=${words} />`}`}
      </div>` });
}

// The **impact model window** (``ModelView`` in a window), floating (the Methods panel: the list icon of a model, or its
// right-click; a model of the flow window's *Factors*) or ``docked`` (a model tab, ``ModelTab``, which keeps its state:
// ``initial``, ``onState``). ``target.category``: the model (``organize``: how it starts). Floating,
// ``onOpenTab(root, place)``: it docks (the dock icon of its header, Ctrl/⌘+Enter, or dragged by its header to a tab bar
// or the edge of a pane), ``root``: { model: { method, organize } }. ``onFlow(target, e)``: a flow of its list.
// ``windowKey``: the window it is (its tab's id, or a floating window's key), for its pencil and its compare icon
function ModelWindow({ target, windowKey, win, docked, info, initial, onState, onClose, onBack, onFlow, onOpenTab }) {
  const windows = useContext(WindowsContext);
  return html`<${ModelView} info=${info} method=${target.category} windowKey=${windowKey} initial=${initial || { organize: target.organize }}
    onState=${onState} onFlow=${onFlow}
    frame=${({ head, menu, edit, editing, body, state, children }) => {
      const asTab = !docked && onOpenTab ? (place) => { onOpenTab({ model: state }, place); onClose(); } : null;
      const keys = editKeys(edit, windowKeys({ tabs: [], shown: null, setTab: () => {}, body, onClose: docked ? () => {} : onClose }));
      return html`
        <${Window} docked=${docked} target=${target} win=${win} label="Impact model" className=${`model-window ${editing ? "editing" : ""}`} width=${780} onClose=${onClose} onBack=${onBack}
          onDock=${asTab} edit=${edit}
          compare=${windowKey ? { run: () => windows.compare(windowKey),
            title: "Compare (c): this impact model beside the other open ones, in a compare window" } : null}
          menu=${menu}
          onKeyDown=${(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && asTab) { e.preventDefault(); e.stopPropagation(); asTab(); return; }
            keys(e);
          }}
          head=${head}>${children}<//>`;
    }} />`;
}

// The title of a model tab: { name, model } (a method no longer in the database: "Model")
const modelTitle = (info, method) => ({ name: info.methods[method] ? methodTitle(info.methods[method]) : "Model", model: method });

// A model as a tab: its impact model window docked in the pane. Its state: { model: { method, organize } }
// (``method``: an index of ``info.methods``). It has floating windows of its own, as a flow tab: a flow opened from its
// rows opens its window there, then the flow's processes, models… in one history (and the impact model window of the
// Methods panel while it has the focus). Its title: { name, model: method } (the status bar shows "Model · ‹title›").
function ModelTab({ id, info: model, initial, visible, onSave, onTitle, onOpenTab, onReplace, onBack, float }) {
  const picks = useContext(PicksContext);
  const windows = useContext(WindowsContext);
  const openLink = (target) => (float ? float.follow(target) : windows.open(target, id));
  const start = initial?.state?.model || initial?.model;
  const [method, setMethod] = useState(start.method);
  const m = model.methods[method];
  const kept = useRef({ organize: start.organize || "" });
  const save = (shown = method) => onSave(id, { model: { method: shown, ...kept.current } });
  useEffect(() => { if (m) onTitle(id, modelTitle(model, method)); }, [m, picks.nameFormat]);
  // A double-click (Enter) on a row: what it names takes the place of this model, another model with its *Organize by*
  // kept (← comes back); Ctrl/⌘: a new tab
  const open = (inTab) => (inTab ? onOpenTab : onReplace);
  const use = {
    process: (index, inTab) => activityOf(index, picks.method).then((found) => { open(inTab)(id, found); }).catch(() => {}),
    flow: (target, inTab) => open(inTab)(id, target),
    model: (next, inTab) => open(inTab)(id, { model: inTab ? { method: next } : { method: next, ...kept.current } }),
  };
  const at = (e) => ({ x: e?.clientX ?? window.innerWidth / 3, y: e?.clientY ?? 120 });
  const view = useRef(null);
  useKeptScroll(view, visible);  // behind another tab, it keeps where its parts were scrolled
  return html`
    <${TabUseContext.Provider} value=${use}>
    <div class="tab-view" ref=${view} style=${{ display: visible ? "" : "none" }}>
      ${!m ? html`<${EmptyState}>This model is not in this project.<//>` : html`
        <${ModelWindow} docked=${!float} windowKey=${float?.key ?? id} target=${{ category: method, ...(float ? float.target : {}) }} info=${model} initial=${kept.current}
          win=${float?.win} onClose=${float?.onClose} onBack=${onBack || float?.onBack} onOpenTab=${float ? (root, place) => float.onDock(place) : undefined}
          onState=${(state) => { kept.current = state; save(); }}
          onFlow=${(target, e) => openLink({ ...target, ...at(e) })} />`}
    </div>
    <//>`;
}
