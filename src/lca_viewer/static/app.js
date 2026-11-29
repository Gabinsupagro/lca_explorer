// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The page: `App` (the top bar, the sidebars, the workspace, the status bar, the dialogs) and its render.
// The modules of the page are in js/; which module holds what: CLAUDE.md, next to this file.
import { h, render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { html } from "./js/html.js";
import {
  bumpExchangesStamp, clearAnswers, DATABASE, openDatabase, request, serverRequest, SOURCE_URL
} from "./js/api.js";
import { loadPreference, loadSaved, savePreference } from "./js/prefs.js";
import {
  EditorContext, MODEL_WINDOW_OPENERS, PicksContext, ROOT_SETTERS, TAB_API, WindowsContext
} from "./js/state.js";
import { applyNaming, DEFAULT_NAME_FORMAT, DEFAULT_NAMING, methodLabel, nameFormat } from "./js/names.js";
import { applyPalette, RULE_PALETTES } from "./js/colors.js";
import { defaultRules } from "./js/rows.js";
import { KeyboardIcon, PaletteIcon, SidebarIcon, SourceIcon } from "./js/icons.js";
import { EmptyState, Notice, Status } from "./js/overlays.js";
import { KeyedLabel } from "./js/controls.js";
import { FocusField, showUndock, undockedRect, undockPoint, undockStyle } from "./js/windows.js";
import { ProcessSearch } from "./js/search.js";
import { familyOf, initPicks, methodSummary, savePicks } from "./js/picks.js";
import { DatabaseSelect, ProjectsDialog } from "./js/projects.js";
import { bwQuery, DatasetForm, datasetUrl, EditSidebar } from "./js/edit.js";
import { ExchangeWindow } from "./js/exchanges.js";
import { FlowTab } from "./js/flow-window.js";
import { ModelTab, modelTitle } from "./js/model-window.js";
import { TabTree } from "./js/process-tab.js";
import { ComparisonView } from "./js/compare.js";
import { LeftSidebar, PanelsFollow } from "./js/sidebar.js";
import {
  insertTab, LayoutView, loadWorkspace, mapPanes, newId, paneOfTab, panesOf, PaneView, processTitleOf,
  removeFromPane, resizeSplit, saveWorkspace
} from "./js/workspace.js";
import { SettingsDialog, ShortcutsDialog } from "./js/dialogs.js";

// The panels at a first start (see DEFAULT_VIEW_COLUMNS): the tabs alone. The left sidebar (processes, methods, rules)
// opens with its icon, the method or rule set of the status bar, or Ctrl/⌘ + ←. The right sidebar is Edit mode's (View
// mode has none), open when Edit mode starts (``rightOpen``); Ctrl/⌘ + → hides or shows it there. Until a panel is resized by
// hand its width follows the window: the right sidebar 42 % of it, leaving the tree at least 720 px (its three columns and
// names); a width dragged is kept, and fitted to a smaller window.
const FIRST_PANELS = { leftOpen: false, rightOpen: true, leftWidth: 340 };
const PANEL_MIN = { left: 260, right: 280 };
// The panels never push the page wider than the window: the workspace between them keeps WORKSPACE_MIN, the rest
// (less the resizers, or the buttons that reopen a closed panel) is what the two panels can share. The left sidebar is
// fitted first (leaving the right sidebar its minimum), the right sidebar takes at most what is left; a window too small
// for both minimums squeezes the workspace, and below that ``.body`` clips rather than scrolls.
const WORKSPACE_MIN = 360;
const PANEL_EDGE = { open: 4, closed: 30 };  // a resizer, or the button that reopens the panel
const viewportWidth = () => document.documentElement.clientWidth || window.innerWidth;
const panelRoom = (leftOpen, rightOpen) => viewportWidth() - WORKSPACE_MIN
  - PANEL_EDGE[leftOpen ? "open" : "closed"] - PANEL_EDGE[rightOpen ? "open" : "closed"];
const clampWidth = (width, min, max) => Math.max(min, Math.min(width, max));
// The left sidebar's width shown (``width``: as dragged, or null), the right sidebar open or not
const leftWidthFor = (width, rightOpen) => clampWidth(width ?? FIRST_PANELS.leftWidth, PANEL_MIN.left,
  panelRoom(true, rightOpen) - (rightOpen ? PANEL_MIN.right : 0));
// The right sidebar's width shown (``width``: as dragged, or null: 42 % of the window, the tree keeping 720 px), next to
// the left sidebar's ``left`` px (0: closed)
const rightWidthFor = (width, left) => {
  const wanted = width || Math.min(Math.round(viewportWidth() * 0.42), viewportWidth() - 720);
  return clampWidth(wanted, PANEL_MIN.right, panelRoom(left > 0, true) - left);
};
const keptWidth = (name) => Number(loadPreference(name, "")) || null;
// Keeps ``value`` as the preference ``name`` when it changes (not at the first render: a default that was never chosen is
// not written, so that a later version's defaults still apply)
function useChangeSaved(name, value) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    savePreference(name, value);
  }, [value]);
}

function App() {
  const [info, setInfo] = useState(null);
  // What the database open does not have yet (``info.pending``: its exchanges, read by its build), or why it will not
  const [arriving, setArriving] = useState({ parts: [], error: null });
  useEffect(() => {
    if (!arriving.parts.length) return;
    const timer = setTimeout(() => request("/api/info").then((i) => {
      if (i.pending?.length) { setArriving((a) => ({ ...a })); return; }  // asked again in a moment
      // Read: the tabs ask their rows again (the comments and uncertainty of their exchanges come with them)
      bumpExchangesStamp();
      clearAnswers();
      setInfo(i);
      setArriving({ parts: [], error: i.pending_error || null });
    }).catch(() => setArriving((a) => ({ ...a }))), 1500);
    return () => clearTimeout(timer);
  }, [arriving]);
  // The impact methods and group rules of the workspace, which the tabs follow (see the picks above TabTree)
  const [picks, setPicks] = useState(null);
  applyNaming(picks);
  applyPalette(picks);
  useEffect(() => { if (picks && info) savePicks(info, picks); }, [picks]);
  const [error, setError] = useState(null);
  // Databases loaded in the server; null: a server without the Projects dialog (one model, plain URLs)
  const [databases, setDatabases] = useState(undefined);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Ctrl/⌘ + K: the search of the top bar
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        const input = document.querySelector(".top-bar .fu-input input");
        if (!input) return;
        e.preventDefault();
        input.focus();
        input.select();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // The process form: null (closed), or what to open it on: {} (a new process), { edit } (a dataset written
  // by the app), { copyFrom } (a process to start from), { initial } (a change staged before)
  const [datasetOpen, setDatasetOpen] = useState(null);
  // "view": the model built from the database; "edit": change processes, staged then applied together
  const [mode, setMode] = useState(() => loadPreference("mode", "view"));
  useEffect(() => savePreference("mode", mode === "compare" ? "view" : mode), [mode]);  // the page opens on the explorer
  const comparing = mode === "compare";
  const comparingRef = useRef(false);
  comparingRef.current = comparing;
  const watchStates = useRef(false);
  const [, setTick] = useState(0);
  const [compare, setCompare] = useState({});  // the comparison's choices, kept while the mode is left
  const [layout, setLayout] = useState(null);
  const [focus, setFocus] = useState(null);
  const [titles, setTitles] = useState({});
  const [dragging, setDragging] = useState(null);
  const [drop, setDrop] = useState(null);
  // The panels as the user left them, else those of a first start (FIRST_PANELS); a width is null until dragged
  const [rightOpen, setRightOpen] = useState(() => loadPreference("sideOpen", FIRST_PANELS.rightOpen ? "1" : "0") === "1");
  const [rightWidth, setRightWidth] = useState(() => keptWidth("sideWidth"));
  useChangeSaved("sideOpen", rightOpen ? "1" : "0");
  useChangeSaved("sideWidth", rightWidth ? String(rightWidth) : "");
  // The left sidebar: the impact methods and the group rules (the picks of the workspace)
  const [leftOpen, setLeftOpen] = useState(() => loadPreference("leftOpen", FIRST_PANELS.leftOpen ? "1" : "0") === "1");
  const [leftWidth, setLeftWidth] = useState(() => keptWidth("leftWidth"));
  const [leftTab, setLeftTab] = useState(() => { const t = loadPreference("leftTab", "processes"); return t === "compare" || t === "view" ? "processes" : t; });
  useChangeSaved("leftOpen", leftOpen ? "1" : "0");
  useChangeSaved("leftWidth", leftWidth ? String(leftWidth) : "");
  useEffect(() => savePreference("leftTab", leftTab), [leftTab]);
  // The panels' widths follow the window until dragged
  useEffect(() => {
    const onResize = () => setTick((t) => t + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  watchStates.current = comparing || (leftOpen && leftTab === "processes");
  // A side pane that is opened takes the focus (its panel's tab: ← and → switch panel)
  const opened = useRef({ left: leftOpen, right: rightOpen, mounted: false });
  useEffect(() => {
    const was = opened.current;
    opened.current = { left: leftOpen, right: rightOpen, mounted: true };
    if (!was.mounted) return;
    const focusOn = (selector) => setTimeout(() => document.querySelector(selector)?.focus({ preventScroll: true }), 40);
    if (leftOpen && !was.left) focusOn(".left-sidebar .tabs button.active");
    if (rightOpen && !was.right) focusOn(".right-sidebar .edit-title button");
  }, [leftOpen, rightOpen]);
  const processFocus = useRef([]);  // the process tabs, last in focus first (what the side and Rules panels show for a flow or model tab)
  const states = useRef({});  // tab id → its saved view (what a remounted tab starts from)
  const starts = useRef({});  // tab id → how a tab without a saved view starts
  const current = useRef({});
  // The floating windows, above the workspace (docs/ui.md, *Floating windows*): { key, id } a window with a state of its
  // own, as a tab's (a process, a flow, an impact model: ``states`` / ``starts``), or { key, target } an exchange (what
  // its tree gave it, ``target.context``); ``back``: what it showed before (←), ``pinned``, ``rect``, ``at``: where it
  // opened. At most one is not pinned: opening another replaces it.
  const [floating, setFloating] = useState([]);
  const [floatFocus, setFloatFocus] = useState(null);  // the key of the floating window in focus, else null (a pane's tab)
  current.current = { layout, focus, floating };
  // Where the open database was built from (Brightway): the project that is edited
  const origin = databases?.find((d) => d.key === DATABASE)?.brightway || null;
  const editing = mode === "edit" && !!origin;
  // v: View mode, or in View mode the view options of the tab in focus (their window); e: Edit mode (in Edit mode the tree's e opens the form of the
  // process); c: Compare mode; s: the search of the top bar. Not while typing, in a window or in a dialog.
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable], .floating-window") || document.querySelector(".modal-backdrop")) return;
      if (e.key === "v") {
        // the window of the view options of the tab in focus (View mode)
        if (mode !== "view") setMode("view");
        else {
          const { layout: shown, focus: pane } = current.current;
          const id = shown ? panesOf(shown).find((p) => p.id === pane)?.active : null;
          document.dispatchEvent(new CustomEvent("lca:custom-view", { detail: { id } }));
        }
      } else if (e.key === "e") {
        if (editing || !origin) return;
        setMode("edit");
        setRightOpen(true);
      } else if (e.key === "c") setMode("compare");
      else if (e.key === "s") {
        const input = document.querySelector(".top-bar .fu-input input");
        if (!input) return;
        input.focus();
        input.select();
      } else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mode, editing, !!origin]);
  // Ctrl/⌘ + ← and →: hide or show the left sidebar and, in Edit mode, the right one (the right sidebar; View mode has none)
  // (not while typing: there they move by word)
  const editingRef = useRef(false);
  editingRef.current = editing;
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.defaultPrevented || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]") || document.querySelector(".modal-backdrop")) return;
      if (e.key === "ArrowRight" && !editingRef.current) return;
      e.preventDefault();
      if (e.key === "ArrowLeft") setLeftOpen((open) => !open); else setRightOpen((open) => !open);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // The changes staged for the project (kept by the server) with the databases they affect and the locked ones
  const [stagedView, setStagedView] = useState({ changes: [], affected: [], locked: [] });
  const stagedChanges = stagedView.changes;
  const refreshEditor = () => origin && serverRequest(`/api/brightway/staged?${bwQuery(origin)}`).then(setStagedView).catch(() => { /* none */ });
  const refreshDatabases = () => serverRequest("/api/databases").then(setDatabases).catch(() => { /* kept as it was */ });
  useEffect(() => {
    setStagedView({ changes: [], affected: [], locked: [] });
    refreshEditor();
  }, [origin?.folder, origin?.project]);
  const stage = (change) => serverRequest("/api/brightway/staged", { folder: origin.folder, project: origin.project, change }).then(setStagedView);
  const unstage = (id) => serverRequest("/api/brightway/staged/remove", { folder: origin.folder, project: origin.project, id }).then(setStagedView);
  const unstageAll = () => serverRequest("/api/brightway/staged/remove", { folder: origin.folder, project: origin.project }).then(setStagedView);
  // What the open model shows may be wrong: the project changed since it was built (a rebuild is required), or, in
  // edit mode, staged changes affect it. Its impacts are greyed out.
  const outdated = databases?.find((d) => d.key === DATABASE)?.outdated || null;
  const stale = !!outdated || (editing && !!origin && stagedView.affected.includes(origin.database));
  const [rebuilding, setRebuilding] = useState(null);
  const rebuild = () => serverRequest("/api/load", { brightway: origin.folder, project: origin.project, database: origin.database, rebuild: true, reopen: true })
    .then(setRebuilding).catch((e) => setRebuilding({ status: "failed", error: e.message }));
  useEffect(() => {
    if (rebuilding?.status !== "running") return;
    const timer = setTimeout(() => serverRequest(`/api/jobs/${rebuilding.id}`).then((j) => {
      setRebuilding(j);
      if ((j.status === "done" || j.ready) && j.key) openDatabase(j.key);
    }).catch((e) => setRebuilding({ status: "failed", error: e.message })), 700);
    return () => clearTimeout(timer);
  }, [rebuilding]);
  // The window in focus: a floating one, else the active tab of the pane in focus
  const focusedId = floating.find((w) => w.key === floatFocus)?.id ?? (floatFocus || !layout || !focus ? null : panesOf(layout).find((p) => p.id === focus)?.active);
  const focusedRoot = focusedId ? titles[focusedId] : null;
  const [dataset, setDataset] = useState(null);
  useEffect(() => {
    setDataset(null);
    if (!editing || focusedRoot?.index == null) return;
    let live = true;
    request(`/api/activity/${focusedRoot.index}`)
      .then((a) => serverRequest(datasetUrl(origin, a.database, a.code)))
      .then((d) => live && setDataset(d))
      .catch(() => { /* not a Brightway process: nothing to edit */ });
    return () => { live = false; };
  }, [editing, origin?.folder, origin?.project, focusedRoot?.index, stagedView.locked.join("|")]);
  const editor = { editing, origin, staged: stagedChanges, locked: stagedView.locked, stale, stage, openForm: setDatasetOpen };
  // The pinned floating windows with a state of their own are kept with the workspace, as the tabs
  const persist = () => current.current.layout && saveWorkspace({ layout: current.current.layout, focus: current.current.focus, tabs: states.current,
    floating: (current.current.floating || []).filter((w) => w.pinned && w.id).map((w) => ({ id: w.id, rect: w.rect, at: w.at })) });
  useEffect(persist, [layout, focus, floating]);

  useEffect(() => {
    serverRequest("/api/databases").catch(() => null).then((list) => {
      if (list?.length && !DATABASE) { openDatabase(list[0].key); return; }  // "/" opens the first one loaded
      setDatabases(list);
      if (!list || list.some((d) => d.key === DATABASE)) showDatabase();
    });
  }, []);
  const showDatabase = () => {
    clearAnswers();
    request("/api/info").then((i) => {
      const saved = loadWorkspace();
      let seed = null;  // a workspace saved before the picks: its first tab gives the method and the rules
      if (saved?.layout && panesOf(saved.layout).some((p) => p.tabs.length)) {
        states.current = saved.tabs || {};
        const first = panesOf(saved.layout)[0];
        seed = states.current[first.active] || states.current[first.tabs[0]] || null;
        setTitles(Object.fromEntries(Object.entries(states.current).map(([id, s]) => [id, s?.root ? processTitleOf(s.root)
          : s?.flow ? { name: s.flow.name, location: s.flow.place, flow: s.flow.flow, resource: s.flow.resource }
          : s?.model ? modelTitle(i, s.model.method) : null])));
        setLayout(saved.layout);
        setFocus(panesOf(saved.layout).some((p) => p.id === saved.focus) ? saved.focus : panesOf(saved.layout)[0].id);
        setFloating((saved.floating || []).filter((w) => states.current[w.id])
          .map((w) => ({ key: newId("w"), id: w.id, back: [], pinned: true, rect: w.rect || null, at: w.at || { x: 200, y: 120 } })));
      } else {
        // First start, or a view saved before tabs existed
        const id = newId("t"), old = loadSaved();
        seed = old;
        starts.current[id] = old ? { state: old } : { defaultRoot: true };
        const pane = { type: "pane", id: newId("p"), tabs: [id], active: id };
        setLayout(pane);
        setFocus(pane.id);
      }
      setPicks(initPicks(i, seed));
      setInfo(i);
      setArriving({ parts: i.pending || [], error: i.pending_error || null });
    }).catch((e) => setError(e.message));
  };

  const initialOf = (id) => (states.current[id] ? { state: states.current[id] } : starts.current[id]);
  const activeTabOf = (paneId) => (layout ? panesOf(layout).find((p) => p.id === paneId)?.active : null);
  // The comparison, and the list of tabs of the left sidebar, read the states of the tabs: they are drawn again when one changes
  const onSave = (id, state) => { states.current[id] = state; persist(); if (watchStates.current) setTick((t) => t + 1); };
  const onTitle = (id, root) => setTitles((t) => ({ ...t, [id]: root ? (root.flow !== undefined ? { name: root.name, location: root.location, flow: root.flow, resource: root.resource }
    : root.model !== undefined ? { name: root.name, model: root.model }
    : processTitleOf(root)) : null }));
  // A flow tab (its panels, no tree): its state, or how it starts, has ``flow``
  const flowOf = (id) => states.current[id]?.flow || starts.current[id]?.state?.flow || starts.current[id]?.flow || null;
  // A model tab (the impact model window): its state, or how it starts, has ``model`` ({ method, compare, organize })
  const modelOf = (id) => states.current[id]?.model || starts.current[id]?.state?.model || starts.current[id]?.model || null;
  // Tabs with no tree, whose settings a new process tab does not take
  const treeless = (id) => !!(flowOf(id) || modelOf(id));
  // What a new tab opened from tab ``from`` starts with: a flow, a model, or a process with the settings of ``from``
  const startFrom = (from, root) => (root?.flow !== undefined ? { flow: root }
    : root?.model?.method !== undefined ? { model: root.model }
    : { inherit: treeless(from) ? null : states.current[from], root });
  function openTab(paneId, start, zone = "center") {
    const id = newId("t");
    starts.current[id] = start;
    setLayout((l) => {
      const pane = panesOf(l).find((p) => p.id === paneId);
      // a new tab goes right after the pane's active one
      const after = pane.tabs[pane.tabs.indexOf(pane.active) + 1] ?? null;
      const next = insertTab(l, paneId, id, zone, after);
      setFocus(paneOfTab(next, id).id);
      return next;
    });
  }
  // ---- floating windows
  // What a floating window shows of ``target``, opened from window ``from``: { id } (a process, a flow, an impact model:
  // a state of its own, which a tab could have) or { target } (an exchange)
  async function windowContent(target, from) {
    if (target.exchange) return { target };
    const id = newId("t");
    if (target.category !== undefined) starts.current[id] = { model: { method: target.category } };
    else if (target.flow !== undefined) {
      starts.current[id] = { flow: { flow: target.flow, flows: target.flows, labels: target.labels, method: target.method,
        scope: target.scope || null, tab: target.tab || null } };
    } else {
      const found = await request(`/api/activity/${target.index}?method=${picks.method}`);
      starts.current[id] = startFrom(from, found);
    }
    return { id };
  }
  const forget = (content) => { if (content?.id) { delete states.current[content.id]; delete starts.current[content.id]; } };
  const forgetWindow = (w) => { forget(w); w.back.forEach(forget); };
  const windowsApi = {
    open: async (target, from) => {
      let content;
      try { content = await windowContent(target, from); } catch { return; }
      const key = newId("w");
      setFloating((list) => {
        list.filter((w) => !w.pinned).forEach(forgetWindow);
        return [...list.filter((w) => w.pinned), { key, ...content, back: [], pinned: false, rect: null, at: { x: target.x ?? 240, y: target.y ?? 140 } }];
      });
      setFloatFocus(key);
    },
    // The window not pinned, but window ``except`` (the one asking)
    closeUnpinned: (except) => setFloating((list) => {
      if (!list.some((w) => !w.pinned && w.key !== except)) return list;
      list.filter((w) => !w.pinned && w.key !== except).forEach(forgetWindow);
      return list.filter((w) => w.pinned || w.key === except);
    }),
    unpinnedOpen: (except) => (current.current.floating || []).some((w) => !w.pinned && w.key !== except),
  };
  // A link followed inside floating window ``key``: it shows ``target`` in place, ← comes back
  async function followWindow(key, target) {
    const w = current.current.floating.find((x) => x.key === key);
    if (!w) return;
    let content;
    try { content = await windowContent(target, w.id); } catch { return; }
    setFloating((list) => list.map((x) => (x.key === key
      ? { key, ...content, back: [...x.back, x.id ? { id: x.id } : { target: x.target }], pinned: x.pinned, rect: x.rect, at: x.at } : x)));
  }
  const backWindow = (key) => setFloating((list) => list.map((x) => {
    if (x.key !== key || !x.back.length) return x;
    forget(x);
    const previous = x.back[x.back.length - 1];
    return { key, ...previous, back: x.back.slice(0, -1), pinned: x.pinned, rect: x.rect, at: x.at };
  }));
  function closeWindow(key) {
    setFloating((list) => { const w = list.find((x) => x.key === key); if (w) forgetWindow(w); return list.filter((x) => x.key !== key); });
    setFloatFocus((f) => (f === key ? null : f));
  }
  // Pinned, it stays; unpinned, it is the one window not pinned (another one not pinned closes)
  const pinWindow = (key) => setFloating((list) => {
    const w = list.find((x) => x.key === key);
    if (!w) return list;
    if (!w.pinned) return list.map((x) => (x.key === key ? { ...x, pinned: true } : x));
    list.filter((x) => !x.pinned).forEach(forgetWindow);
    return list.filter((x) => x.pinned || x.key === key).map((x) => (x.key === key ? { ...x, pinned: false } : x));
  });
  const moveWindow = (key, rect) => setFloating((list) => list.map((x) => (x.key === key ? { ...x, rect } : x)));
  // Docked: the same window, with its state, becomes a tab of a pane (``place``: { pane, zone }, else the pane in focus)
  function dockWindow(key, place) {
    const w = current.current.floating.find((x) => x.key === key);
    if (!w?.id) return;
    w.back.forEach(forget);
    setFloating((list) => list.filter((x) => x.key !== key));
    setFloatFocus((f) => (f === key ? null : f));
    setLayout((l) => {
      const paneId = place?.pane && panesOf(l).some((q) => q.id === place.pane) ? place.pane : current.current.focus;
      const pane = panesOf(l).find((q) => q.id === paneId);
      const next = insertTab(l, paneId, w.id, place?.zone || "center", pane.tabs[pane.tabs.indexOf(pane.active) + 1] ?? null);
      setFocus(paneOfTab(next, w.id).id);
      return next;
    });
  }
  // What was closed, the last first: a notice offers to bring it back, and the Tabs panel while any is kept
  const closedStack = useRef([]);
  const [notice, setNotice] = useState(null);  // the notice at the bottom of the page: { message }
  const [closedCount, setClosedCount] = useState(0);
  function remember(list, message) {
    closedStack.current = [...closedStack.current.slice(-19), list];
    setClosedCount(closedStack.current.length);
    setNotice({ message });
  }
  // ``at``: which of the closed ones (the last by default)
  function reopenClosed(at = closedStack.current.length - 1) {
    const [list] = closedStack.current.splice(at, 1);
    setClosedCount(closedStack.current.length);
    setNotice(null);
    if (!list) return;
    setLayout((l) => {
      let next = l, made = null;
      for (const snap of list) {
        if (snap.state) states.current[snap.id] = snap.state; else starts.current[snap.id] = snap.start || { inherit: null };
        if (panesOf(next).some((q) => q.id === snap.pane)) next = insertTab(next, snap.pane, snap.id, "center", snap.before);
        else if (made) next = insertTab(next, made, snap.id, "center", null);
        else { next = insertTab(next, panesOf(next)[0].id, snap.id, "right"); made = paneOfTab(next, snap.id).id; }
      }
      setFocus(paneOfTab(next, list[list.length - 1].id).id);
      return next;
    });
  }
  useEffect(() => {
    const clear = () => setDrop(null);
    document.addEventListener("lca-dragend", clear);
    return () => document.removeEventListener("lca-dragend", clear);
  }, []);
  // The key of the window just undocked: it rises above the others and takes the keys as it is drawn, though pinned
  const raised = useRef(null);
  // The layout once tabs left it (closed, undocked): a pane left empty closes and the focus goes to a pane still there;
  // with no tab left (``next`` null), the workspace starts again from an empty tab
  function layoutAfter(next) {
    if (next) {
      setFocus((f) => (panesOf(next).some((q) => q.id === f) ? f : panesOf(next)[0].id));
      return next;
    }
    const fresh = newId("t");
    starts.current[fresh] = { inherit: null };
    const empty = { type: "pane", id: newId("p"), tabs: [fresh], active: fresh };
    setFocus(empty.id);
    return empty;
  }
  const actions = {
    focus: (paneId) => { setFloatFocus(null); if (paneId !== focus) setFocus(paneId); },
    select: (paneId, id) => setLayout((l) => mapPanes(l, (p) => (p.id === paneId ? { ...p, active: id } : p))),
    add: (paneId) => openTab(paneId, { inherit: treeless(activeTabOf(paneId)) ? null : states.current[activeTabOf(paneId)] }),
    close: (id) => {
      const pane = paneOfTab(current.current.layout, id);
      remember([{ id, state: states.current[id], start: starts.current[id], pane: pane.id, before: pane.tabs[pane.tabs.indexOf(id) + 1] ?? null }],
        `Closed ${titles[id] ? titles[id].name : "a tab"}`);
      delete states.current[id];
      delete starts.current[id];
      setLayout((l) => layoutAfter(removeFromPane(l, paneOfTab(l, id).id, id)));
    },
    // A window (a pane) with its tabs
    closePane: (paneId) => {
      const pane = panesOf(current.current.layout).find((q) => q.id === paneId);
      if (!pane) return;
      remember(pane.tabs.map((id) => ({ id, state: states.current[id], start: starts.current[id], pane: paneId, before: null })),
        `Closed a pane of ${pane.tabs.length} ${pane.tabs.length === 1 ? "tab" : "tabs"}`);
      pane.tabs.forEach((id) => { delete states.current[id]; delete starts.current[id]; });
      setLayout((l) => layoutAfter(mapPanes(l, (q) => (q.id === paneId ? null : q))));
    },
    // Undocked: tab ``id`` dropped at (x, y) where it would not dock again becomes a floating window there, the same
    // window with its state (the reverse of ``dockWindow``), in focus. It is pinned: a window placed by hand should
    // not close on the next click elsewhere or when another window opens, and it is kept with the workspace.
    float: (id, x, y) => {
      setDragging(null);
      setDrop(null);
      if (!titles[id] || !paneOfTab(current.current.layout, id)) return;
      const key = newId("w");
      setFloating((list) => [...list, { key, id, back: [], pinned: true, rect: undockedRect(x, y), at: { x, y } }]);
      setFloatFocus(key);
      setLayout((l) => layoutAfter(removeFromPane(l, paneOfTab(l, id).id, id)));
      raised.current = key;  // on top, with the keys, once it is drawn (``win.raise``)
    },
    // A process opened in a new tab of a window (``zone``: "center", or an edge: a new pane there)
    openProcess: async (index, paneId, zone = "center") => {
      try {
        const found = await request(`/api/activity/${index}?method=${picks.method}`);
        openTab(paneId, startFrom(activeTabOf(paneId), found), zone);
      } catch { /* not a process of this database */ }
    },
    reopen: (at) => reopenClosed(at),
    drag: (id) => { setDragging(id); if (!id) setDrop(null); },
    move: (id, paneId, zone, before) => {
      setDragging(null);
      setDrop(null);
      setLayout((l) => {
        const source = paneOfTab(l, id);
        if (source.id === paneId && zone !== "center" && source.tabs.length === 1) return l;  // nothing to split off
        let next = insertTab(l, paneId, id, zone, before);
        if (zone !== "center" || source.id !== paneId) next = removeFromPane(next, source.id, id);
        setFocus(paneOfTab(next, id).id);
        return next;
      });
    },
  };

  // The picks the tabs follow, with the changes the menus make (a name taken by another set gets a number)
  const freshName = (name, sets) => { let n = name, k = 1; while (n in sets) n = `${name} ${++k}`; return n; };
  const picksApi = picks && {
    ...picks, rules: picks.sets[picks.set],
    setMethod: (method) => setPicks((l) => ({ ...l, method })),
    setChartMethods: (chartMethods) => setPicks((l) => ({ ...l, chartMethods })),
    setAttribution: (attribution) => setPicks((l) => ({ ...l, attribution })),
    setNameFormat: (format) => setPicks((l) => ({ ...l, nameFormat: format })),
    setNaming: (naming) => setPicks((l) => ({ ...l, naming })),
    // choosing a palette, or making one, clears the colours picked for rules
    setPalette: (palette) => setPicks((l) => ({ ...l, palette, ruleColors: {} })),
    addPalette: (name, colors) => setPicks((l) => { const n = freshName(name, { ...RULE_PALETTES, ...l.palettes }); return { ...l, palettes: { ...l.palettes, [n]: colors }, palette: n, ruleColors: {} }; }),
    pickColor: (key, color) => setPicks((l) => { const { [key]: old, ...rest } = l.ruleColors || {}; return { ...l, ruleColors: color ? { ...rest, [key]: color } : rest }; }),
    setRules: (rules) => setPicks((l) => ({ ...l, sets: { ...l.sets, [l.set]: rules } })),
    chooseSet: (set) => setPicks((l) => ({ ...l, set })),
    // The rules of a view file as a set of their own, now in use
    loadSet: (name, rules) => setPicks((l) => { const n = freshName(name, l.sets); return { ...l, set: n, sets: { ...l.sets, [n]: rules } }; }),
    // The settings of a first start: the method, the models shown together, the rules, the names and the palette, and the panels
    resetDefaults: () => {
      setPicks((l) => ({ ...l, method: info.default_method, chartMethods: familyOf(info, info.default_method),
        sets: { ...l.sets, Default: defaultRules() }, set: "Default", palette: "auto", ruleColors: {}, nameFormat: DEFAULT_NAME_FORMAT, naming: DEFAULT_NAMING, attribution: "first_match" }));
      setLeftOpen(FIRST_PANELS.leftOpen); setRightOpen(FIRST_PANELS.rightOpen); setLeftWidth(null); setRightWidth(null);
    },
    addSet: (name, copy) => setPicks((l) => { const n = freshName(name, l.sets); return { ...l, set: n, sets: { ...l.sets, [n]: copy ? l.sets[l.set] : [] } }; }),
    renameSet: (name) => setPicks((l) => {
      const n = freshName(name, l.sets);
      return { ...l, set: n, sets: Object.fromEntries(Object.entries(l.sets).map(([k, v]) => [k === l.set ? n : k, v])) };
    }),
    deleteSet: () => setPicks((l) => { const { [l.set]: gone, ...sets } = l.sets; return { ...l, sets, set: Object.keys(sets)[0] }; }),
    // Show the Methods or Rules panel
    show: (what) => { setLeftTab(what); setLeftOpen(true); },
    // The colours (Settings dialog)
    showColours: () => setSettingsOpen(true),
  };
  // ``centre``: the search of a process (a model is open), in the middle of the bar
  const topBar = (centre) => html`
    <header class="top-bar">
      <div class="top-left">
      <h1>LCA Explorer</h1>
      <${DatabaseSelect} databases=${databases} />
      ${databases && html`<button onClick=${() => setProjectsOpen(true)}
        title="Projects: open, add, rename, lock or remove a database">Projects</button>`}
      ${editing && html`<span class="mode-badge" title="Edit mode: changes are staged, then made together in the project">Edit mode</span>`}
      ${outdated && html`<button class="primary" disabled=${rebuilding?.status === "running"} onClick=${rebuild}
        title=${`${outdated}: the database has to be built again, and its impacts are greyed out until then`}>
        ${rebuilding?.status === "running" ? "Rebuilding…" : "Rebuild required"}</button>`}
      ${rebuilding?.status === "failed" && html`<${Status} kind="failed" title=${rebuilding.error}>Rebuild failed<//>`}
      ${arriving.parts.length ? html`<${Status} kind="busy"
        title="The tree and the impacts are ready. The build is still reading the exchanges of the processes (their comments, uncertainty and pedigree): they show in the tree and the windows once read.">Reading exchanges…<//>`
        : arriving.error && html`<${Status} kind="failed" title=${arriving.error}>Exchanges not read<//>`}
      </div>
      <div class="top-centre">${centre}</div>
      <div class="top-right">
      ${databases && html`
        <span class="mode-switch" role="group" aria-label="Mode">
          <button class=${`has-key ${!editing && !comparing ? "primary" : ""}`} onClick=${() => setMode("view")}
            title="View (v): explore the results of the database"><${KeyedLabel} label="View" k="v" /></button>
          <button class=${`has-key ${comparing ? "primary" : ""}`} onClick=${() => setMode("compare")}
            title="Compare (c): the processes of several tabs: contribution by group, difference, impact categories"><${KeyedLabel} label="Compare" k="c" /></button>
          <button class=${`has-key ${editing ? "primary" : ""}`} disabled=${!origin} onClick=${() => { setMode("edit"); setRightOpen(true); }}
            title=${origin ? "Edit (e): change processes, staged then made together and the model built again" : "Open a database of a Brightway project to edit it"}>
            <${KeyedLabel} label="Edit" k="e" />${stagedChanges.length ? ` (${stagedChanges.length} staged)` : ""}</button>
        </span>`}
      </div>
    </header>
    ${shortcutsOpen && html`<${ShortcutsDialog} onClose=${() => setShortcutsOpen(false)} />`}
    ${settingsOpen && html`<${SettingsDialog} picks=${picksApi} onClose=${() => setSettingsOpen(false)} />`}
    ${projectsOpen &&html`<${ProjectsDialog} onClose=${() => setProjectsOpen(false)} onDatabases=${setDatabases} onLocks=${refreshEditor} />`}
    ${datasetOpen && origin && html`<${DatasetForm} current=${origin} edit=${datasetOpen.edit} initial=${datasetOpen.initial}
      copyFrom=${datasetOpen.copyFrom} deleted=${new Set(stagedChanges.filter((c) => c.kind === "delete").map((c) => `${c.database}/${c.code}`))}
      staged=${stagedChanges} locked=${stagedView.locked} onStage=${stage} onClose=${() => setDatasetOpen(null)} />`}`;
  if (databases && !databases.some((d) => d.key === DATABASE)) {
    // Nothing loaded yet, or the database of this address is not loaded any more
    return html`
      <div class="app">
        ${topBar(null)}
        <div class="welcome"><${ProjectsDialog} missing=${DATABASE && decodeURIComponent(DATABASE)} /></div>
      </div>`;
  }
  if (!info || !layout || !picks) return error ? html`<${EmptyState}>${error}<//>` : html`<${EmptyState} busy>Opening the database…<//>`;
  const allTabs = panesOf(layout).flatMap((p) => p.tabs);
  const showStaged = !editing && !!origin && stagedChanges.length > 0;
  const focusedFloat = floating.find((w) => w.key === floatFocus) || null;
  const focusedTab = focusedFloat?.id ?? (focusedFloat ? null : activeTabOf(focus));
  // The floating windows with a state of their own are windows as the tabs are: compared, in the Rules panel, in focus
  const floatIds = floating.filter((w) => w.id).map((w) => w.id);
  const windowIds = [...allTabs, ...floatIds];
  const compareTabs = windowIds.filter((id) => states.current[id]?.root).map((id) => ({ id, state: states.current[id], title: titles[id] }));
  // The right sidebar is Edit mode's alone (the right sidebar): in View mode a process tab's window has what it held
  const rightVisible = rightOpen && editing;
  const leftShown = leftWidthFor(leftWidth, rightVisible), rightShown = rightWidthFor(rightWidth, leftOpen ? leftShown : 0);
  // The Tabs panel lists the flow and model tabs too (with their icon; they are not compared)
  const flowTabs = windowIds.filter(treeless).map((id) => ({ id, flow: flowOf(id), model: modelOf(id), title: titles[id] }));
  // The Rules panel is filled by process tabs (their slots groups-<id>): with a flow or model tab in focus it shows the
  // process tab last in focus (else the first open one), and says so (PanelsFollow)
  const panelsFollow = !!focusedTab && treeless(focusedTab);
  if (focusedTab && !panelsFollow) processFocus.current = [focusedTab, ...processFocus.current.filter((id) => id !== focusedTab)];
  processFocus.current = processFocus.current.filter((id) => windowIds.includes(id));
  const panelTab = !panelsFollow ? focusedTab : processFocus.current[0] ?? windowIds.find((id) => !treeless(id)) ?? null;
  const followNote = panelsFollow && html`<${PanelsFollow} title=${panelTab ? titles[panelTab] ?? null : undefined} />`;
  function startRightResize(e) {
    e.preventDefault();
    const start = e.clientX, width = rightShown;
    const move = (ev) => setRightWidth(rightWidthFor(width + start - ev.clientX, leftOpen ? leftShown : 0));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  function startLeftResize(e) {
    e.preventDefault();
    const start = e.clientX, width = leftShown;
    // Not wider than what the right sidebar leaves, at the width it has (dragging one panel does not shrink the other)
    const move = (ev) => setLeftWidth(clampWidth(width + ev.clientX - start, PANEL_MIN.left,
      panelRoom(true, rightVisible) - (rightVisible ? rightShown : 0)));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  // The search of the top bar: the process becomes the process of the tab in focus, or opens in a new tab
  const pickRoot = (r, inTab) => {
    if (inTab || !ROOT_SETTERS[focusedTab] || treeless(focusedTab)) openTab(focus, startFrom(focusedTab, r));
    else ROOT_SETTERS[focusedTab](r);
  };
  // A new tab opened from window ``from`` (a tab: in its pane; a floating window: in the pane in focus)
  const openTabFrom = (from, root, place) => openTab(place?.pane ?? (layout && paneOfTab(layout, from)?.id) ?? focus, startFrom(from, root), place?.zone);
  // One floating window: a window with a state of its own (``TabTree``, ``FlowTab``, ``ModelTab``, floating), or an exchange
  function renderFloating(w) {
    const win = { rect: w.rect, pinned: w.pinned, onPin: () => pinWindow(w.key), onRect: (rect) => moveWindow(w.key, rect),
      onFocus: () => setFloatFocus(w.key), raise: raised.current === w.key, onRaised: () => { raised.current = null; } };
    const float = { key: w.key, win, target: w.at, onClose: () => closeWindow(w.key), onBack: w.back.length ? () => backWindow(w.key) : null,
      onDock: w.id ? (place) => dockWindow(w.key, place) : null, follow: (next) => followWindow(w.key, next),
      openTab: (found) => openTab(focus, startFrom(null, found)),
      // Use in this tab: the process of the tab of the pane in focus
      useInTab: (found) => { const tab = activeTabOf(focus); if (ROOT_SETTERS[tab] && !treeless(tab)) ROOT_SETTERS[tab](found); else openTab(focus, startFrom(tab, found)); } };
    if (!w.id) return html`<${ExchangeWindow} key=${w.key} target=${w.target} info=${info} method=${picks.method} float=${float} />`;
    const id = w.id;
    const props = { key: id, id, info, initial: initialOf(id), visible: true, onSave, onTitle, float, onOpenTab: openTabFrom };
    return flowOf(id) ? h(FlowTab, props) : modelOf(id) ? h(ModelTab, props)
      : h(TabTree, { ...props, onNewTab: () => actions.add(focus), onCloseTab: () => closeWindow(w.key) });
  }
  // A tab dragged over a floating window is undocked there when dropped (see PaneView; not an empty tab)
  const undocking = dragging && titles[dragging];
  const undockOver = {
    onDragOver: (e) => {
      if (!undocking) return;
      e.preventDefault();
      showUndock(e.clientX, e.clientY);
      if (drop?.zone !== "float" || drop.pane !== null) setDrop({ pane: null, zone: "float", before: null });
    },
    onDragLeave: (e) => { if (drop?.pane === null && !e.currentTarget.contains(e.relatedTarget)) setDrop(null); },
    onDrop: (e) => { if (!undocking) return; e.preventDefault(); actions.float(dragging, e.clientX, e.clientY); },
  };
  const renderPane = (pane) => html`
    <${PaneView} key=${pane.id} pane=${pane} focused=${pane.id === focus} multiple=${allTabs.length > 1 && panesOf(layout).length > 1}
      titles=${titles} dragging=${dragging} drop=${drop} setDrop=${setDrop} actions=${actions}>
      ${pane.tabs.map((id) => flowOf(id) ? html`
        <${FlowTab} key=${id} id=${id} info=${info} initial=${initialOf(id)} visible=${id === pane.active} onSave=${onSave} onTitle=${onTitle}
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />` : modelOf(id) ? html`
        <${ModelTab} key=${id} id=${id} info=${info} initial=${initialOf(id)} visible=${id === pane.active} onSave=${onSave} onTitle=${onTitle}
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />` : html`
        <${TabTree} key=${id} id=${id} info=${info} initial=${initialOf(id)} visible=${id === pane.active}
          onSave=${onSave} onTitle=${onTitle}
          onNewTab=${(from) => actions.add(paneOfTab(layout, from).id)} onCloseTab=${(from) => actions.close(from)}
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />`)}
    <//>`;
  return html`
    <${EditorContext.Provider} value=${editor}>
    <${PicksContext.Provider} value=${picksApi}>
    <${WindowsContext.Provider} value=${windowsApi}>
    <div class=${`app ${stale ? "stale" : ""} ${editing ? "editing" : ""} ${comparing ? "comparing" : ""} ${showStaged ? "has-staged" : ""}`}>
      ${topBar(comparing ? null : html`<${ProcessSearch} root=${focusedRoot?.index === undefined ? null : focusedRoot} fields=${info.query_fields} onSelect=${pickRoot} />`)}
      ${showStaged && html`
        <div class="staged-warning" role="status">
          <span>⚠ ${stagedChanges.length} staged change${stagedChanges.length === 1 ? "" : "s"} not applied to the project yet.</span>
          <button onClick=${() => { setMode("edit"); setRightOpen(true); }}>Review and apply in Edit mode</button>
        </div>`}
      <div class="body">
        ${!leftOpen && html`<button class="sidebar-reopen left" onClick=${() => setLeftOpen(true)} title="Show the left sidebar: Tabs, Methods and Rules (Ctrl/⌘ + ←)" aria-label="Show the left sidebar"><${SidebarIcon} left /></button>`}
        <aside class="left-sidebar" style=${{ width: `${leftShown}px`, display: leftOpen ? "" : "none" }}>
          <${LeftSidebar} info=${info} picks=${picksApi} tab=${leftTab} setTab=${setLeftTab} tabs=${allTabs} focusedTab=${panelTab} follow=${followNote} comparing=${comparing}
            view=${TAB_API[focusedTab] || Object.values(TAB_API)[0]} compareTabs=${compareTabs} flowTabs=${flowTabs} compare=${compare} setCompare=${setCompare} onCollapse=${() => setLeftOpen(false)}
            adder=${origin && DATABASE ? { origin, onAdded: () => request("/api/info").then((i) => { clearAnswers(); setInfo(i); }).catch((e) => setError(e.message)) } : null}
            onModel=${(category, x, y) => MODEL_WINDOW_OPENERS[focusedTab]?.(category, x, y)}
            floatApi=${{ windows: floating.map((w) => ({ key: w.key, id: w.id, target: w.target, pinned: w.pinned })), current: floatFocus,
              focus: (key) => setFloatFocus(key), close: closeWindow, pin: pinWindow }}
            paneApi=${{ panes: panesOf(layout), current: floatFocus ? null : focus, select: actions.select, focus: actions.focus, close: actions.close, drag: actions.drag, move: actions.move,
              closePane: actions.closePane, openProcess: actions.openProcess, reopen: actions.reopen, dragging,
              history: closedStack.current.map((list, at) => {
                const roots = list.map((snap) => snap.state?.root || (snap.state?.flow && { name: snap.state.flow.name, location: snap.state.flow.place })
                  || (snap.state?.model && { name: modelTitle(info, snap.state.model.method).name, location: "model" })).filter(Boolean);
                return { at, label: list.length > 1 ? `${list.length} tabs: ${roots.map((r) => r.name).join(", ")}` : roots[0] ? `${roots[0].name} (${roots[0].location})` : "An empty tab" };
              }).reverse() }} />
        </aside>
        ${leftOpen && html`<div class="sidebar-resizer" onPointerDown=${startLeftResize} title="Drag to resize"></div>`}
        <div class="workspace" style=${{ display: comparing ? "none" : "" }}><${LayoutView} node=${layout} renderPane=${renderPane}
          onResize=${(id, sizes) => setLayout((l) => resizeSplit(l, id, sizes))} /></div>
        <div class="floating-layer" style=${{ display: comparing ? "none" : "" }} ...${undockOver}>${floating.map(renderFloating)}</div>
        ${dragging && drop?.zone === "float" && html`<div class="window-dock window-undock" style=${undockStyle(undockedRect(undockPoint.x, undockPoint.y))}><span>Float here</span></div>`}
        ${comparing && html`<${ComparisonView} info=${info} compare=${compare} setCompare=${setCompare}
          tabs=${compareTabs} />`}
        ${editing && (rightOpen
          ? html`<div class="sidebar-resizer" onPointerDown=${startRightResize} title="Drag to resize"></div>`
          : html`<button class="sidebar-reopen" onClick=${() => setRightOpen(true)} title="Show the right sidebar (Ctrl/⌘ + →)" aria-label="Show the right sidebar"><${SidebarIcon} /></button>`)}
        ${editing && html`<aside class="right-sidebar" style=${{ width: `${rightShown}px`, display: rightOpen ? "" : "none" }}>
          <${EditSidebar} origin=${origin} dataset=${dataset} stagedChanges=${stagedChanges} affected=${stagedView.affected}
            locked=${stagedView.locked} outdated=${outdated} onForm=${setDatasetOpen} stage=${stage} unstage=${unstage} unstageAll=${unstageAll}
            onApplied=${() => { refreshEditor(); refreshDatabases(); }} onRebuild=${rebuild} onCollapse=${() => setRightOpen(false)} />
        </aside>`}
      </div>
      <div class="bottom">
      ${notice && html`<${Notice} place="page" message=${notice.message} action="Undo" onAction=${() => reopenClosed()} onDismiss=${() => setNotice(null)} />`}
      <footer class="status-bar">
        <${FocusField} info=${info} title=${titles[focusedTab]} />
        <button class="status-field" onClick=${() => picksApi.show("methods")} title=${methodLabel(info.methods[picks.method])}>
          <span class="status-label">Model</span><span class="status-text">${methodSummary(info, picks.method, picks.chartMethods)}</span></button>
        <button class="status-field" onClick=${() => picksApi.show("groups")} title="The rule set shared by all tabs">
          <span class="status-label">Rules</span><span class="status-text">${picks.set} · ${picksApi.rules.filter((r) => !r.disabled).length}</span></button>
        <span class="spacer"></span>
        <button class="status-button" onClick=${() => setSettingsOpen(true)} aria-label="Settings" title="Settings: the colours (rules, types, locations…)"><${PaletteIcon} /></button>
        <button class="status-button" onClick=${() => setShortcutsOpen(true)} aria-label="Shortcuts" title="Keyboard shortcuts"><${KeyboardIcon} /></button>
        <a class="status-button" href=${SOURCE_URL} target="_blank" rel="noopener noreferrer" aria-label="Source code"
          title="Source code of LCA Explorer, free software under the GNU AGPL 3.0 or later"><${SourceIcon} /></a>
      </footer>
      </div>
    </div>
    <//>
    <//>
    <//>`;
}

render(html`<${App} />`, document.getElementById("app"));
