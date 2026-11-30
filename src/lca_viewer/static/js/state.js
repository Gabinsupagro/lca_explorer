// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Shared state of the workspace, written in one module and read in others: the contexts, the registries of the tabs (openers, setters), the tree that owns the keys, the process being dragged.
import { createContext } from "preact";

export {
  dragProcess, EditorContext, keyboardOwner, MODEL_WINDOW_OPENERS, PicksContext, processDrag, ROOT_SETTERS,
  SETTINGS, setKeyboardOwner, TAB_API, TabUseContext, takeProcessDrag, VIEW_OPTIONS_OPENERS, WINDOW_OPENERS, WindowsContext
};

// ---------------------------------------------------------------- editing: shared pieces
// What the windows, the panes and the left sidebar need of editing (App): { origin (the project the open database was
// built from), staged, locked, affected, outdated, applied (counts the changes written), stage(change), unstage(id),
// unstageAll(), findStaged(test), onApplied(), rebuild(), isEditing(window key), setEditing(window key, on),
// showChanges(), openDataset(target, event), newProcess(template: { database, code }?, pickTemplate?) }
const EditorContext = createContext({ staged: [], locked: [], affected: [], isEditing: () => false, setEditing: () => {} });
// What a double-click (or Enter) on a row of a process, a flow or a model does in the tab it is in (docs/ui.md, *Row
// clicks*): ``process(index, inTab)``, ``flow(target, inTab)`` (``target``: { flow }), ``model(method, inTab)``. ``inTab``:
// Ctrl/⌘, in a new tab. Given by each tab (``TabTree``, ``FlowTab``, ``ModelTab``) to its lists and windows: a process
// becomes the process of a process tab, a flow the flow of a flow tab, a model the model of a model tab; anything else
// opens in a new tab.
const TabUseContext = createContext(null);
// The floating windows of the workspace (``App``): { open(target, from), closeUnpinned(except), unpinnedOpen(except) }.
// A tab or a window opens an object (a process, a flow, an impact model, an exchange) in a floating window here; the
// windows are above the panes, not in a tab, so they stay when another tab is shown.
const WindowsContext = createContext(null);
const PicksContext = createContext(null);
// ---------------------------------------------------------------- process view (one tab)
// The tree that takes keyboard navigation: the one clicked last (several can be visible in pane)
let keyboardOwner = null;
const setKeyboardOwner = (id) => { keyboardOwner = id; };
const TAB_API = {};  // tab id -> { view, setView } of the tab: the comparison's group rules take their colours from a view
const WINDOW_OPENERS = {};  // tab id -> the function that opens the window of the object of the tab (a process, a flow) at (x, y): the Tabs panel
const MODEL_WINDOW_OPENERS = {};  // tab id (process, flow or model tab) -> the function that opens the impact model window of a method (the Methods panel)
const ROOT_SETTERS = {};  // tab id -> the function that makes a process the process of the tab (the search in the top bar)
const VIEW_OPTIONS_OPENERS = {};  // process tab id -> the function that opens the window of the tab's view options at (x, y): the Tabs panel, key v
const SETTINGS = {};  // ``open(section)``: opens the Settings dialog at a section (App): the mapping files' menu, Projects
// ---------------------------------------------------------------- dragging a process
// The process being dragged from a row (an activity index), for the panes and the Tabs panel to take
let processDrag = null;
// The process dragged from the search, once: the drop takes it
const takeProcessDrag = () => { const drag = processDrag; processDrag = null; return drag; };
// Props that make a row draggable as a process (none without an index)
const dragProcess = (index) => (index == null ? {} : {
  draggable: true,
  onDragStart: (e) => { processDrag = { index }; e.dataTransfer.setData("text/plain", String(index)); e.dataTransfer.effectAllowed = "copy"; },
  onDragEnd: () => { processDrag = null; document.dispatchEvent(new CustomEvent("lca-dragend")); },
});
