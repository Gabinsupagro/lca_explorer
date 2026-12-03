// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The page: `App` (the title bar, the left sidebar, the workspace, the status bar, the search, the dialogs) and its render.
// The modules of the page are in js/; which module holds what: CLAUDE.md, next to this file.
import { h, render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { html } from "./js/html.js";
import {
  bumpExchangesStamp, clearAnswers, openProject, PROJECT, request, serverRequest
} from "./js/api.js";
import { loadPreference, loadSaved, savePreference } from "./js/prefs.js";
import {
  EditorContext, PicksContext, ROOT_SETTERS, SETTINGS, WindowsContext
} from "./js/state.js";
import { applyNaming, methodLabel, nameFormat } from "./js/names.js";
import { applyPalette, RULE_PALETTES } from "./js/colors.js";
import { truncate } from "./js/format.js";
import { SettingsIcon } from "./js/icons.js";
import { EmptyState, Notice, Status } from "./js/overlays.js";
import { FocusField, showUndock, undockedRect, undockPoint, undockStyle } from "./js/windows.js";
import { GlobalSearch } from "./js/search.js";
import { defaultPicks, initPicks, methodNamed, methodSummary, savePicks } from "./js/picks.js";
import { ManageMethodsDialog, ManageNodesDialog } from "./js/manage.js";
import { ProjectsDialog, takeModelToOpen } from "./js/projects.js";
import { bwQuery, NewProcessDialog } from "./js/edit.js";
import { PreviewBanner } from "./js/preview.js";
import { ExchangeWindow } from "./js/exchanges.js";
import { FlowTab } from "./js/flow-window.js";
import { ObjectCompareTab, objectCompareTitle } from "./js/object-compare.js";
import { ModelTab, modelTitle } from "./js/model-window.js";
import { TabTree } from "./js/process-tab.js";
import { DatasetWindow } from "./js/process-window.js";
import { CompareTab } from "./js/compare.js";
import { LeftSidebar, PanelsFollow } from "./js/sidebar.js";
import {
  compareTitle, insertTab, LayoutView, loadWorkspace, mapPanes, newId, paneOfTab, panesOf, PaneView, processTitleOf,
  removeFromPane, resizeSplit, saveWorkspace, tabTitleNames
} from "./js/workspace.js";
import { TitleBar, trailStep, visitTrail, windowOf } from "./js/titlebar.js";
import { SettingsDialog } from "./js/dialogs.js";

// The panels at a first start (see DEFAULT_VIEW_COLUMNS): the tabs alone. The left sidebar's panel (Processes,
// Biosphere, methods, rules, changes) is hidden, its column of icons shown: the panel opens with an icon, the method or
// rule set of the status bar, or Ctrl/⌘ + ←. Until the sidebar is resized by hand it has its first width; a width dragged is kept, and fitted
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
  const [appVersion, setAppVersion] = useState(null);  // asked for the welcome page: an open project says it (info.version)
  // What the server has open (projects, models made from files); null: a server without the Projects dialog (one
  // model, plain URLs)
  const [loaded, setLoaded] = useState(undefined);
  // The Projects dialog: false, true, or { use: { folder, project } } to open that project in it
  const [projectsOpen, setProjectsOpen] = useState(false);
  // The Settings dialog: false, true (its first section) or the key of the section it opens at
  const [settingsOpen, setSettingsOpen] = useState(false);
  SETTINGS.open = (section) => setSettingsOpen(section || true);
  // The search of the page: 0 closed, else it counts the times it was asked for. Not over a dialog, nor before a
  // project is open (``openSearch`` is false then)
  const [searching, setSearching] = useState(0);
  const openSearch = () => {
    if (!current.current.layout || document.querySelector(".modal-backdrop")) return false;
    setSearching((n) => n + 1);
    return true;
  };
  // Ctrl/⌘ + K: the search
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k" && openSearch()) e.preventDefault();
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
  // (the panels of former versions: "explorer", "compare" and "view" are now *Processes*; "edit")
  const [leftTab, setLeftTab] = useState(() => { const t = loadPreference("leftTab", "processes"); return ["explorer", "compare", "view"].includes(t) ? "processes" : t === "edit" ? "changes" : t; });
  const [managing, setManaging] = useState(null);  // the manage dialog open: "methods", "processes" or "flows"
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
  // ---- the focus history: what back and forward of the title bar go through (js/titlebar.js)
  const [trail, setTrail] = useState({ list: [], at: -1 });
  // What a window showed before, by its id (a tab, a floating window with a state of its own): ``list`` the serials of
  // what it has shown, ``at`` the one shown, ``snaps`` the state of each of the others. ``mounts``: a window is made
  // anew when what it shows is another, ``contentStamp`` is raised at each change (for the focus history)
  const content = useRef({});
  const [mounts, setMounts] = useState({});
  const [contentStamp, setContentStamp] = useState(0);
  const serialOf = (id) => { const h = content.current[id]; return h ? h.list[h.at] : 0; };
  // An entry of the focus history: a window, and which of what it showed
  const entryOf = (id) => (serialOf(id) ? `${id}#${serialOf(id)}` : id);
  const allTabIds = () => (current.current.layout ? panesOf(current.current.layout).flatMap((p) => p.tabs) : []);
  // The window an entry is in, and what of it: "window#serial", null once closed or dropped
  const openIn = (entry) => {
    const [id, serial = "0"] = String(entry).split("#");
    const win = windowOf(id, current.current.floating, allTabIds());
    const h = content.current[id];
    return win !== null && (h ? h.list.includes(+serial) : serial === "0") ? `${win}#${serial}` : null;
  };
  const focusedEntry = () => {
    const { layout: shown, focus: pane, floating: windows, floatFocus: float } = current.current;
    const w = float && windows.find((x) => x.key === float);
    if (float) return w ? (w.id ? entryOf(w.id) : w.key) : null;
    const tab = shown ? panesOf(shown).find((p) => p.id === pane)?.active : null;
    return tab ? entryOf(tab) : null;
  };
  // Taken once the pointer is up: a press on a tab of another pane focuses the pane, its former tab shown, until the click
  const pressed = useRef(false);
  const visit = () => { if (!pressed.current && current.current.layout) setTrail((t) => visitTrail(t, focusedEntry(), openIn)); };
  useEffect(() => { visit(); }, [layout, focus, floating, floatFocus, contentStamp]);
  useEffect(() => {
    const down = () => { pressed.current = true; };
    const up = () => { pressed.current = false; setTimeout(visit); };
    const events = [["pointerdown", down], ["pointerup", up], ["pointercancel", up], ["dragend", up]];
    events.forEach(([name, run]) => window.addEventListener(name, run, true));
    return () => events.forEach(([name, run]) => window.removeEventListener(name, run, true));
  }, []);
  const welcome = !!loaded && !loaded.some((d) => d.key === PROJECT);  // nothing open, or not the project of the address
  useEffect(() => {
    if (welcome) serverRequest("/api/version").then((v) => setAppVersion(v.version)).catch(() => { /* not said */ });
  }, [welcome]);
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
  // v: the view options of the tab in focus (its view options strip); e: Edit mode of the tab in focus, on or off
  // (unless a tree takes the key: on another process's row, it opens that one to edit); c: the compare window of the
  // window in focus, of its kind (also from a floating window); s: the
  // search. Not while typing, in a dialog or (c aside) in a floating window.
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
          if (e.defaultPrevented || !origin || !id) return;
          // a flow or impact model tab says itself whether it can be edited
          if (states.current[id]?.flow || states.current[id]?.model) document.dispatchEvent(new CustomEvent("lca:edit", { detail: { id } }));
          else if (states.current[id]?.root) setEditing(id, !editingRef.current.has(id));
        });
        return;
      } else if (e.key === "c") {
        if (!compareKey.current?.()) return;  // nothing to compare in focus
      } else if (e.key === "s") {
        if (!openSearch()) return;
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
  // The model of the page read again (a method added to the build), and a flow or impact model of the Changes panel
  const refreshInfo = () => request("/api/info").then((i) => { clearAnswers(); setInfo(i); return i; });
  const openObject = (where, e, of = info) => {
    if (!where) return;
    const category = where.model ? methodNamed(of, where.model) : -1;
    if (where.model && category < 0) return;
    const target = where.model ? { category } : { flow: where.flow, tab: "metadata" };
    windowsApi.open({ ...target, edit: true, ...(e?.clientY ? { x: sidebarEdge() + 16, y: Math.max(60, e.clientY - 80) } : {}) });
  };
  const editor = { origin, refreshInfo, openObject, staged: stagedChanges, locked: stagedView.locked, affected: stagedView.affected, outdated, rebuild,
    preview: stagedView.preview, compared: stagedView.compared, showStaged: showStagedView,
    stage, unstage, unstageAll, findStaged: (test) => stagedRef.current.find(test), applied, refreshOutdated: refreshLoaded,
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
        const { explorer: _former, ...tabs } = saved.tabs || {};  // the tree of the former *Process explorer*
        states.current = tabs;
        const first = panesOf(saved.layout)[0];
        seed = states.current[first.active] || states.current[first.tabs[0]] || null;
        setTitles(Object.fromEntries(Object.entries(states.current).map(([id, s]) => [id, s?.root ? processTitleOf(s.root)
          : s?.flow ? { name: s.flow.name, location: s.flow.place, flow: s.flow.flow, resource: s.flow.resource }
          : s?.model ? modelTitle(i, s.model.method)
          : s?.compare ? (s.compare.kind ? objectCompareTitle(s.compare.kind) : compareTitle(saved.tabs[s.compare.from]?.root)) : null])));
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
  // The compare windows read the states of the tabs: they are drawn again when one changes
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
  // ---- what a window shows, replaced: a double-click (Enter) in it, and back
  const snapshot = (id) => ({ state: states.current[id], start: starts.current[id], title: titles[id] });
  const remount = (id) => setMounts((m) => ({ ...m, [id]: (m[id] || 0) + 1 }));
  // What window ``id`` shows is left for something else: kept, to come back to
  function leaveContent(id) {
    const h = content.current[id] || (content.current[id] = { list: [0], at: 0, snaps: {}, next: 1 });
    h.snaps[h.list[h.at]] = snapshot(id);
    h.list = [...h.list.slice(0, h.at + 1), h.next++].slice(-30);
    h.at = h.list.length - 1;
    setContentStamp((n) => n + 1);
  }
  // Window ``id`` shows again what it showed as ``serial``, as it was left
  function showContent(id, serial) {
    const h = content.current[id];
    if (!h || h.list[h.at] === serial || !h.list.includes(serial)) return;
    h.snaps[h.list[h.at]] = snapshot(id);
    h.at = h.list.indexOf(serial);
    const { state, start } = h.snaps[serial];
    if (state) states.current[id] = state; else delete states.current[id];
    starts.current[id] = start;
    remount(id);
    setContentStamp((n) => n + 1);
    persist();
  }
  // ← of a window's header: what it showed before; the title bar's back steps back with it
  const backOf = (id) => {
    const h = content.current[id];
    if (!h || h.at <= 0) return null;
    return () => {
      const serial = h.list[h.at - 1];
      const entry = serial ? `${id}#${serial}` : id;
      setTrail((t) => (t.at > 0 && t.list[t.at - 1] === entry ? { ...t, at: t.at - 1 } : t));
      showContent(id, serial);
    };
  };
  // ``root`` (a process, a flow, a model: what ``startFrom`` takes) in window ``from`` itself, in place of what it shows;
  // from a window that shows none of its own (an exchange's), in the tab of the pane in focus
  function replaceIn(from, root) {
    const own = paneOfTab(current.current.layout, from) || current.current.floating.some((w) => w.id === from);
    const id = own ? from : panesOf(current.current.layout).find((p) => p.id === current.current.focus).active;
    const shown = states.current[id] || starts.current[id] || {};
    if (root.index !== undefined && !treeless(id) && ROOT_SETTERS[id]) {  // another process: the tree stays
      if (shown.root?.index === root.index) return;
      if (shown.root) leaveContent(id);
      ROOT_SETTERS[id](root);
      return;
    }
    if (root.flow !== undefined && flowOf(id)?.flow === root.flow) return;
    if (root.model && modelOf(id)?.method === root.model.method) return;
    if (!isEmptyTab(id)) leaveContent(id);
    delete states.current[id];
    starts.current[id] = startFrom(null, root);
    remount(id);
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
  // The compare window of window ``from`` (its tab id): the one opened from it, shown and brought to the front, else a
  // new floating one, whose comparison list starts with the open windows of its kind (processes, flows or impact
  // models), ``from`` the baseline. False when ``from`` is none of these
  function openCompare(from) {
    const kind = states.current[from]?.root ? null : flowOf(from) ? "flow" : modelOf(from) ? "model" : undefined;
    if (kind === undefined) return false;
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
    floatCompare({ ...(kind ? { kind } : {}), from, baseline: from });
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
  // The window in focus (a floating one, else the active tab of the pane in focus): its id
  function focusedWindow() {
    const { layout: shown, focus: pane, floating: windows, floatFocus: float } = current.current;
    if (float) return windows.find((w) => w.key === float)?.id ?? null;
    return shown ? panesOf(shown).find((p) => p.id === pane)?.active ?? null : null;
  }
  compareKey.current = () => openCompare(focusedWindow());
  const windowsApi = {
    // The compare icon of a window (``windowKey``: its tab's id, or a floating window's key)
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
  // An impact model chosen in the Projects dialog (*Impact methods*) of the project shown: its window, the dialog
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
    if (!compareOf(w.id)) setEditing(w.id, editingRef.current.has(key));  // docked or floating, it is edited or not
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
  // What was closed, the last first: a notice offers to bring it back, as do the closed tabs of the title bar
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
    // A new tab, empty, and the search to fill it
    add: (paneId) => {
      openTab(paneId, { inherit: treeless(activeTabOf(paneId)) ? null : states.current[activeTabOf(paneId)] });
      setFloatFocus(null);
      openSearch();
    },
    close: (id) => {
      const pane = paneOfTab(current.current.layout, id);
      remember([{ id, state: states.current[id], start: starts.current[id], pane: pane.id, before: pane.tabs[pane.tabs.indexOf(id) + 1] ?? null }],
        `Closed ${titles[id] ? titles[id].name : "a tab"}`);
      delete states.current[id];
      delete starts.current[id];
      setLayout((l) => layoutAfter(removeFromPane(l, paneOfTab(l, id).id, id)));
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

  // ---- what is opened from the left sidebar and the search
  // A tab with no process, flow or model yet
  const isEmptyTab = (id) => !treeless(id) && !states.current[id]?.root && !starts.current[id]?.root
    && !starts.current[id]?.state?.root && !(starts.current[id]?.defaultRoot && info.default_root);
  // ``root`` (a process, a flow, a model: what ``startFrom`` takes) in a new tab of the pane in focus; an empty tab
  // shown there takes it instead. A new process tab takes the settings of that tab
  function openInTab(root) {
    const pane = panesOf(layout).find((p) => p.id === focus), tab = pane.active;
    setFloatFocus(null);
    if (!isEmptyTab(tab)) { openTab(pane.id, startFrom(tab, root)); return; }
    if (root.index !== undefined && ROOT_SETTERS[tab]) { ROOT_SETTERS[tab](root); return; }
    const id = newId("t");
    starts.current[id] = startFrom(tab, root);
    delete states.current[tab];
    delete starts.current[tab];
    setLayout((l) => removeFromPane(insertTab(l, pane.id, id, "center", tab), pane.id, tab));
  }
  // A result of the search, or a row of the left sidebar (``kind``: "process", "flow" with ``item`` as ``/api/search`` gives them, "model" with its
  // index): in a tab, or in a floating window at the click ``e``
  const openFound = (kind, item) => openInTab(kind === "process" ? item : kind === "model" ? { model: { method: item } }
    : { flow: item.index, name: item.name, place: item.location, unit: item.unit, resource: item.resource });
  const floatFound = (kind, item, e) => windowsApi.open({ x: e.clientX, y: e.clientY,
    ...(kind === "process" ? { index: item.index, row: null } : kind === "model" ? { category: item } : { flow: item.index }) }, focusedWindow());

  // The picks the tabs follow, with the changes the menus make (a name taken by another set gets a number)
  const freshName = (name, sets) => { let n = name, k = 1; while (n in sets) n = `${name} ${++k}`; return n; };
  // A rule set by name, the default one for a view that chose none (or one since deleted)
  const setNameOf = (name) => (name && name in picks.sets ? name : picks.defaultSet);
  const picksApi = picks && {
    ...picks, rules: picks.sets[picks.defaultSet], setName: setNameOf, rulesOf: (name) => picks.sets[setNameOf(name)],
    setMethod: (method) => setPicks((l) => ({ ...l, method })),
    setChartMethods: (chartMethods) => setPicks((l) => ({ ...l, chartMethods })),
    setAttribution: (attribution) => setPicks((l) => ({ ...l, attribution })),
    setNameFormat: (format) => setPicks((l) => ({ ...l, nameFormat: format })),
    setNaming: (naming) => setPicks((l) => ({ ...l, naming })),
    // choosing a palette, or making one, clears the colours picked for rules
    setPalette: (palette) => setPicks((l) => ({ ...l, palette, ruleColors: {} })),
    addPalette: (name, colors) => setPicks((l) => { const n = freshName(name, { ...RULE_PALETTES, ...l.palettes }); return { ...l, palettes: { ...l.palettes, [n]: colors }, palette: n, ruleColors: {} }; }),
    pickColor: (key, color) => setPicks((l) => { const { [key]: old, ...rest } = l.ruleColors || {}; return { ...l, ruleColors: color ? { ...rest, [key]: color } : rest }; }),
    setRulesOf: (name, rules) => setPicks((l) => ({ ...l, sets: { ...l.sets, [name]: rules } })),
    // the set edited in the Rules panel; ``useByDefault``: it is the default from now on
    chooseSet: (set) => setPicks((l) => ({ ...l, set })),
    useByDefault: () => setPicks((l) => ({ ...l, defaultSet: l.set })),
    // The rules of a view file (or of Settings) as a set of their own: its name
    loadSet: (name, rules) => {
      const n = freshName(name, picks.sets);
      setPicks((l) => ({ ...l, set: n, sets: { ...l.sets, [n]: rules } }));
      return n;
    },
    // The settings of a first start (the defaults of Settings): the method, the models shown together, the rules and the palette, and the panels
    // (the names are the app's settings: the name display, in the panels of the left sidebar)
    resetDefaults: () => {
      setPicks((l) => { const d = defaultPicks(info); return { ...l, method: d.method, chartMethods: d.chartMethods,
        sets: { ...l.sets, [d.set]: d.rules }, set: d.set, defaultSet: d.set, palette: "auto", ruleColors: {}, attribution: "first_match" }; });
      setLeftOpen(FIRST_PANELS.leftOpen); setLeftWidth(null);
    },
    addSet: (name, copy) => setPicks((l) => { const n = freshName(name, l.sets); return { ...l, set: n, sets: { ...l.sets, [n]: copy ? l.sets[l.set] : [] } }; }),
    renameSet: (name) => setPicks((l) => {
      const n = freshName(name, l.sets);
      return { ...l, set: n, defaultSet: l.defaultSet === l.set ? n : l.defaultSet, renamed: { from: l.set, to: n },
        sets: Object.fromEntries(Object.entries(l.sets).map(([k, v]) => [k === l.set ? n : k, v])) };
    }),
    deleteSet: () => setPicks((l) => {
      const { [l.set]: gone, ...sets } = l.sets;
      const defaultSet = l.defaultSet === l.set ? Object.keys(sets)[0] : l.defaultSet;
      return { ...l, sets, set: defaultSet, defaultSet };
    }),
    // Show the Methods or Rules panel
    show: (what) => { setLeftTab(what); setLeftOpen(true); },
    // The colours (Settings › Colours)
    showColours: () => setSettingsOpen("colours"),
  };
  // The status bar: ``fields`` at its left; at its right, the notices of the project (rebuild, staged changes, reading
  // exchanges)
  const version = info?.version || appVersion;
  const statusBar = (fields) => html`
    <footer class="status-bar">
      ${fields}
      <span class="spacer"></span>
      ${outdated && html`<button class="status-notice primary" disabled=${rebuilding?.status === "running"} onClick=${rebuild}
        title=${`${outdated}: the project has to be built again, and its impacts are greyed out until then`}>
        ${rebuilding?.status === "running" ? "Rebuilding…" : "Rebuild required"}</button>`}
      ${rebuilding?.status === "failed" && html`<${Status} kind="failed" title=${rebuilding.error}>Rebuild failed<//>`}
      ${!!origin && stagedChanges.length > 0 && !(leftOpen && leftTab === "changes") && html`<button class="status-notice staged-notice" onClick=${showChanges}
        title="Not in Brightway yet: preview them or update Brightway in the Changes panel">⚠ ${stagedChanges.length} staged change${stagedChanges.length === 1 ? "" : "s"}</button>`}
      ${arriving.parts.length ? html`<${Status} kind="busy"
        title="The tree and the impacts are ready. The build is still reading the exchanges of the processes (their comments, uncertainty and pedigree): they show in the tree and the windows once read.">Reading exchanges…<//>`
        : arriving.error && html`<${Status} kind="failed" title=${arriving.error}>Exchanges not read<//>`}
    </footer>`;
  // Impact methods added to the project open: the page reads its info again
  const adder = origin && PROJECT ? { origin, onAdded: () => request("/api/info").then((i) => { clearAnswers(); setInfo(i); refreshEditor(); }).catch((e) => setError(e.message)) } : null;
  // Settings, drawn after the page and its dialogs (over Projects when opened from there)
  const settingsDialog = settingsOpen && html`<${SettingsDialog} info=${info} picks=${picksApi} section=${settingsOpen}
    onClose=${() => { setSettingsOpen(false); window.dispatchEvent(new CustomEvent("library-changed")); }} />`;
  if (welcome) {
    // Nothing open yet, or the project of this address is not open any more
    return html`
      <div class="app">
        <${TitleBar} version=${version} />
        <div class="welcome"><${ProjectsDialog} missing=${PROJECT && decodeURIComponent(PROJECT)} /></div>
        ${settingsDialog}
        <div class="bottom">${statusBar(html`<button class="status-field welcome-settings" onClick=${() => setSettingsOpen(true)}
          title="Settings: the app's settings, the methods library"><${SettingsIcon} /> Settings</button>`)}</div>
      </div>`;
  }
  if (!info || !layout || !picks) return error ? html`<${EmptyState}>${error}<//>` : html`<${EmptyState} busy>Opening the project…<//>`;
  const allTabs = panesOf(layout).flatMap((p) => p.tabs);
  const focusedFloat = floating.find((w) => w.key === floatFocus) || null;
  const focusedTab = focusedFloat?.id ?? (focusedFloat ? null : activeTabOf(focus));
  // The floating windows with a state of their own are windows as the tabs are: in the Rules panel, in focus
  const floatIds = floating.filter((w) => w.id).map((w) => w.id);
  const windowIds = [...allTabs, ...floatIds];
  // The process windows: what the compare windows compare
  const processTabs = windowIds.filter((id) => states.current[id]?.root)
    .map((id) => ({ id, state: states.current[id], title: titles[id], floating: floatIds.includes(id) }));
  // …and the flow and impact model windows: what theirs compare
  const windowsOfKind = (kind) => windowIds.filter((id) => states.current[id]?.[kind])
    .map((id) => ({ id, state: states.current[id][kind], floating: floatIds.includes(id) }));
  // A compare window: of processes, or (``kind``) of flows or impact models
  const compareTab = (id, props) => {
    const kind = compareOf(id).kind;
    return kind ? h(ObjectCompareTab, { ...props, windows: windowsOfKind(kind) }) : h(CompareTab, { ...props, tabs: processTabs });
  };
  const leftShown = leftWidthFor(leftWidth);
  watchStates.current = windowIds.some(compareOf);
  // The Rules panel is filled by process windows, tabs or floating (their slots groups-<id>): with a window with no tree
  // in focus (flow, model, compare, exchange, dataset) it shows the one last in focus (else the first open one). It says
  // so (PanelsFollow)
  const panelsFollow = focusedTab ? treeless(focusedTab) : !!focusedFloat;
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
  // A new tab opened from window ``from`` (a tab: in its pane; a floating window: in the pane in focus)
  const openTabFrom = (from, root, place) => openTab(place?.pane ?? (layout && paneOfTab(layout, from)?.id) ?? focus, startFrom(from, root), place?.zone);
  // One floating window: a window with a state of its own (``TabTree``, ``FlowTab``, ``ModelTab``, ``CompareTab``,
  // floating), or an exchange
  function renderFloating(w) {
    const win = { rect: w.rect, restored: w.restored, raised: w.raised, onRect: (rect) => moveWindow(w.key, rect),
      onFocus: () => setFloatFocus(w.key) };
    const float = { key: w.key, win, target: w.at, onClose: () => closeWindow(w.key), onBack: w.back.length ? () => backWindow(w.key) : null,
      onDock: w.id ? (place) => dockWindow(w.key, place) : null, follow: (next) => followWindow(w.key, next),
      openTab: (found) => openTab(focus, startFrom(null, found)),
      // Use in this tab: the process of the tab of the pane in focus
      useInTab: (found) => replaceIn(null, found) };
    if (w.target?.dataset) {
      return html`<${DatasetWindow} key=${w.key} windowKey=${w.key} target=${{ ...w.at, ...w.target }} win=${win} onClose=${float.onClose} onBack=${float.onBack} />`;
    }
    if (!w.id) return html`<${ExchangeWindow} key=${w.key} target=${w.target} info=${info} method=${picks.method} float=${float} />`;
    const id = w.id;
    const props = { key: `${id}:${mounts[id] || 0}`, id, info, initial: initialOf(id), visible: true, onSave, onTitle, float, onOpenTab: openTabFrom,
      onReplace: replaceIn, onLeave: leaveContent, onBack: backOf(id) };
    return flowOf(id) ? h(FlowTab, props) : modelOf(id) ? h(ModelTab, props) : compareOf(id) ? compareTab(id, props)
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
        <${FlowTab} key=${`${id}:${mounts[id] || 0}`} id=${id} onReplace=${replaceIn} onBack=${backOf(id)} info=${info} initial=${initialOf(id)} visible=${id === pane.active} onSave=${onSave} onTitle=${onTitle}
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />` : modelOf(id) ? html`
        <${ModelTab} key=${`${id}:${mounts[id] || 0}`} id=${id} onReplace=${replaceIn} onBack=${backOf(id)} info=${info} initial=${initialOf(id)} visible=${id === pane.active} onSave=${onSave} onTitle=${onTitle}
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />` : compareOf(id)
        ? compareTab(id, { key: id, id, info, initial: initialOf(id), visible: id === pane.active, onSave, onTitle, onOpenTab: openTabFrom }) : html`
        <${TabTree} key=${`${id}:${mounts[id] || 0}`} id=${id} info=${info} initial=${initialOf(id)} visible=${id === pane.active}
          onSave=${onSave} onTitle=${onTitle} onReplace=${replaceIn} onLeave=${leaveContent} onBack=${backOf(id)}
          onNewTab=${(from) => actions.add(paneOfTab(layout, from).id)} onCloseTab=${(from) => actions.close(from)}
          onOpenTab=${(from, root, place) => openTab(place?.pane ?? paneOfTab(layout, from).id, startFrom(from, root), place?.zone)} />`)}
    <//>`;
  // What was closed, the last first (the closed tabs of the title bar)
  const closed = closedStack.current.map((list, at) => {
    const roots = list.map((snap) => snap.state?.root || (snap.state?.flow && { name: snap.state.flow.name, location: snap.state.flow.place })
      || (snap.state?.model && { name: modelTitle(info, snap.state.model.method).name, location: "model" })
      || (snap.state?.compare && { name: "Compare", location: "window" })).filter(Boolean);
    return { at, label: list.length > 1 ? `${list.length} tabs: ${roots.map((r) => r.name).join(", ")}` : roots[0] ? `${roots[0].name} (${roots[0].location})` : "An empty tab" };
  }).reverse();
  // Back and forward: the window each goes to, by the name of what it showed
  const windowName = (entry) => {
    const [id, serial = "0"] = String(entry).split("#");
    const win = windowOf(id, floating, allTabIds());
    const float = floating.find((w) => w.key === win);
    if (float && !float.id) return float.target.dataset ? "a dataset window" : "an exchange window";
    const shown = float ? float.id : win;
    const title = +serial === serialOf(shown) ? titles[shown] : content.current[shown]?.snaps[serial]?.title;
    const { main, qual } = tabTitleNames(title);
    return qual ? `${main} (${qual})` : main;
  };
  const backAt = trailStep(trail, -1, openIn), forwardAt = trailStep(trail, 1, openIn);
  function goTrail(at) {
    if (at === null) return;
    const [id, serial = "0"] = String(trail.list[at]).split("#");
    const win = windowOf(id, floating, allTabIds());
    setTrail({ ...trail, at });
    showContent(floating.find((w) => w.key === win)?.id ?? win, +serial);
    if (document.activeElement?.closest?.(".floating-window")) document.activeElement.blur();
    const float = floating.find((w) => w.key === win);
    if (float) {  // to the front, with the keyboard
      setFloating((list) => list.map((x) => (x.key === win ? { ...x, raised: (x.raised || 0) + 1 } : x)));
      setFloatFocus(win);
    } else {
      const pane = paneOfTab(layout, win);
      actions.select(pane.id, win);
      setFocus(pane.id);
      setFloatFocus(null);
    }
  }
  const nav = {
    back: backAt === null ? null : windowName(trail.list[backAt]), onBack: () => goTrail(backAt),
    forward: forwardAt === null ? null : windowName(trail.list[forwardAt]), onForward: () => goTrail(forwardAt),
    closed: closed.length ? closed.map((c) => ({ key: `h${c.at}`, label: truncate(c.label, 48), title: c.label, run: () => reopenClosed(c.at) }))
      : [{ label: "Nothing closed yet", disabled: true, run: () => {} }],
    onSearch: openSearch,
  };
  return html`
    <${EditorContext.Provider} value=${editor}>
    <${PicksContext.Provider} value=${picksApi}>
    <${WindowsContext.Provider} value=${windowsApi}>
    <div class=${`app ${stale ? "stale" : ""}`}>
      ${projectsOpen && html`<${ProjectsDialog} use=${projectsOpen.use} onClose=${() => setProjectsOpen(false)} onLoaded=${setLoaded}
        onChanged=${refreshLoaded} onLocks=${refreshEditor} onModel=${openModelByName} />`}
      ${newProcess && origin && html`<${NewProcessDialog} from=${newProcess.from} pickTemplate=${newProcess.pickTemplate} onClose=${() => setNewProcess(null)} />`}
      <${GlobalSearch} open=${searching} info=${info} onClose=${() => setSearching(0)} onOpen=${openFound} onWindow=${floatFound} />
      ${adder && html`<${ManageMethodsDialog} ...${adder} onWritten=${refreshLoaded} open=${managing === "methods"} onClose=${() => setManaging(null)} />`}
      ${origin && ["processes", "flows"].map((what) => html`<${ManageNodesDialog} key=${what} flows=${what === "flows"} info=${info} origin=${origin}
        open=${managing === what} onClose=${() => setManaging(null)} onShowChanges=${showChanges} />`)}
      ${settingsDialog}
      <div class="app-top">
        <${TitleBar} version=${version} nav=${nav} />
        <${PreviewBanner} />
      </div>
      <div class="body">
        <aside class=${`left-sidebar ${leftOpen ? "" : "hidden"}`} style=${{ width: leftOpen ? `${leftShown}px` : "" }}>
          <${LeftSidebar} info=${info} picks=${picksApi} tab=${leftTab} setTab=${setLeftTab} open=${leftOpen} setOpen=${setLeftOpen} tabs=${windowIds} focusedTab=${panelTab} follow=${followNote}
            loaded=${loaded} onSettings=${() => setSettingsOpen(true)} onProjects=${(use) => setProjectsOpen(use ? { use } : true)}
            onCompare=${() => floatCompare({ entries: [] })}
            processes=${{ onOpenTab: (p) => openFound("process", p), onWindow: (p, e) => floatFound("process", p, e) }}
            biosphere=${{ onOpenTab: (f) => openFound("flow", f), onWindow: (f, e) => floatFound("flow", f, e) }}
            onManage=${adder && setManaging}
            onModel=${(category, x, y) => floatFound("model", category, { clientX: x, clientY: y })}
            onModelTab=${(category) => openFound("model", category)} />
        </aside>
        ${leftOpen && html`<div class="sidebar-resizer" onPointerDown=${startLeftResize} title="Drag to resize"></div>`}
        <div class="workspace"><${LayoutView} node=${layout} renderPane=${renderPane}
          onResize=${(id, sizes) => setLayout((l) => resizeSplit(l, id, sizes))} /></div>
        <div class="floating-layer" ...${undockOver}>${floating.map(renderFloating)}</div>
        ${dragging && drop?.zone === "float" && html`<div class="window-dock window-undock" style=${undockStyle(undockedRect(undockPoint.x, undockPoint.y))}><span>Float here</span></div>`}
      </div>
      <div class="bottom">
      ${notice && html`<${Notice} place="page" message=${notice.message} action="Undo" onAction=${() => reopenClosed()} onDismiss=${() => setNotice(null)} />`}
      ${statusBar(html`
        <${FocusField} info=${info} title=${titles[focusedTab]} />
        <button class="status-field" onClick=${() => picksApi.show("methods")} title=${methodLabel(info.methods[picks.method])}>
          <span class="status-label">Model</span><span class="status-text">${methodSummary(info, picks.method, picks.chartMethods)}</span></button>
        <button class="status-field" onClick=${() => picksApi.show("groups")} title="The rule set shared by all tabs">
          <span class="status-label">Rules</span><span class="status-text">${picks.defaultSet} · ${picksApi.rules.filter((r) => !r.disabled).length}</span></button>`)}
      </div>
    </div>
    <//>
    <//>
    <//>`;
}

render(html`<${App} />`, document.getElementById("app"));
