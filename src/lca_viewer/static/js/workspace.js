// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The workspace (glossary 1.1): panes, splits, tabs (`PaneView`, `LayoutView`), saved workspace, `newId`.
import { useContext, useLayoutEffect, useRef } from "preact/hooks";
import { html } from "./html.js";
import { STORAGE_KEY } from "./api.js";
import { EditorContext, processDrag, takeProcessDrag } from "./state.js";
import { flowTitleNames, processLabel, processNames } from "./names.js";
import { pick } from "./rows.js";
import { CompareIcon, FlowIcon, ModelIcon, ProcessIcon } from "./icons.js";
import { showUndock } from "./windows.js";

export {
  compareTitle, insertTab, LayoutView, loadWorkspace, mapPanes, newId, paneOfTab, panesOf, PaneView, processTitleOf,
  removeFromPane, resizeSplit, saveWorkspace, tabTitleNames
};

// ---------------------------------------------------------------- workspace: tabs and pane
// Like a notes app: each tab is one process; panes hold tabs and can be split
// left/right or top/bottom by dragging a tab onto a pane's edge. The Rules panel (left) shows the rules of the active
// tab of the pane used last; a process tab's charts and contributions are panels of its own window.
const WORKSPACE_KEY = `${STORAGE_KEY}.workspace`;
let idCounter = 0;
const newId = (prefix) => `${prefix}${Date.now().toString(36)}${(idCounter++).toString(36)}`;
function loadWorkspace() {
  try { return JSON.parse(localStorage.getItem(WORKSPACE_KEY) || "null"); } catch { return null; }
}
function saveWorkspace(workspace) {
  try { localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace)); } catch { /* storage unavailable */ }
}

// Layout: { type: "pane", id, tabs, active } or { type: "split", id, dir: "row" | "column", children, sizes }
const panesOf = (node) => (node.type === "pane" ? [node] : node.children.flatMap(panesOf));
// Applies fn (pane → pane, split or null) to every pane; empty splits disappear, a split
// left with one child is replaced by it, a split inside a split of the same direction is flattened
function mapPanes(node, fn) {
  if (node.type === "pane") return fn(node);
  const children = [], sizes = [];
  node.children.forEach((child, i) => {
    const mapped = mapPanes(child, fn);
    if (!mapped) return;
    if (mapped.type === "split" && mapped.dir === node.dir) {
      const total = mapped.sizes.reduce((a, b) => a + b, 0);
      mapped.children.forEach((c, j) => { children.push(c); sizes.push(node.sizes[i] * mapped.sizes[j] / total); });
    } else {
      children.push(mapped);
      sizes.push(node.sizes[i]);
    }
  });
  if (!children.length) return null;
  if (children.length === 1) return children[0];
  return { ...node, children, sizes };
}
function removeFromPane(layout, paneId, tabId) {
  return mapPanes(layout, (p) => {
    if (p.id !== paneId) return p;
    const tabs = p.tabs.filter((t) => t !== tabId);
    if (!tabs.length) return null;
    const i = p.tabs.indexOf(tabId);
    return { ...p, tabs, active: p.active === tabId ? tabs[Math.min(i, tabs.length - 1)] : p.active };
  });
}
// zone: "center" (into the pane, before the tab ``before`` or last) or an edge: a new pane there
function insertTab(layout, paneId, tabId, zone, before = null) {
  return mapPanes(layout, (p) => {
    if (p.id !== paneId) return p;
    if (zone === "center") {
      const tabs = p.tabs.filter((t) => t !== tabId);
      const at = before ? tabs.indexOf(before) : -1;
      tabs.splice(at < 0 ? tabs.length : at, 0, tabId);
      return { ...p, tabs, active: tabId };
    }
    const pane = { type: "pane", id: newId("p"), tabs: [tabId], active: tabId };
    const first = zone === "left" || zone === "top";
    return { type: "split", id: newId("s"), dir: zone === "left" || zone === "right" ? "row" : "column",
             children: first ? [pane, p] : [p, pane], sizes: [1, 1] };
  });
}
function resizeSplit(node, splitId, sizes) {
  if (node.type === "pane") return node;
  if (node.id === splitId) return { ...node, sizes };
  return { ...node, children: node.children.map((c) => resizeSplit(c, splitId, sizes)) };
}
const paneOfTab = (layout, tabId) => panesOf(layout).find((p) => p.tabs.includes(tabId));

// The title of a process tab: its name, location and index, and what the Name display may ask for (the product…)
const processTitleOf = (root) => ({ ...pick(root, ["reference_product", "unit", "activity_type", "isic", "cpc", "database",
  ...Object.keys(root).filter((k) => k.startsWith("classification."))]),
  name: root.name, location: root.location, index: root.index });
// The title of a compare tab, named after its baseline (``root``; none: nothing is compared yet)
const compareTitle = (root) => ({ compare: true, name: "Compare", process: root ? processTitleOf(root) : null });
// A tab's title as the Name display has it: { main, qual } (process or flow tabs), the model tabs by their name, a
// compare tab with its process in grey
function tabTitleNames(title) {
  if (!title) return { main: "New tab", qual: "" };
  if (title.compare) return { main: title.name, qual: title.what ? title.of || "" : title.process ? processLabel(title.process) : "" };
  if (title.model !== undefined) return { main: title.name, qual: "" };
  if (title.flow !== undefined) return flowTitleNames({ name: title.name, place: title.location });
  return processNames(title);
}
// The kind of the object of a tab, from its title: its colour (--kind-process, --kind-flow, --kind-model, --kind-compare
// of style.css)
const kindOfTitle = (title) => (title?.compare ? "compare" : title?.model !== undefined ? "model" : title?.flow !== undefined ? "flow" : "process");
// The tooltip of a tab: its object in full (a long name is cut short on the tab), after the name shown when that holds
// parts the rest does not (the Name display)
function tabTip(title) {
  if (!title) return "New tab: choose a process";
  if (title.compare && title.what) return `Compare window of ${title.what === "flow" ? "flows" : "impact models"}${title.of ? `, baseline: ${title.of}` : ""}`;
  if (title.compare) return `Compare window${title.process ? `, baseline: ${title.process.name} (${title.process.location})` : ""}`;
  if (title.model !== undefined) return `Impact model: ${title.name}`;
  const full = `${title.reference_product ? `${title.reference_product} | ` : ""}${title.name}${title.location ? ` (${title.location})` : ""}`;
  const { main, qual } = tabTitleNames(title);
  const shown = [main, qual].filter(Boolean);
  return shown.some((part) => !full.includes(part)) ? `${shown.join(" · ")}\n${full}` : full;
}
// A tab bar with more tabs than it holds scrolls: the active tab, with its ×, is brought into view (left of the +, which
// stays at the right) when one of ``changes`` does, or the bar is resized
function useActiveTabInView(bar, changes) {
  useLayoutEffect(() => {
    const list = bar.current;
    if (!list) return;
    const show = () => {
      const tab = list.querySelector(".pane-tab.active");
      if (!tab) return;
      const room = list.getBoundingClientRect(), at = tab.getBoundingClientRect();
      const right = room.right - (list.querySelector(".new-tab")?.offsetWidth ?? 0) - 12;
      if (at.left < room.left + 8) list.scrollLeft -= room.left + 8 - at.left;
      else if (at.right > right) list.scrollLeft += Math.min(at.right - right, at.left - room.left - 8);
    };
    show();
    const resized = new ResizeObserver(show);
    resized.observe(list);
    return () => resized.disconnect();
  }, changes);
}
// The wheel over a tab bar scrolls its tabs
function scrollTabs(e) {
  const list = e.currentTarget;
  if (list.scrollWidth <= list.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  e.preventDefault();
  list.scrollLeft += e.deltaY;
}
// A tab dragged (``dragging``) docks on a tab bar (there, before the tab under the pointer) or on a quarter at a pane's
// edge (a new pane on that side); anywhere else in the pane, or at an edge of its own pane when it is that pane's only
// tab (it would land back where it is), it is undocked: a floating window there (zone "float", ``actions.float``). An
// empty tab (no process chosen yet: no title) has no window to float: it moves as before. A process dragged from a row
// opens as a tab of the pane ("center") or in a new pane at its edge.
function PaneView({ pane, focused, multiple, titles, dragging, drop, setDrop, actions, children }) {
  const body = useRef(null);
  const { isEditing } = useContext(EditorContext);  // a tab in edit mode takes its colour, and the pane that shows it
  function zoneAt(e) {
    const r = body.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const edge = x < 0.25 ? "left" : x > 0.75 ? "right" : y < 0.25 ? "top" : y > 0.75 ? "bottom" : null;
    if (!dragging || !titles[dragging]) return edge || "center";
    return edge && !(pane.tabs.length === 1 && pane.tabs[0] === dragging) ? edge : "float";
  }
  const over = (zone, before = null) => (e) => {
    if (!dragging && !processDrag) return;
    e.preventDefault();
    e.stopPropagation();
    const z = typeof zone === "function" ? zone(e) : zone;
    if (z === "float") showUndock(e.clientX, e.clientY);
    if (drop?.pane !== pane.id || drop.zone !== z || drop.before !== before) setDrop({ pane: pane.id, zone: z, before });
  };
  const dropHere = (e) => {
    if ((!dragging && !processDrag) || !drop) return;
    e.preventDefault();
    const drag = takeProcessDrag(); if (drag) { const { index } = drag; setDrop(null); actions.openProcess(index, pane.id, drop.zone); return; }
    if (drop.zone === "float") actions.float(dragging, e.clientX, e.clientY);
    else actions.move(dragging, pane.id, drop.zone, drop.before);
  };
  const title = (id) => tabTitleNames(titles[id]).main;
  const bar = useRef(null);
  useActiveTabInView(bar, [pane.active, pane.tabs.join(), focused, title(pane.active)]);
  // ``focused``: the pane in focus, whose active tab is the focused window: the focus frame, in its kind's colour, round
  // its tab and its docked window, and its title on up to three lines (a floating window that has the focus takes the frame: see
  // style.css)
  return html`
    <div class="pane ${focused && multiple ? "focused" : ""} ${focused ? "window-focus" : ""} ${isEditing(pane.active) ? "editing" : ""} kind-${kindOfTitle(titles[pane.active])}" onMouseDownCapture=${() => actions.focus(pane.id)}>
      <div class="pane-tabs" role="tablist" data-pane=${pane.id} ref=${bar} onWheel=${scrollTabs} onDragOver=${over("center")} onDrop=${dropHere}>
        ${pane.tabs.map((id) => html`
          <div key=${id} role="tab" aria-selected=${id === pane.active} draggable="true"
               class="pane-tab ${id === pane.active ? "active" : ""} ${isEditing(id) ? "editing" : ""} kind-${kindOfTitle(titles[id])} ${drop?.pane === pane.id && drop.before === id ? "drop-before" : ""}"
               title=${tabTip(titles[id])}
               onClick=${() => actions.select(pane.id, id)}
               onAuxClick=${(e) => e.button === 1 && actions.close(id)}
               onDragStart=${(e) => { e.dataTransfer.setData("text/plain", id); e.dataTransfer.effectAllowed = "move"; actions.drag(id); }}
               onDragEnd=${() => actions.drag(null)}
               onDragOver=${over("center", id)}>
            ${titles[id] && kindOfTitle(titles[id]) === "process" && html`<${ProcessIcon} />`}
            ${titles[id]?.flow !== undefined && html`<${FlowIcon} resource=${titles[id].resource} />`}
            ${titles[id]?.model !== undefined && html`<span class="model-mark"><${ModelIcon} /></span>`}
            ${titles[id]?.compare && html`<span class="compare-mark"><${CompareIcon} /></span>`}
            <span class="pane-tab-title">${title(id)}</span>
            ${tabTitleNames(titles[id]).qual && html`<span class="loc">${tabTitleNames(titles[id]).qual}</span>`}
            <button class="close" aria-label="Close tab" title="Close (w, or middle-click)"
              onClick=${(e) => { e.stopPropagation(); actions.close(id); }}>×</button>
          </div>`)}
        <button class="new-tab" onClick=${() => actions.add(pane.id)} title="New tab (t)" aria-label="New tab">+</button>
      </div>
      <div class="pane-body" ref=${body} data-pane=${pane.id} onDragOver=${over(zoneAt)} onDrop=${dropHere}
           onDragLeave=${(e) => !body.current.contains(e.relatedTarget) && drop?.pane === pane.id && setDrop(null)}>
        ${children}
        ${(dragging || processDrag) && drop?.pane === pane.id && !drop.before && drop.zone !== "float" && html`<div class="drop-zone ${drop.zone}"></div>`}
      </div>
    </div>`;
}

function LayoutView({ node, renderPane, onResize }) {
  const ref = useRef(null);
  if (node.type === "pane") return renderPane(node);
  function startResize(e, i) {
    e.preventDefault();
    const total = node.sizes.reduce((a, b) => a + b, 0);
    const rect = ref.current.getBoundingClientRect();
    const span = node.dir === "row" ? rect.width : rect.height;
    const start = node.dir === "row" ? e.clientX : e.clientY;
    const [a, b] = [node.sizes[i - 1], node.sizes[i]];
    const move = (ev) => {
      const delta = ((node.dir === "row" ? ev.clientX : ev.clientY) - start) / span * total;
      const d = Math.max(-a + 0.1 * total, Math.min(b - 0.1 * total, delta));
      const sizes = [...node.sizes];
      sizes[i - 1] = a + d;
      sizes[i] = b - d;
      onResize(node.id, sizes);
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  return html`
    <div class="layout-split layout-${node.dir}" ref=${ref}>
      ${node.children.map((child, i) => [
        i > 0 && html`<div key=${`d${child.id}`} class="layout-divider" onPointerDown=${(e) => startResize(e, i)}></div>`,
        html`<div key=${child.id} class="layout-child" style=${{ flex: `${node.sizes[i]} 1 0` }}>
          <${LayoutView} node=${child} renderPane=${renderPane} onResize=${onResize} />
        </div>`,
      ])}
    </div>`;
}
