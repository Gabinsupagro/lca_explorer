// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The page: `App` (the top bar, the sidebars, the workspace, the status bar, the dialogs) and its render.
// The modules of the page are in js/; which module holds what: CLAUDE.md, next to this file.
import { h, render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { html } from "./js/html.js";
import {
  bumpExchangesStamp, clearAnswers, openProject, PROJECT, request, serverRequest
} from "./js/api.js";
import { loadPreference, loadSaved, savePreference } from "./js/prefs.js";
import {
  EditorContext, MODEL_WINDOW_OPENERS, PicksContext, ROOT_SETTERS, SETTINGS, WindowsContext
} from "./js/state.js";
import { applyNaming, methodLabel, nameFormat } from "./js/names.js";
import { applyPalette, RULE_PALETTES } from "./js/colors.js";
import { EmptyState, Notice, Status } from "./js/overlays.js";
import { FocusField, showUndock, undockedRect, undockPoint, undockStyle } from "./js/windows.js";
import { ProcessSearch } from "./js/search.js";
import { defaultPicks, initPicks, methodNamed, methodSummary, savePicks } from "./js/picks.js";
import { ProjectsDialog, takeModelToOpen } from "./js/projects.js";
import { bwQuery, NewProcessDialog } from "./js/edit.js";
import { ExchangeWindow } from "./js/exchanges.js";
import { FlowTab } from "./js/flow-window.js";
import { ModelTab, modelTitle } from "./js/model-window.js";
import { TabTree } from "./js/process-tab.js";
import { DatasetWindow } from "./js/process-window.js";
import { CompareTab } from "./js/compare.js";
import { LeftSidebar, PanelsFollow } from "./js/sidebar.js";
import {
  compareTitle, insertTab, LayoutView, loadWorkspace, mapPanes, newId, paneOfTab, panesOf, PaneView, processTitleOf,
  removeFromPane, resizeSplit, saveWorkspace
} from "./js/workspace.js";
import { SettingsDialog } from "./js/dialogs.js";

// The panels at a first start (see DEFAULT_VIEW_COLUMNS): the tabs alone. The left sidebar's panel (tabs, methods,
// rules, changes) is hidden, its column of icons shown: the panel opens with an icon, the method or rule set of the status
// bar, or Ctrl/⌘ + ←. Until the sidebar is resized by hand it has its first width; a width dragged is kept, and fitted
// to a smaller window.
const FIRST_PANELS = { leftOpen: false, leftWidth: 380 };  // the left sidebar's width: its column and its panel
const PANEL_MIN = 300;
// The sidebar never pushes the page wider than the window: the workspace keeps WORKSPACE_MIN, the rest (less the resizer)
// is what the sidebar can take; a window too small for both squeezes the workspace, and below that ``.body`` clips rather
// than scrolls.
const WORKSPACE_MIN = 360;
const RESIZER = 4;
const viewportWidth = () => document.documentElement.clientWidth || window.innerWidth;
const clampWidth = (width, min, max) => Math.max(min, Math.min(width, max));
// The left sidebar's width shown (``width``: as dragged, or null)
const leftWidthFor = (width) => clampWidth(width ?? FIRST_PANELS.leftWidth, PANEL_MIN, viewportWidth() - WORKSPACE_MIN - RESIZER);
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
  // What the project open does not have yet (``info.pending``: its exchanges, read by its build), or why it will not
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
  // What the server has open (projects, models made from files); null: a server without the Projects dialog (one
  // model, plain URLs)
  const [loaded, setLoaded] = useState(undefined);
  // The Projects dialog: false, true, or { use: { folder, project } } to open that project in it
  const [projectsOpen, setProjectsOpen] = useState(false);
  // The Settings dialog: false, true (its first section) or the key of the section it opens at
  const [settingsOpen, setSettingsOpen] = useState(false);
  SETTINGS.open = (section) => setSettingsOpen(section || true);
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
  const watchStates = useRef(false);  // the page shows what the tabs save: it is drawn again at each save
  const [, setTick] = useState(0);
  const [layout, setLayout] = useState(null);
  const [focus, setFocus] = useState(null);
  const [titles, setTitles] = useState({});
  const [dragging, setDragging] = useState(null);
  const [drop, setDrop] = useState(null);
  // The left sidebar: the impact methods and the group rules (the picks of the workspace). ``leftOpen``: its panel shown
  // (hidden, the sidebar is its column of icons), ``leftTab``: the panel shown
  const [leftOpen, setLeftOpen] = useState(() => loadPreference("leftOpen", FIRST_PANELS.leftOpen ? "1" : "0") === "1");
  const [leftWidth, setLeftWidth] = useState(() => keptWidth("leftWidth"));
  const [leftTab, setLeftTab] = useState(() => { const t = loadPreference("leftTab", "processes"); return t === "compare" || t === "view" ? "processes" : t === "edit" ? "changes" : t; });
  useChangeSaved("leftOpen", leftOpen ? "1" : "0");
  useChangeSaved("leftWidth", leftWidth ? String(leftWidth) : "");
  useEffect(() => savePreference("leftTab", leftTab), [leftTab]);
  // The panels' widths follow the window until dragged
  useEffect(() => {
    const onResize = () => setTick((t) => t + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  // A sidebar panel that is opened takes the focus (its icon: up and down switch panel)
  const opened = useRef({ left: leftOpen, mounted: false });
  useEffect(() => {
    const was = opened.current;
    opened.current = { left: leftOpen, mounted: true };
    if (was.mounted && leftOpen && !was.left) setTimeout(() => document.querySelector(".left-sidebar .panel-bar-list button.active")?.focus({ preventScroll: true }), 40);
  }, [leftOpen]);
  const processFocus = useRef([]);  // the process tabs, last in focus first (what the side and Rules panels show for a flow or model tab)
  const states = useRef({});  // tab id → its saved view (what a remounted tab starts from)
  const starts = useRef({});  // tab id → how a tab without a saved view starts
  const current = useRef({});
  // The floating windows, above the workspace (docs/ui.md, *Floating windows*): { key, id } a window with a state of its
  // own, as a tab's (a process, a flow, an impact model: ``states`` / ``starts``), or { key, target } an exchange (what
  // its tree gave it, ``target.context``); ``back``: what it showed before (←), ``rect``, ``at``: where it opened,
  // ``restored``: kept with the workspace. Each stays open until it is closed (×, Esc).
  const [floating, setFloating] = useState([]);
  const [floatFocus, setFloatFocus] = useState(null);  // the key of the floating window in focus, else null (a pane's tab)
  current.current = { layout, focus, floating, floatFocus };
  // Where the project open was built from (Brightway): the project that is edited
  const origin = loaded?.find((d) => d.key === PROJECT)?.brightway || null;
  // Edit mode, window by window (their pencil): the keys of the windows being edited, a docked one its tab's id, a
  // floating one its own key
  const [editingWindows, setEditingWindows] = useState(() => new Set());
  const editingRef = useRef(editingWindows);
  editingRef.current = editingWindows;
  const setEditing = (key, on) => setEditingWindows((set) => {
    if (set.has(key) === on) return set;
    const next = new Set(set);
    if (on) next.add(key); else next.delete(key);
    return next;
  });
  // The left sidebar's panel that tracks the changes
  const showChanges = () => { setLeftTab("changes"); setLeftOpen(true); };
  // v: the view options of the tab in focus (its view options strip); e: Edit mode of the process tab in focus, on or
  // off (unless its tree takes the key: on another process's row, it opens that one to edit); c: the compare window of
  // the process window in focus (also from a floating window); s: the search of the top bar. Not while typing, in a
  // dialog or (c aside) in a floating window.
  const compareKey = useRef(null);  // set at each render: ``openCompare`` reads the windows of now
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]") || document.querySelector(".modal-backdrop")) return;
      if (e.key !== "c" && e.target.closest?.(".floating-window")) return;
      if (e.key === "v") {
        const { layout: shown, focus: pane } = current.current;
        const id = shown ? panesOf(shown).find((p) => p.id === pane)?.active : null;
        document.dispatchEvent(new CustomEvent("lca:custom-view", { detail: { id } }));
      } else if (e.key === "e") {
        // after the tree's own keys, whichever listens first
        setTimeout(() => {
          const { layout: shown, focus: pane } = current.current;
          const id = shown ? panesOf(shown).find((p) => p.id === pane)?.active : null;
          if (e.defaultPrevented || !origin || !id || !states.current[id]?.root) return;
          setEditing(id, !editingRef.current.has(id));
        });
        return;
      } else if (e.key === "c") {
        if (!compareKey.current?.()) return;  // no process in focus
      } else if (e.key === "s") {
        const input = document.querySelector(".top-bar .fu-input input");
        if (!input) return;
        input.focus();
        input.select();
      } else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [!!origin]);
  // Ctrl/⌘ + ←: hide or show the left sidebar's panel (not while typing: there it moves by word)
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.defaultPrevented || e.key !== "ArrowLeft") return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]") || document.querySelector(".modal-backdrop")) return;
      e.preventDefault();
      setLeftOpen((open) => !open);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // The changes staged for the project (kept by the server) with the databases they affect and the locked ones
  const [stagedView, setStagedView] = useState({ changes: [], affected: [], locked: [] });
  const stagedChanges = stagedView.changes;
  const stagedRef = useRef(stagedChanges);  // the latest staged, ahead of the next render (edits are staged in turn)
  stagedRef.current = stagedChanges;
  const showStagedView = (view) => { stagedRef.current = view.changes; setStagedView(view); };
  const [applied, setApplied] = useState(0);  // counts the changes written: the datasets are read again
  const [newProcess, setNewProcess] = useState(null);  // the New process dialog: { from?, pickTemplate? } (its template)
  const refreshEditor = () => origin && serverRequest(`/api/brightway/staged?${bwQuery(origin)}`).then(showStagedView).catch(() => { /* none */ });
  const refreshLoaded = () => serverRequest("/api/loaded").then(setLoaded).catch(() => { /* kept as it was */ });
  useEffect(() => {
    showStagedView({ changes: [], affected: [], locked: [] });
    setNewProcess(null);
    refreshEditor();
  }, [origin?.folder, origin?.project]);
  const stage = (change) => serverRequest("/api/brightway/staged", { folder: origin.folder, project: origin.project, change }).then(showStagedView);
  const unstage = (id) => serverRequest("/api/brightway/staged/remove", { folder: origin.folder, project: origin.project, id }).then(showStagedView);
  const unstageAll = () => serverRequest("/api/brightway/staged/remove", { folder: origin.folder, project: origin.project }).then(showStagedView);
  // What the open model shows may be wrong: the project changed since it was built (a rebuild is required). Its
  // impacts are greyed out.
  const outdated = loaded?.find((d) => d.key === PROJECT)?.outdated || null;
  const stale = !!outdated;  // a window being edited greys its own impacts once staged changes affect them
  const [rebuilding, setRebuilding] = useState(null);
  const rebuild = () => serverRequest("/api/load", { brightway: origin.folder, project: origin.project, rebuild: true, reopen: true })
    .then(setRebuilding).catch((e) => setRebuilding({ status: "failed", error: e.message }));
  useEffect(() => {
    if (rebuilding?.status !== "running") return;
    const timer = setTimeout(() => serverRequest(`/api/jobs/${rebuilding.id}`).then((j) => {
      setRebuilding(j);
      if ((j.status === "done" || j.ready) && j.key) openProject(j.key);
    }).catch((e) => setRebuilding({ status: "failed", error: e.message })), 700);
    return () => clearTimeout(timer);
  }, [rebuilding]);
  // The window in focus: a floating one, else the active tab of the pane in focus
  const focusedId = floating.find((w) => w.key === floatFocus)?.id ?? (floatFocus || !layout || !focus ? null : panesOf(layout).find((p) => p.id === focus)?.active);
  const focusedRoot = focusedId ? titles[focusedId] : null;
  const sidebarEdge = () => document.querySelector(".left-sidebar")?.getBoundingClientRect().right ?? 0;
  // The window of a dataset that has no tree (a new process, a change of the Changes panel), at the click ``e``
  function openDataset(dataset, e) {
    const same = current.current.floating.find((w) => JSON.stringify(w.target?.dataset) === JSON.stringify(dataset));
    if (same) { setEditing(same.key, true); setFloatFocus(same.key); return; }
    const key = newId("w");
    setEditing(key, true);
    const at = { x: sidebarEdge() + 16, y: e?.clientY ? Math.max(60, e.clientY - 80) : 90 };
    setFloating((list) => [...list, { key, target: { dataset }, back: [], rect: null, at }]);
    setFloatFocus(key);
  }
  const editor = { origin, staged: stagedChanges, locked: stagedView.locked, affected: stagedView.affected, outdated, rebuild,
    stage, unstage, unstageAll, findStaged: (test) => stagedRef.current.find(test), applied,
    onApplied: () => { setApplied((n) => n + 1); refreshEditor(); refreshLoaded(); },
    isEditing: (key) => editingWindows.has(key), setEditing, showChanges, openDataset,
    newProcess: (from, pickTemplate) => setNewProcess({ from, pickTemplate }) };
  // The floating windows with a state of their own are kept with the workspace, as the tabs
  const persist = () => current.current.layout && saveWorkspace({ layout: current.current.layout, focus: current.current.focus, tabs: states.current,
    floating: (current.current.floating || []).filter((w) => w.id).map((w) => ({ id: w.id, rect: w.rect, at: w.at })) });
  useEffect(persist, [layout, focus, floating]);

  useEffect(() => {
    serverRequest("/api/loaded").catch(() => null).then((list) => {
      if (list?.length && !PROJECT) { openProject(list[0].key); return; }  // "/" opens the first one open
      setLoaded(list);
      if (!list || list.some((d) => d.key === PROJECT)) showProject();
    });
  }, []);
  const showProject = () => {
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
          : s?.model ? modelTitle(i, s.model.method)
          : s?.compare ? compareTitle(saved.tabs[s.compare.from]?.root) : null])));
        setLayout(saved.layout);
        setFocus(panesOf(saved.layout).some((p) => p.id === saved.focus) ? saved.focus : panesOf(saved.layout)[0].id);
        setFloating((saved.floating || []).filter((w) => states.current[w.id])
          .map((w) => ({ key: newId("w"), id: w.id, back: [], restored: true, rect: w.rect || null, at: w.at || { x: 200, y: 120 } })));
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
  // The compare windows, and the list of tabs of the left sidebar, read the states of the tabs: they are drawn again when
  // one changes
  const onSave = (id, state) => { states.current[id] = state; persist(); if (watchStates.current) setTick((t) => t + 1); };
  const onTitle = (id, root) => setTitles((t) => ({ ...t, [id]: root ? (root.flow !== undefined ? { name: root.name, location: root.location, flow: root.flow, resource: root.resource }
    : root.model !== undefined ? { name: root.name, model: root.model }
    : root.compare ? root
    : processTitleOf(root)) : null }));
  // A flow tab (its panels, no tree): its state, or how it starts, has ``flow``
  const flowOf = (id) => states.current[id]?.flow || starts.current[id]?.state?.flow || starts.current[id]?.flow || null;
  // A model tab (the impact model window): its state, or how it starts, has ``model`` ({ method, compare, organize })
  const modelOf = (id) => states.current[id]?.model || starts.current[id]?.state?.model || starts.current[id]?.model || null;
  // A compare tab (the compare window): its state, or how it starts, has ``compare`` ({ from, entries, chosen, … })
  const compareOf = (id) => states.current[id]?.compare || starts.current[id]?.state?.compare || starts.current[id]?.compare || null;
  // Tabs with no tree, whose settings a new process tab does not take
  const treeless = (id) => !!(flowOf(id) || modelOf(id) || compareOf(id));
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
  // The compare window of process window ``from`` (its tab id): the one opened from it, shown and brought to the front,
  // else a new floating one, whose comparison list starts with the open process windows, ``from`` the baseline. False
  // when ``from`` is no process window
  function openCompare(from) {
    if (!states.current[from]?.root) return false;
    const { layout: shown, floating: windows } = current.current;
    const same = (id) => compareOf(id)?.from === from;
    const open = windows.find((w) => w.id && same(w.id));
    if (open) {
      setFloating((list) => list.map((x) => (x.key === open.key ? { ...x, raised: (x.raised || 0) + 1 } : x)));
      setFloatFocus(open.key);
      return true;
    }
    const pane = panesOf(shown).find((p) => p.tabs.some(same));
    if (pane) {
      actions.select(pane.id, pane.tabs.find(same));
      setFocus(pane.id);
      setFloatFocus(null);
      return true;
    }
    floatCompare({ from, baseline: from });
    return true;
  }
  // A new floating compare window with the state ``compare`` ({ entries: [] }: an empty comparison list), each a little
  // off the floating compare windows already open
  function floatCompare(compare) {
    const id = newId("t"), key = newId("w");
    const off = 24 * current.current.floating.filter((w) => w.id && compareOf(w.id)).length;
    starts.current[id] = { compare };
    setFloating((list) => [...list, { key, id, back: [], rect: null, at: { x: Math.max(240, sidebarEdge() + 40) + off, y: 110 + off } }]);
    setFloatFocus(key);
  }
  // The process window in focus (a floating one, else the active tab of the pane in focus): its id
  function focusedWindow() {
    const { layout: shown, focus: pane, floating: windows, floatFocus: float } = current.current;
    if (float) return windows.find((w) => w.key === float)?.id ?? null;
    return shown ? panesOf(shown).find((p) => p.id === pane)?.active ?? null : null;
  }
  compareKey.current = () => openCompare(focusedWindow());
  const windowsApi = {
    // The compare icon of a process window (``windowKey``: its tab's id, or a floating window's key)
    compare: (windowKey) => openCompare(current.current.floating.find((w) => w.key === windowKey)?.id ?? windowKey),
    open: async (target, from) => {
      let content;
      try { content = await windowContent(target, from); } catch { return; }
      const key = newId("w");
      if (target.edit) setEditing(key, true);
      setFloating((list) => [...list, { key, ...content, back: [], rect: null,
        // (opened by a key: right of the left sidebar, which Edit mode keeps in use)
        at: { x: target.x ?? Math.max(240, sidebarEdge() + 40), y: target.y ?? 140, panel: target.panel } }]);
      setFloatFocus(key);
    },
  };
  // An impact model chosen in the Projects dialog (*Impact methods…*) of the project shown: its window, the dialog
  // closed (false: the model is not in this build)
  const openModelByName = (name) => {
    const category = info ? methodNamed(info, name) : -1;
    if (category < 0) return false;
    setProjectsOpen(false);
    windowsApi.open({ category });
    return true;
  };
  // …or chosen before the page went to this project
  useEffect(() => {
    const name = info && layout && picks && takeModelToOpen();
    if (name) openModelByName(name);
  }, [!!(info && layout && picks)]);
  // A link followed inside floating window ``key``: it shows ``target`` in place, ← comes back
  async function followWindow(key, target) {
    const w = current.current.floating.find((x) => x.key === key);
    if (!w) return;
    let content;
    try { content = await windowContent(target, w.id); } catch { return; }
    if (target.edit) setEditing(key, true);  // else the window stays as it was, being edited or not
    setFloating((list) => list.map((x) => (x.key === key
      ? { key, ...content, back: [...x.back, x.id ? { id: x.id } : { target: x.target }], rect: x.rect,
        at: { ...x.at, panel: target.panel } } : x)));
  }
  const backWindow = (key) => setFloating((list) => list.map((x) => {
    if (x.key !== key || !x.back.length) return x;
    forget(x);
    const previous = x.back[x.back.length - 1];
    return { key, ...previous, back: x.back.slice(0, -1), rect: x.rect, at: x.at };
  }));
  function closeWindow(key) {
    setFloating((list) => { const w = list.find((x) => x.key === key); if (w) forgetWindow(w); return list.filter((x) => x.key !== key); });
    setFloatFocus((f) => (f === key ? null : f));
  }
  const moveWindow = (key, rect) => setFloating((list) => list.map((x) => (x.key === key ? { ...x, rect } : x)));
  // Docked: the same window, with its state, becomes a tab of a pane (``place``: { pane, zone }, else the pane in focus)
  function dockWindow(key, place) {
    const w = current.current.floating.find((x) => x.key === key);
    if (!w?.id) return;
    w.back.forEach(forget);
    if (!treeless(w.id)) setEditing(w.id, editingRef.current.has(key));  // docked or floating, it is edited or not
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
    // window with its state (the reverse of ``dockWindow``), in focus.
    float: (id, x, y) => {
      setDragging(null);
      setDrop(null);
      if (!titles[id] || !paneOfTab(current.current.layout, id)) return;
      const key = newId("w");
      setEditing(key, editingRef.current.has(id));
      setFloating((list) => [...list, { key, id, back: [], rect: undockedRect(x, y), at: { x, y } }]);
      setFloatFocus(key);
      setLayout((l) => layoutAfter(removeFromPane(l, paneOfTab(l, id).id, id)));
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
    // The settings of a first start (the defaults of Settings): the method, the models shown together, the rules and the palette, and the panels
    // (the names are the app's settings: Settings › Names)
    resetDefaults: () => {
      setPicks((l) => { const d = defaultPicks(info); return { ...l, method: d.method, chartMethods: d.chartMethods,
        sets: { ...l.sets, [d.set]: d.rules }, set: d.set, palette: "auto", ruleColors: {}, attribution: "first_match" }; });
      setLeftOpen(FIRST_PANELS.leftOpen); setLeftWidth(null);
    },
    addSet: (name, copy) => setPicks((l) => { const n = freshName(name, l.sets); return { ...l, set: n, sets: { ...l.sets, [n]: copy ? l.sets[l.set] : [] } }; }),
    renameSet: (name) => setPicks((l) => {
      const n = freshName(name, l.sets);
      return { ...l, set: n, sets: Object.fromEntries(Object.entries(l.sets).map(([k, v]) => [k === l.set ? n : k, v])) };
    }),
    deleteSet: () => setPicks((l) => { const { [l.set]: gone, ...sets } = l.sets; return { ...l, sets, set: Object.keys(sets)[0] }; }),
    // Show the Methods or Rules panel
    show: (what) => { setLeftTab(what); setLeftOpen(true); },
    // The colours (Settings › Colours)
    showColours: () => setSettingsOpen("colours"),
  };
  // ``centre``: the search of a process (a model is open), in the middle of the bar
  const topBar = (centre) => html`
    <header class="top-bar">
      <div class="top-left">
      <h1>LCA Explorer</h1>
      ${loaded && !loaded.some((d) => d.key === PROJECT) && html`<button onClick=${() => setSettingsOpen(true)}
        title="Settings: the app's settings, the methods library">Settings</button>`}

      ${outdated && html`<button class="primary" disabled=${rebuilding?.status === "running"} onClick=${rebuild}
        title=${`${outdated}: the project has to be built again, and its impacts are greyed out until then`}>
        ${rebuilding?.status === "running" ? "Rebuilding…" : "Rebuild required"}</button>`}
      ${rebuilding?.status === "failed" && html`<${Status} kind="failed" title=${rebuilding.error}>Rebuild failed<//>`}
      ${!!origin && stagedChanges.length > 0 && !(leftOpen && leftTab === "changes") && html`<button class="staged-notice" onClick=${showChanges}
        title="Not applied to the project yet: review and apply them in the Changes panel">⚠ ${stagedChanges.length} staged change${stagedChanges.length === 1 ? "" : "s"}</button>`}
      ${arriving.parts.length ? html`<${Status} kind="busy"
        title="The tree and the impacts are ready. The build is still reading the exchanges of the processes (their comments, uncertainty and pedigree): they show in the tree and the windows once read.">Reading exchanges…<//>`
        : arriving.error && html`<${Status} kind="failed" title=${arriving.error}>Exchanges not read<//>`}
      </div>
      <div class="top-centre">${centre}</div>
      <div class="top-right"></div>
    </header>
    ${projectsOpen && html`<${ProjectsDialog} use=${projectsOpen.use} onClose=${() => setProjectsOpen(false)} onLoaded=${setLoaded}
      onChanged=${refreshLoaded} onLocks=${refreshEditor} onModel=${openModelByName} />`}
    ${newProcess && origin && html`<${NewProcessDialog} from=${newProcess.from} pickTemplate=${newProcess.pickTemplate} onClose=${() => setNewProcess(null)} />`}`;
  // Settings, drawn after the page and its dialogs (over Projects when opened from there)
  const settingsDialog = settingsOpen && html`<${SettingsDialog} info=${info} picks=${picksApi} section=${settingsOpen}
    onClose=${() => { setSettingsOpen(false); window.dispatchEvent(new CustomEvent("library-changed")); }} />`;
  if (loaded && !loaded.some((d) => d.key === PROJECT)) {
    // Nothing open yet, or the project of this address is not open any more
    return html`
      <div class="app">
        ${topBar(null)}
        <div class="welcome"><${ProjectsDialog} missing=${PROJECT && decodeURIComponent(PROJECT)} /></div>
        ${settingsDialog}
      </div>`;
  }
  if (!info || !layout || !picks) return error ? html`<${EmptyState}>${error}<//>` : html`<${EmptyState} busy>Opening the project…<//>`;
  const allTabs = panesOf(layout).flatMap((p) => p.tabs);
  const focusedFloat = floating.find((w) => w.key === floatFocus) || null;
  const focusedTab = focusedFloat?.id ?? (focusedFloat ? null : activeTabOf(focus));
  // The floating windows with a state of their own are windows as the tabs are: in the Rules panel, in focus
  const floatIds = floating.filter((w) => w.id).map((w) => w.id);
  const windowIds = [...allTabs, ...floatIds];
  // The process windows: what the compare windows compare, and the process rows of the Tabs panel
  const processTabs = windowIds.filter((id) => states.current[id]?.root)
    .map((id) => ({ id, state: states.current[id], title: titles[id], floating: floatIds.includes(id) }));
  const leftShown = leftWidthFor(leftWidth);
  // The Tabs panel lists the flow, model and compare tabs too (with their icon; they are not compared)
  const flowTabs = windowIds.filter(treeless).map((id) => ({ id, flow: flowOf(id), model: modelOf(id), compare: compareOf(id), title: titles[id] }));
  watchStates.current = (leftOpen && leftTab === "processes") || windowIds.some(compareOf);
  // The Rules panel is filled by process tabs (their slots groups-<id>): with a flow, model or compare window in focus it
  // shows the process tab last in focus (else the first open one), and says so (PanelsFollow)
  const panelsFollow = !!focusedTab && treeless(focusedTab);
  if (focusedTab && !panelsFollow) processFocus.current = [focusedTab, ...processFocus.current.filter((id) => id !== focusedTab)];
  processFocus.current = processFocus.current.filter((id) => windowIds.includes(id));
  const panelTab = !panelsFollow ? focusedTab : processFocus.current[0] ?? windowIds.find((id) => !treeless(id)) ?? null;
  const followNote = panelsFollow && html`<${PanelsFollow} title=${panelTab ? titles[panelTab] ?? null : undefined} />`;
  function startLeftResize(e) {
    e.preventDefault();
    const start = e.clientX, width = leftShown;
    const move = (ev) => setLeftWidth(leftWidthFor(width + ev.clientX - start));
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
  // One floating window: a window with a state of its own (``TabTree``, ``FlowTab``, ``ModelTab``, ``CompareTab``,
  // floating), or an exchange
  function renderFloating(w) {
    const win = { rect: w.rect, restored: w.restored, raised: w.raised, onRect: (rect) => moveWindow(w.key, rect), onFocus: () => setFloatFocus(w.key) };
    const float = { key: w.key, win, target: w.at, onClose: () => closeWindow(w.key), onBack: w.back.length ? () => backWindow(w.key) : null,
      onDock: w.id ? (place) => dockWindow(w.key, place) : null, follow: (next) => followWindow(w.key, next),
      openTab: (found) => openTab(focus, startFrom(null, found)),
      // Use in this tab: the process of the tab of the pane in focus
      useInTab: (found) => { const tab = activeTabOf(focus); if (ROOT_SETTERS[tab] && !treeless(tab)) ROOT_SETTERS[tab](found); else openTab(focus, startFrom(tab, found)); } };
    if (w.target?.dataset) {
      return html`<${DatasetWindow} key=${w.key} windowKey=${w.key} target=${{ ...w.at, ...w.target }} win=${win} onClose=${float.onClose} onBack=${float.onBack} />`;
    }
    if (!w.id) return html`<${ExchangeWindow} key=${w.key} target=${w.target} info=${info} method=${picks.method} float=${float} />`;
    const id = w.id;
    const props = { key: id, id, info, initial: initialOf(id), visible: true, onSave, onTitle, float, onOpenTab: openTabFrom };
    return flowOf(id) ? h(FlowTab, props) : modelOf(id) ? h(ModelTab, props) : compareOf(id) ? h(CompareTab, { ...props, tabs: processTabs })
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
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />` : compareOf(id) ? html`
        <${CompareTab} key=${id} id=${id} info=${info} initial=${initialOf(id)} visible=${id === pane.active} onSave=${onSave} onTitle=${onTitle}
          tabs=${processTabs} />` : html`
        <${TabTree} key=${id} id=${id} info=${info} initial=${initialOf(id)} visible=${id === pane.active}
          onSave=${onSave} onTitle=${onTitle}
          onNewTab=${(from) => actions.add(paneOfTab(layout, from).id)} onCloseTab=${(from) => actions.close(from)}
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />`)}
    <//>`;
  return html`
    <${EditorContext.Provider} value=${editor}>
    <${PicksContext.Provider} value=${picksApi}>
    <${WindowsContext.Provider} value=${windowsApi}>
    <div class=${`app ${stale ? "stale" : ""}`}>
      ${topBar(html`<${ProcessSearch} root=${focusedRoot?.index === undefined ? null : focusedRoot} fields=${info.query_fields} onSelect=${pickRoot} />`)}
      ${settingsDialog}
      <div class="body">
        <aside class=${`left-sidebar ${leftOpen ? "" : "hidden"}`} style=${{ width: leftOpen ? `${leftShown}px` : "" }}>
          <${LeftSidebar} info=${info} picks=${picksApi} tab=${leftTab} setTab=${setLeftTab} open=${leftOpen} setOpen=${setLeftOpen} tabs=${allTabs} focusedTab=${panelTab} follow=${followNote}
            loaded=${loaded} onSettings=${() => setSettingsOpen(true)} onProjects=${(use) => setProjectsOpen(use ? { use } : true)}
            onCompare=${() => floatCompare({ entries: [] })}
            processTabs=${processTabs} flowTabs=${flowTabs}
            adder=${origin && PROJECT ? { origin, onAdded: () => request("/api/info").then((i) => { clearAnswers(); setInfo(i); }).catch((e) => setError(e.message)) } : null}
            onModel=${(category, x, y) => MODEL_WINDOW_OPENERS[focusedTab]?.(category, x, y)}
            floatApi=${{ windows: floating.map((w) => ({ key: w.key, id: w.id, target: w.target })), current: floatFocus,
              focus: (key) => setFloatFocus(key), close: closeWindow }}
            paneApi=${{ panes: panesOf(layout), current: floatFocus ? null : focus, select: actions.select, focus: actions.focus, close: actions.close, drag: actions.drag, move: actions.move,
              closePane: actions.closePane, openProcess: actions.openProcess, reopen: actions.reopen, dragging,
              history: closedStack.current.map((list, at) => {
                const roots = list.map((snap) => snap.state?.root || (snap.state?.flow && { name: snap.state.flow.name, location: snap.state.flow.place })
                  || (snap.state?.model && { name: modelTitle(info, snap.state.model.method).name, location: "model" })
                || (snap.state?.compare && { name: "Compare", location: "window" })).filter(Boolean);
                return { at, label: list.length > 1 ? `${list.length} tabs: ${roots.map((r) => r.name).join(", ")}` : roots[0] ? `${roots[0].name} (${roots[0].location})` : "An empty tab" };
              }).reverse() }} />
        </aside>
        ${leftOpen && html`<div class="sidebar-resizer" onPointerDown=${startLeftResize} title="Drag to resize"></div>`}
        <div class="workspace"><${LayoutView} node=${layout} renderPane=${renderPane}
          onResize=${(id, sizes) => setLayout((l) => resizeSplit(l, id, sizes))} /></div>
        <div class="floating-layer" ...${undockOver}>${floating.map(renderFloating)}</div>
        ${dragging && drop?.zone === "float" && html`<div class="window-dock window-undock" style=${undockStyle(undockedRect(undockPoint.x, undockPoint.y))}><span>Float here</span></div>`}
      </div>
      <div class="bottom">
      ${notice && html`<${Notice} place="page" message=${notice.message} action="Undo" onAction=${() => reopenClosed()} onDismiss=${() => setNotice(null)} />`}
      <footer class="status-bar">
        <${FocusField} info=${info} title=${titles[focusedTab]} />
        <button class="status-field" onClick=${() => picksApi.show("methods")} title=${methodLabel(info.methods[picks.method])}>
          <span class="status-label">Model</span><span class="status-text">${methodSummary(info, picks.method, picks.chartMethods)}</span></button>
        <button class="status-field" onClick=${() => picksApi.show("groups")} title="The rule set shared by all tabs">
          <span class="status-label">Rules</span><span class="status-text">${picks.set} · ${picksApi.rules.filter((r) => !r.disabled).length}</span></button>
      </footer>
      </div>
    </div>
    <//>
    <//>
    <//>`;
}

render(html`<${App} />`, document.getElementById("app"));
