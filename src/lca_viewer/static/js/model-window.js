// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The impact model window and tab: its flows, factors, *Unlinked flows*.
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { activityOf, useRequest } from "./api.js";
import { count, downloadCsv, fmt, unit } from "./format.js";
import { MODEL_WINDOW_OPENERS, PicksContext, TabUseContext, WindowsContext } from "./state.js";
import { familyKey, methodLabel, methodPath, methodTitle } from "./names.js";
import { ModelIcon } from "./icons.js";
import { EmptyState, Popover } from "./overlays.js";
import { Fold } from "./controls.js";
import { ListView } from "./list.js";
import { Window, windowKeys } from "./windows.js";

export {
  ModelTab, modelTitle, organizeFlows
};

const CATEGORY_LIMIT = 300;  // rows drawn before "Show all"
// The other methods, for *Compare with*: those of the same category name first (the same impact in another family or
// version), then the others by family
function compareChoices(methods, method) {
  const category = methodPath(methods[method]).category.toLowerCase();
  const same = [], families = new Map();
  methods.forEach((m, i) => {
    if (i === method) return;
    if (category && methodPath(m).category.toLowerCase() === category) same.push(i);
    else families.set(familyKey(m), [...(families.get(familyKey(m)) || []), i]);
  });
  return { same, families: [...families] };
}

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

// The factors of the method(s) of the impact model window on flows that are not in the model (dropped by the calculation,
// recorded when the model is built): folded under the table, each with what the model has under that name
function UnlinkedFlows({ unlinked, both, a, b, open, setOpen, words }) {
  const sides = [["a", a], ...(both && unlinked.b ? [["b", b]] : [])];
  const rows = sides.flatMap(([k, m]) => unlinked[k].items.map((it) => ({ ...it, side: k, m })))
    .filter((it) => words.every((w) => `${it.name} ${it.compartment}`.toLowerCase().includes(w)));
  const count = (k) => unlinked[k].count;
  const summary = sides.map(([k]) => `${both ? `${k === "a" ? "ref." : "comp."} ` : ""}${count(k)}`).join(" · ");
  const match = (it) => (it.match_kind === "same" ? html`<span title="A flow of the model has the same name and compartments (another biosphere version?)">same flow</span>`
    : it.match_kind === "name" ? html`<span title=${`A flow of the model has the same name: ${it.match.name} (${it.match.compartment})`}>same name · <span class="muted">${it.match.compartment}</span></span>`
    : html`<span class="muted">–</span>`);
  return html`
    <${Fold} className="model-unlinked" title="Unlinked flows" shown=${open} setShown=${setOpen} count=${summary}
      tip="Factors of the impact model on flows that no process of the database exchanges: the calculation drops them">
        <${ListView} columnsKey="unlinkedColumns" noun="factor" filter=${false} rows=${rows} rowKey=${(it) => `${it.side}:${it.name}:${it.compartment}`}
          empty="No factor on a flow outside the model."
          columns=${[
            { key: "name", label: "Flow", value: (it) => `${it.name} ${it.compartment}`,
              cell: (it) => html`${both && html`<span class=${`role-tag ${it.side === "a" ? "ref" : "comp"}`}>${it.side === "a" ? "ref." : "comp."}</span> `}${it.name} <span class="muted">${it.compartment}</span>` },
            { key: "cf", label: "Factor", kind: "num", value: (it) => it.cf },
            { key: "unit", label: "Unit", kind: "unit", width: 150, value: (it) => `${it.m.unit} / ${unit(it.unit)}` },
            { key: "match", label: "In the model", width: 170, title: "What the model has under that name", value: (it) => it.match_kind || "", cell: match },
          ]} />
        ${sides.some(([k]) => count(k) > unlinked[k].items.length) && html`<p class="note">The largest ${unlinked.a.items.length} of each method.</p>`}
    <//>`;
}

// The **impact model window**: a model (an impact category of an LCIA method, e.g. the climate change of EF v3.1) seen from its
// elementary flows, in the whole database: the flows of the model that it characterises, their factor, the factor
// relative to the largest one of the same unit and how many processes emit them directly. *Organize by* arranges them in
// sections (substance, compartment, location). *Compare with* lines it up with another method (the factors of both,
// their ratio, the flows only one of them characterises). A flow's right-click (Space): its window (``onFlow(target,
// event)``); its double-click (Enter): its flow tab (``TabUseContext``). Drawn in its window (``ModelWindow``, floating
// or docked in a model tab): ``frame({ head, menu, body, state, children })`` draws the window around it (``body``: the ref of the scrolling list, for the keys; ``state``:
// { method, compare, organize }, what a tab keeps). ``initial``: { compare, organize } it starts with; ``onState``: they
// changed. Not in the product system of the process of the tab, for now: a pinned window would follow the focus of the tab.
function ModelView({ info, method, initial = {}, onState, onFlow, frame }) {
  const use = useContext(TabUseContext);  // a double-click (Enter) on a flow
  const methods = info.methods;
  const [compare, setCompare] = useState(initial.compare ?? null);
  const [organize, setOrganize] = useState(initial.organize || "");
  const [filter, setFilter] = useState("");
  const [outside, setOutside] = useState(false);  // the factors on flows not in the model, unfolded
  const opened = useRef(method);
  useEffect(() => { if (opened.current !== method) { opened.current = method; setCompare(initial.compare ?? null); } }, [method]);
  useEffect(() => { onState?.({ compare, organize }); }, [compare, organize]);
  const { data, error } = useRequest("/api/category", { method, ...(compare !== null ? { compare } : {}) });
  const body = useRef(null);
  const both = !!data && data.compare !== null && data.compare !== undefined;
  const a = methods[method], b = both ? methods[data.compare] : null;
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const items = data ? data.items : [];
  // Organize by location: models built before the flows kept their location cannot (the option is hidden)
  const located = !!data?.locations;
  const by = organize === "location" && !located ? "" : organize;
  // its window shows its factor in this model, not in the method of the tab
  const flowTarget = (it) => ({ flow: it.flows[0], flows: it.flows, labels: it.compartments, method });
  const choices = useMemo(() => compareChoices(methods, method), [methods, method]);
  const shownItems = items.filter((it) => words.every((w) => `${it.name} ${it.compartment} ${it.location || ""}`.toLowerCase().includes(w)));
  const csv = () => downloadCsv(`model-${methodLabel(a).replace(/[^\w-]+/g, "_")}.csv`,
    ["name", "compartment", ...(located ? ["location"] : []), "unit", both ? "factor_ref" : "factor", ...(both ? ["factor_comp", "ratio_comp_ref"] : ["relative"]), "emitters"],
    shownItems.map((it) => [it.name, it.compartment, ...(located ? [it.location ?? ""] : []), it.unit, it.a.max, ...(both ? [it.b.max, it.ratio ?? ""] : [it.a.rel]), it.emitters]),
    [`# ${both ? `ref.: ${methodTitle(a)} (${a.unit}); comp.: ${methodTitle(b)} (${b.unit})` : `${methodTitle(a)} (${a.unit})`}`, "# whole database"]);
  // in a section, the row says what the header does not
  const flowLabel = (it) => (by === "name" ? html`${it.compartment}`
    : by === "top" ? html`${it.name} <span class="muted">${it.sub || ""}</span>`
    : by === "sub" ? html`${it.name}`
    : html`${it.name} <span class="muted">${it.compartment}</span>`);
  const range = (list, k) => {
    const v = list.map((it) => it[k].max).filter((x) => x);
    if (!v.length) return "–";
    const lo = Math.min(...v), hi = Math.max(...v);
    return lo === hi ? fmt(hi) : `${fmt(lo)} … ${fmt(hi)}`;
  };
  // ref.: the method of the window (its title); comp.: the one chosen in *Compare with*. Each name shows once, where it
  // was chosen; their units show beside them and under the factor columns, flagged when they differ
  const picked = compare !== null ? methods[compare] : null;
  const otherUnit = !!picked && picked.unit !== a.unit;
  const unitHead = (m, differs = false) => html`<span class=${`col-unit ${differs ? "differs" : ""}`}>${m.unit}</span>`;
  const columns = [
    { key: "flow", label: by === "name" ? "Substance / compartment" : by ? "Section / flow" : "Flow", value: (it) => `${it.name} ${it.compartment}`,
      cell: flowLabel, chip: (it) => (it.location && by !== "location" ? html`<span class="loc-chip" title="Location of the flow">${it.location}</span>` : "") },
    ...(both ? [
      { key: "ref", label: html`ref.${unitHead(a)}`, kind: "num", title: `${methodTitle(a)} (${a.unit})`, value: (it) => (it.only === "b" ? null : it.a.max) },
      { key: "comp", label: html`comp.${unitHead(b, b.unit !== a.unit)}`, kind: "num", title: `${methodTitle(b)} (${b.unit})`, value: (it) => (it.only === "a" ? null : it.b.max) },
      { key: "ratio", label: html`comp. / ref.${b.unit !== a.unit && html`<span class="col-unit differs">${b.unit} / ${a.unit}</span>`}`, kind: "num",
        title: "The factor of comp. over that of ref.", value: (it) => (it.only ? null : it.ratio),
        cell: (it) => (it.only ? html`<span class=${`chip only only-${it.only}`}>only ${it.only === "a" ? "ref." : "comp."}</span>` : it.ratio !== null ? fmt(it.ratio) : "") },
      { key: "unit", label: "Per", kind: "unit", width: 80, title: "The factors are per unit of the flow", value: (it) => `/ ${unit(it.unit)}` },
    ] : [
      { key: "factor", label: "Factor", kind: "num", title: `${methodTitle(a)} (${a.unit})`, value: (it) => it.a.max },
      { key: "unit", label: "Unit", kind: "unit", width: 150, value: (it) => `${a.unit} / ${unit(it.unit)}` },
      { key: "rel", label: "Relative", kind: "share", title: "Relative to the largest factor of the same unit", value: (it) => it.a.rel },
    ]),
    { key: "emitters", label: "Emitters", kind: "num", format: String, width: 76, title: "Processes emitting it directly, in the whole database", value: (it) => it.emitters },
  ];
  // a substance's header: the range of its factors under the factor columns
  const sectionCells = (s) => (by !== "name" ? null : both
    ? { ref: html`<td class="num">${range(s.items, "a")}</td>`, comp: html`<td class="num">${range(s.items, "b")}</td>`, unit: html`<td class="unit">/ ${unit(s.unit)}</td>` }
    : { factor: html`<td class="num">${range(s.items, "a")}</td>`, unit: html`<td class="unit">${a.unit} / ${unit(s.unit)}</td>` });
  const head = {
    mark: html`<span class="kind-mark model" title="Impact model: one indicator of an impact method, seen from its elementary flows"><${ModelIcon} /></span>`,
    name: html`${methodLabel(a)}${picked && html` <span class="role-tag ref" title="The reference: the impact model of this window">ref.</span>`}`,
    subtitle: `Model · ${familyKey(a)} · ${a.unit}` };
  return frame({ head, body, state: { method, compare, organize },
    menu: [{ label: "Export CSV", run: csv, title: "The rows of the table (all of them, filtered)" }],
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
        <label class="view-group compare-with">
          ${picked && html`<span class="role-tag comp" title="The method compared with the reference">comp.</span>`}
          <span class="view-group-label">Compare with</span>
          <select value=${compare ?? ""} onChange=${(e) => setCompare(e.target.value === "" ? null : Number(e.target.value))} aria-label="Compare with another method">
            <option value="">—</option>
            ${choices.same.length > 0 && html`<optgroup label=${`Same category: ${methodPath(a).category}`}>
              ${choices.same.map((i) => html`<option value=${i}>${methods[i].name.join(" | ")}</option>`)}</optgroup>`}
            ${choices.families.map(([family, list]) => html`<optgroup label=${family}>
              ${list.map((i) => html`<option value=${i}>${methodPath(methods[i]).rest.slice(1).join(" | ") || family}</option>`)}</optgroup>`)}
          </select>
          ${picked && html`<span class=${`model-unit ${otherUnit ? "differs" : ""}`}
            title=${otherUnit ? `Not the unit of the reference (${a.unit}): comp. / ref. mixes units` : "Its unit, the same as the reference's"}>${picked.unit}</span>`}
        </label>
        <${Popover} label="About this table" text=${`The flows of this model that the method characterises, in the whole database. Relative: the factor over the largest of the method among the flows of the same unit. Emitters: the processes emitting (or taking) the flow directly. ${both ? "ref.: the impact model of this window; comp.: the one it is compared with; comp. / ref.: the ratio of their factors (in their units). " : ""}Factors of the method on flows that are not in the model are under the table${data && !data.unlinked ? " once the model is rebuilt (it did not record them)" : ""}. A right-click on a flow (or Space) opens its window, a double-click (or Enter) its flow tab.`} />
      </div>
      ${error && html`<div class="error">${error}</div>`}
      <div class="info-body" ref=${body}>
        ${!data && !error && html`<${EmptyState} busy>Reading the factors…<//>`}
        ${data && html`
          <${ListView} key=${`${method}-${both ? data.compare : ""}-${by}`} columnsKey="modelColumns" noun="flow" filter rows=${items} columns=${columns} limit=${CATEGORY_LIMIT}
            rowKey=${(it) => it.flows[0]} rowClass=${(it) => `${by ? "in-section" : ""} ${it.only ? `only-${it.only}` : ""}`}
            match=${(it) => `${it.name} ${it.compartment} ${it.location || ""}`} query=${filter} setQuery=${setFilter}
            sections=${by ? (rows) => organizeFlows(rows, by).map((s) => ({ ...s, cells: sectionCells(s) })) : null}
            empty="No flow of the model has a factor in this method." onOpen=${(it, e) => onFlow(flowTarget(it), e)}
            onUse=${use && ((it, inTab) => use.flow({ flow: it.flows[0] }, inTab))} />
          ${data.unlinked && html`<${UnlinkedFlows} unlinked=${data.unlinked} both=${both} a=${a} b=${b} open=${outside} setOpen=${setOutside} words=${words} />`}`}
      </div>` });
}

// The **impact model window** (``ModelView`` in a window), floating (the Methods panel: the list icon of a model, or its
// right-click; a model of the flow window's *Factors*) or ``docked`` (a model tab, ``ModelTab``, which keeps its state:
// ``initial``, ``onState``). ``target.category``: the model (``compare``, ``organize``: how it starts). Floating,
// ``onOpenTab(root, place)``: it docks (*Open in new tab*, Ctrl/⌘+Enter, or dragged by its header to a tab bar or the
// edge of a pane), ``root``: { model: { method, compare, organize } }. ``onFlow(target, e)``: a flow of its list.
function ModelWindow({ target, win, docked, info, initial, onState, onClose, onBack, onFlow, onOpenTab }) {
  return html`<${ModelView} info=${info} method=${target.category} initial=${initial || { compare: target.compare, organize: target.organize }}
    onState=${onState} onFlow=${onFlow}
    frame=${({ head, menu, body, state, children }) => {
      const asTab = !docked && onOpenTab ? (place) => { onOpenTab({ model: state }, place); onClose(); } : null;
      const keys = windowKeys({ tabs: [], shown: null, setTab: () => {}, body, onClose: docked ? () => {} : onClose });
      return html`
        <${Window} docked=${docked} target=${target} win=${win} label="Impact model" className="model-window" width=${780} onClose=${onClose} onBack=${onBack}
          onDock=${asTab}
          menu=${[...(asTab ? [{ label: "Open in new tab", title: "Open the impact model in a new tab (or drag the window by its header to a tab bar or the edge of a pane)", run: () => asTab() }] : []), ...menu]}
          onKeyDown=${(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && asTab) { e.preventDefault(); e.stopPropagation(); asTab(); return; }
            keys(e);
          }}
          head=${head}>${children}<//>`;
    }} />`;
}

// The title of a model tab: { name, model } (a method no longer in the database: "Model")
const modelTitle = (info, method) => ({ name: info.methods[method] ? methodTitle(info.methods[method]) : "Model", model: method });

// A model as a tab: its impact model window docked in the pane. Its state: { model: { method, compare, organize } }
// (``method``: an index of ``info.methods``). It has floating windows of its own, as a flow tab: a flow opened from its
// rows opens its window there, then the flow's processes, models… in one history (and the impact model window of the
// Methods panel while it has the focus). Its title: { name, model: method } (the status bar shows "Model · ‹title›").
function ModelTab({ id, info: model, initial, visible, onSave, onTitle, onOpenTab, float }) {
  const picks = useContext(PicksContext);
  const windows = useContext(WindowsContext);
  const openLink = (target) => (float ? float.follow(target) : windows.open(target, id));
  const closeOthers = () => windows.closeUnpinned(float?.key);
  const start = initial?.state?.model || initial?.model;
  const [method, setMethod] = useState(start.method);
  const m = model.methods[method];
  const kept = useRef({ compare: start.compare ?? null, organize: start.organize || "" });
  const save = (shown = method) => onSave(id, { model: { method: shown, ...kept.current } });
  useEffect(() => { if (m) onTitle(id, modelTitle(model, method)); }, [m, picks.nameFormat]);
  // A double-click (Enter) on a row: a model becomes the model of this tab (its *Organize by* kept, no comparison);
  // a process or a flow opens in a new tab
  const use = {
    process: (index) => activityOf(index, picks.method).then((found) => { closeOthers(); onOpenTab(id, found); }).catch(() => {}),
    flow: (target) => { closeOthers(); onOpenTab(id, target); },
    model: (next, inTab) => {
      closeOthers();
      if (inTab) onOpenTab(id, { model: { method: next } });
      else if (next !== method) { kept.current = { ...kept.current, compare: null }; setMethod(next); save(next); }
    },
  };
  MODEL_WINDOW_OPENERS[id] = (category, x, y) => windows.open({ category, x, y }, id);
  const at = (e) => ({ x: e?.clientX ?? window.innerWidth / 3, y: e?.clientY ?? 120 });
  return html`
    <${TabUseContext.Provider} value=${use}>
    <div class="tab-view" style=${{ display: visible ? "" : "none" }}>
      ${!m ? html`<${EmptyState}>This model is not in this database.<//>` : html`
        <${ModelWindow} docked=${!float} target=${{ category: method, ...(float ? float.target : {}) }} info=${model} initial=${kept.current}
          win=${float?.win} onClose=${float?.onClose} onBack=${float?.onBack} onOpenTab=${float ? (root, place) => float.onDock(place) : undefined}
          onState=${(state) => { kept.current = state; save(); }}
          onFlow=${(target, e) => openLink({ ...target, ...at(e) })} />`}
    </div>
    <//>`;
}
