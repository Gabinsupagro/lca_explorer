// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The left sidebar (glossary 1.1): `LeftSidebar` (its vertical panel bar and its foot), the *Tabs* panel, *Name display*, `PanelsFollow`. The *Changes* panel is edit.js's.
import { h } from "preact";
import { useContext, useState } from "preact/hooks";
import { html } from "./html.js";
import { count, plural, truncate } from "./format.js";
import { EditorContext, processDrag, takeProcessDrag, VIEW_OPTIONS_OPENERS, WINDOW_OPENERS } from "./state.js";
import { DEFAULT_RECIPE, flowTitleNames, namingRecipe, processNames, RecipeEditor, sameRecipe } from "./names.js";
import { FlowIcon, ModelIcon, SettingsIcon, SlidersIcon } from "./icons.js";
import { EmptyState, Popover } from "./overlays.js";
import { MenuButton } from "./menus.js";
import { Fold, PANEL_TIPS, PanelBar } from "./controls.js";
import { ListView, pointOf } from "./list.js";
import { MethodMenu } from "./picks.js";
import { GroupPanel, ruleExtras } from "./rules.js";
import { DatabaseSelect } from "./projects.js";
import { ChangesPanel } from "./edit.js";
import { COMPARE_TITLES, compareAll, compareColor, compareSelection, compareStep } from "./compare.js";

export {
  LeftSidebar, PanelsFollow
};

// Over the Rules panel while a flow or model tab is in focus: its rules are those of a process tab, the one last in
// focus (``title``: its title, null for a tab with no process yet), or, with no process tab open (``title``
// undefined), what it is for
function PanelsFollow({ title }) {
  if (title === undefined) return html`
    <${EmptyState}>
      <p>This panel follows a process tab: the rules of its tree. A flow or model tab has none.</p>
      <p>Open a process in a tab (the search of the top bar, or <em>Open in new tab</em> on a process) to see them here.</p>
    <//>`;
  const name = title ? `${title.name}${title.location ? ` (${title.location})` : ""}` : "an empty tab";
  return html`<${EmptyState} inline title="A flow or model tab is in focus: this panel is that of a process tab">
    Showing <strong>${name}</strong>, the last process in focus<//>`;
}

// The left sidebar, where the processes (the processes of the tabs, their amounts, what is compared), the impact
// methods and the group rules are chosen: *Tabs*, *Methods*, *Rules* (the rule sets and the rules), and *Changes*, what
// is staged in the project (its icon counts them). Its panel bar
// stands vertically at its left edge, as VS Code's activity bar: a click on an icon shows that panel beside it, a click
// on the icon of the panel shown hides the panel (``open``, ``setOpen``: the sidebar is then the column alone). Its
// **foot**, at the bottom (as Obsidian's vault switcher), holds the database selector and the Settings icon; while the
// panel is hidden it is icons in the column. The rules shown are those of the tab in focus, which its own component
// puts in its slot (``groups-<tab id>``); in Compare mode they are those of the workspace's set (``view``: a tab's view,
// where the colours picked for rules are kept). ``focusedTab``: the process tab whose rules are shown, ``follow``: the
// line that says so when it is not the tab in focus. ``databases``: those loaded in the server (DatabaseSelect),
// ``onSettings``: opens the Settings dialog.
const SIDEBAR_PANELS = [["processes", "Tabs", "tabs"], ["methods", "Methods", "methods"], ["groups", "Rules", "rule"], ["changes", "Changes", "changes"]];
function LeftSidebar({ info, picks, tab, setTab, open = true, setOpen, tabs, focusedTab, follow, comparing, view, compareTabs, flowTabs = [], compare, setCompare, paneApi, floatApi,
  adder, onModel, databases, onSettings }) {
  const methods = picks.method < info.methods.length;
  const editor = useContext(EditorContext);
  const choose = (id) => { if (id === tab && open) setOpen(false); else { setTab(id); setOpen(true); } };
  return html`
    <div class="sidebar-main">
      <${PanelBar} vertical shown=${open} className="sidebar-bar" label="Panels of the left sidebar" current=${tab} setCurrent=${choose}
        panels=${SIDEBAR_PANELS.map(([id, label, icon]) => ({ id, label, icon, count: id === "changes" && editor.staged?.length ? editor.staged.length : null,
          tip: `${PANEL_TIPS[id]} ${id === tab && open ? "Click: hide the panel" : "Click: show it"} (Ctrl/⌘ + ← hides or shows it).` }))} />
      <div class="sidebar-panels" style=${{ display: open ? "" : "none" }}>
        <div class="panel" style=${{ display: tab === "processes" ? "" : "none" }}>
          <${TabsPanel} tabs=${compareTabs} flowTabs=${flowTabs} compare=${compare} setCompare=${setCompare} paneApi=${paneApi} floatApi=${floatApi}
            naming=${picks.naming} setNaming=${picks.setNaming} />
        </div>
        <div class="panel methods-panel" style=${{ display: tab === "methods" ? "" : "none" }}>
          ${methods && html`<${MethodMenu} info=${info} method=${picks.method} setMethod=${picks.setMethod} chartMethods=${picks.chartMethods} setChartMethods=${picks.setChartMethods}
            format=${picks.nameFormat} setFormat=${picks.setNameFormat} adder=${adder} onModel=${comparing ? null : onModel} />`}
        </div>
        <div class="panel" style=${{ display: tab === "changes" ? "" : "none" }}><${ChangesPanel} /></div>
        <div class="groups-panel" style=${{ display: tab === "groups" ? "" : "none" }}>
          ${comparing && view && html`<${GroupPanel} info=${info} rules=${picks.rules} setRules=${picks.setRules} selectedRow=${null} view=${view.view} setView=${view.setView}
            shared=${{ set: picks.set }} extras=${ruleExtras(picks)} />`}
          ${!comparing && follow}
          ${tabs.map((id) => html`<div key=${id} id=${`groups-${id}`} class="groups-slot" style=${{ display: id === focusedTab && !comparing ? "" : "none" }}></div>`)}
        </div>
      </div>
    </div>
    <div class="sidebar-foot">
      <${DatabaseSelect} databases=${databases} compact=${!open} />
      <button class="sidebar-settings" onClick=${onSettings} aria-label="Settings" title="Settings"><${SettingsIcon} /></button>
    </div>`;
}

// The *Name display* of processes and flows (the top of the Tabs panel): the recipe of their names, a main part and
// a grey part for each, with tokens (RecipeEditor), and Default (a process by its reference product, its location in
// grey; a flow by its substance, its compartments in grey). One setting of the workspace (the picks), which the tree,
// the Sankey, the charts, the windows and the titles follow. ``example``: a process to show it on (the first tab's)
const SAMPLE_FLOW = { name: "Carbon dioxide, fossil", compartment: "air", subcompartment: "urban air close to ground" };
function NameDisplay({ naming, setNaming, example }) {
  const recipe = namingRecipe(naming);
  const isDefault = sameRecipe(recipe, DEFAULT_RECIPE);
  const shown = (names) => html`<span class="example-main">${names.main}</span>${names.qual && html` <span class="muted">${names.qual}</span>`}`;
  return html`
    <${Fold} id="namedisplay" title="Name display" open=${false}
      actions=${html`<${Popover} text="How processes and flows are named in every tab: the tree, the Sankey, the charts, the windows, the tab titles and this panel. Each has a main part and a part in grey, made of tokens such as {product}, {name} (the activity name) or {location}; click a token to insert it in the field last clicked. A name you give a row (✎) still wins." label="About the names" />`}>
      <div class="name-display">
        <${RecipeEditor} recipe=${recipe} setRecipe=${(next) => setNaming({ recipe: { ...recipe, ...next } })} />
        <div class="row name-display-foot">
          <p class="note">e.g. ${example && html`${shown(processNames(example, { recipe }))} · `}${shown(flowTitleNames(SAMPLE_FLOW, { recipe }))}</p>
          <button disabled=${isDefault} onClick=${() => setNaming({ recipe: { ...DEFAULT_RECIPE } })}
            title="Processes by their reference product, the location in grey; flows by their substance, the compartments in grey">Default</button>
        </div>
      </div>
    <//>`;
}

// The tabs open (*Tabs* of the left sidebar): a list whose sections are the panes of the workspace (the one used last
// framed) and whose rows are their tabs (``.tab-row``). The mark of a process tab is the cycle of Compare mode: ✓
// compared, ★ the baseline; a pane's header ticks all its tabs. A click (or a double-click, Enter) shows the tab, a
// right-click (Space) opens the window of its process; its sliders open its view options, × closes it. Drag a tab to
// another pane, before another tab, or to the zone for a new pane; drop a process from a row of the explorer or a
// panel to open it in a new tab. What each does is in its tooltip.
// ``paneApi``: { panes, current: the pane used last, select(pane, tab), focus(pane), close(tab), closePane(pane), drag(tab),
// move(tab, pane, zone, before), openProcess(index, pane, zone), reopen(at), history: [{ at, label }] of what was closed, dragging: tab }
function TabsPanel({ tabs, flowTabs = [], compare, setCompare, paneApi, floatApi = { windows: [], current: null }, naming, setNaming }) {
  const { labels, fullLabels, common, chosen, baseline } = compareSelection(tabs, compare);
  const [over, setOver] = useState(null);  // where a drop would go: { pane, before } or { fresh: true }
  const set = (patch) => setCompare((c) => ({ ...c, ...patch }));
  // The tab shown in its pane first (a hidden tab has no window to see), then its window; a floating window takes the focus
  const showTab = (pane, t, float) => {
    if (float) { floatApi.focus(float.key); return; }
    paneApi.select(pane.id, t.id); paneApi.focus(pane.id);
  };
  const openWindow = (e, pane, t, float) => {
    e.preventDefault?.();
    if (float) { showTab(pane, t, float); return; }  // it is a window already
    const [x, y] = pointOf(e);
    showTab(pane, t);
    setTimeout(() => WINDOW_OPENERS[t.id]?.(x, y), 60);
  };
  // The view options of the tab: the tab shown first, as a click on its name, then its window beside the button
  const openViewOptions = (e, pane, t, float) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    showTab(pane, t, float);
    VIEW_OPTIONS_OPENERS[t.id]?.(r.right, r.top - 8);
  };
  const lastPane = paneApi.panes[paneApi.panes.length - 1];
  const dragging = paneApi.dragging || processDrag;
  // Drop on a pane (``before``: ahead of a tab of it): a tab moves there, a process opens there
  const target = (pane, before = null) => ({
    onDragOver: (e) => { if (!dragging) return; e.preventDefault(); e.stopPropagation(); if (over?.pane !== pane.id || over?.before !== before) setOver({ pane: pane.id, before }); },
    onDrop: (e) => {
      if (!dragging) return;
      e.preventDefault(); e.stopPropagation(); setOver(null);
      const drag = takeProcessDrag(); if (drag) { paneApi.openProcess(drag.index, pane.id, "center"); }
      else paneApi.move(paneApi.dragging, pane.id, "center", before);
    },
  });
  const fresh = {
    onDragOver: (e) => { if (!dragging) return; e.preventDefault(); e.stopPropagation(); setOver({ fresh: true }); },
    onDragLeave: () => setOver(null),
    onDrop: (e) => {
      if (!dragging) return;
      e.preventDefault(); e.stopPropagation(); setOver(null);
      const drag = takeProcessDrag(); if (drag) { paneApi.openProcess(drag.index, lastPane.id, "right"); }
      else paneApi.move(paneApi.dragging, lastPane.id, "right", null);
    },
  };
  // The rows: the tabs of each pane, a process tab (``tabs``), a flow tab or a model tab (``flowTabs``); then the
  // floating windows (``float``: its entry), the same kinds and the exchanges
  const kindOf = (t) => (t.dataset ? "dataset" : t.exchange ? "exchange" : t.flow ? "flow" : t.model ? "model" : "process");
  const editor = useContext(EditorContext);
  // A dataset window: named by its staged change
  const datasetName = ({ id, database, code }) => `Dataset · ${editor.staged?.find((c) => (id ? c.id === id : c.database === database && c.code === code))
    ?.title.replace(/^(New|Edit|Delete) /, "") ?? "a process"}`;
  const rows = [
    ...paneApi.panes.flatMap((pane) => pane.tabs.map((id) => {
      const t = tabs.find((x) => x.id === id) || flowTabs.find((x) => x.id === id);
      return t && { t, pane, kind: kindOf(t) };
    }).filter(Boolean)),
    ...floatApi.windows.map((w) => {
      const t = w.id ? tabs.find((x) => x.id === w.id) || flowTabs.find((x) => x.id === w.id)
        : w.target?.dataset ? { id: w.key, dataset: w.target.dataset } : { id: w.key, exchange: w.target };
      return t && { t, pane: null, float: w, kind: kindOf(t) };
    }).filter(Boolean),
  ];
  const exchangeName = (target) => `Exchange · ${target.context?.path?.[target.context.path.length - 1] || target.row?.meta?.name || "of a flow"}`;
  const nameOf = (r) => (r.kind === "dataset" ? datasetName(r.t.dataset) : r.kind === "flow" ? r.t.flow.name : r.kind === "model" ? r.t.title?.name || "Model" : r.kind === "exchange" ? exchangeName(r.t.exchange) : labels[r.t.id]);
  const sections = (shown) => paneApi.panes.map((pane, n) => ({
    key: pane.id, label: html`<span title="A pane of the workspace">Pane ${n + 1}</span>`, items: shown.filter((r) => r.pane === pane),
    className: `pane-section ${paneApi.panes.length > 1 && pane.id === paneApi.current ? "focused" : ""} ${over?.pane === pane.id && !over.before ? "drop-here" : ""}`,
    props: target(pane), count: plural(pane.tabs.length, "tab"),
    actions: html`<button class="close-tab" onClick=${() => paneApi.closePane(pane.id)} aria-label=${`Close pane ${n + 1}`} title="Close this pane and its tabs; Undo brings them back">×</button>`,
  })).filter((section) => section.items.length).concat(shown.some((r) => r.float) ? [{
    key: "floating", label: html`<span title="The floating windows, above the panes">Floating</span>`, items: shown.filter((r) => r.float),
    className: `pane-section floating-section ${floatApi.current ? "focused" : ""}`, count: plural(floatApi.windows.length, "window"),
  }] : []);
  const mark = {
    kind: "cycle",
    state: (r) => (r.kind !== "process" ? null : r.t === baseline ? "main" : chosen.includes(r.t) ? "ticked" : "off"),
    step: (r) => set(compareStep(tabs, compare, r.t.id)),
    setAll: (list, on) => set(compareAll(tabs, compare, list.map((r) => r.t.id), on)),
    title: (r) => (r.t === baseline && chosen.length < 2 ? COMPARE_TITLES.alone : COMPARE_TITLES[mark.state(r)]),
    label: (r) => `${labels[r.t.id]}: ${{ off: "not compared", ticked: "compared", main: "the baseline" }[mark.state(r)]}`,
  };
  const name = (r) => (r.kind === "flow" ? html`<${FlowIcon} resource=${r.t.flow.resource} /> ${flowTitleNames(r.t.flow).main}${flowTitleNames(r.t.flow).qual && html` <span class="muted">${flowTitleNames(r.t.flow).qual}</span>`}`
    : r.kind === "model" ? html`<span class="model-mark"><${ModelIcon} /></span> ${nameOf(r)}`
    : r.kind === "exchange" || r.kind === "dataset" ? html`<span class="muted">${nameOf(r)}</span>`
    : html`<span class="dot" style=${{ background: compareColor(tabs.indexOf(r.t)) }}></span>${labels[r.t.id]}`);
  const tip = (r) => (r.kind === "flow" ? `Flow: ${r.t.flow.name} (${r.t.flow.place})` : r.kind === "model" ? `Impact model: ${nameOf(r)}`
    : r.kind === "exchange" || r.kind === "dataset" ? nameOf(r) : fullLabels[r.t.id]) + (r.float ? `, floating${r.float.pinned ? " (pinned)" : ""}` : "");
  const current = paneApi.panes.find((q) => q.id === paneApi.current) || lastPane;
  const focusedFloat = floatApi.windows.find((w) => w.key === floatApi.current);
  return html`
    <div class="sidebar-menu" ...${target(current)}>
      ${naming && html`<${NameDisplay} naming=${naming} setNaming=${setNaming} example=${tabs[0]?.state.root} />`}
      ${common && html`<div class="muted compare-common" title=${common}>${common}</div>`}
      <div class="row history-row">
        <${MenuButton} label="Open history ▾" title="Tabs and panes closed, the last first: bring one back" className=""
          items=${paneApi.history.length ? paneApi.history.map((h) => ({ key: `h${h.at}`, label: truncate(h.label, 48), title: h.label, run: () => paneApi.reopen(h.at) }))
            : [{ label: "Nothing closed yet", disabled: true, run: () => {} }]} />
      </div>
      <${ListView} className="tabs-list" noun="tab" rows=${rows} rowKey=${(r) => r.t.id} sections=${sections} mark=${mark} nameWidth=${90}
        empty="No process yet." filterLabel="Filter the tabs" match=${nameOf}
        selected=${focusedFloat ? focusedFloat.id || focusedFloat.key : current?.active ?? null}
        onSelect=${(r) => showTab(r.pane, r.t, r.float)} onUse=${(r) => showTab(r.pane, r.t, r.float)}
        onOpen=${(r, e) => { if (r.kind === "process" || r.float) openWindow(e, r.pane, r.t, r.float); }}
        hint="Click: show it · Right-click or Space: the window of its process · Drag: move it to another pane"
        rowClass=${(r) => `tab-row ${r.kind}-row ${r.float ? (r.float.key === floatApi.current ? "shown" : "") : r.pane.active === r.t.id ? "shown" : ""} ${r.kind === "process" && !chosen.includes(r.t) ? "off" : ""} ${!r.float && over?.pane === r.pane.id && over.before === r.t.id ? "drop-before" : ""}`}
        drag=${(r) => (r.float ? {} : { draggable: "true", onDragStart: (e) => { e.dataTransfer.setData("text/plain", r.t.id); e.dataTransfer.effectAllowed = "move"; paneApi.drag(r.t.id); },
          onDragEnd: () => { paneApi.drag(null); setOver(null); }, ...target(r.pane, r.t.id) })}
        columns=${[
          { key: "name", label: "Tab", sort: false, value: nameOf, cell: name, tip },
          { key: "actions", label: "", kind: "actions", sort: false, width: 52, value: () => "", cell: (r) => html`
            ${r.kind === "process" && html`<button class="view-options-btn" data-view-options=${r.t.id} onClick=${(e) => openViewOptions(e, r.pane, r.t, r.float)} aria-label=${`View options of ${labels[r.t.id]}`}
              title="View options: display, cut-off, organise, group, colours, rows (v for the tab in focus)"><${SlidersIcon} /></button>`}
            <button class="close-tab" onClick=${(e) => { e.stopPropagation(); if (r.float) floatApi.close(r.float.key); else paneApi.close(r.t.id); }} aria-label=${`Close ${nameOf(r)}`}
              title=${r.float ? "Close the window" : "Close it (w); Undo brings it back"}>×</button>` },
        ]} />
      ${dragging && html`<div class="pane-new ${over?.fresh ? "drop-here" : ""}" ...${fresh}>Drop here: a new pane</div>`}
    </div>`;
}
