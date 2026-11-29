// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// A process tab (`TabTree`): its view state, the tree, its keys, its floating windows.
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { activityOf, goTo, request } from "./api.js";
import { count, download, fmt, plural } from "./format.js";
import { loadPreference } from "./prefs.js";
import {
  EditorContext, keyboardOwner, MODEL_WINDOW_OPENERS, PicksContext, ROOT_SETTERS, setKeyboardOwner, TAB_API,
  TabUseContext, VIEW_OPTIONS_OPENERS, WINDOW_OPENERS, WindowsContext
} from "./state.js";
import {
  baseRowNames, DEFAULT_NAMING, DEFAULT_RECIPE, productNameOf, productOf, rowNames, viewNaming
} from "./names.js";
import { colorLegend } from "./colors.js";
import {
  CUTOFF_DEFAULTS, CUTOFF_MODES, cutoffValue, DEFAULT_COLUMNS, DEFAULT_CUTOFF, DEFAULT_VIEW, defaultStart, defaultView, flowRulesOf, inOthers,
  labelKey, movable, oneGrouping, organizing, ownerOf, pick, selectedProcessTotals, shareBasisOf, splitRows,
  TREE_OPTIONS, withLabels, withOrganize, withoutOthers
} from "./rows.js";
import { ResetIcon } from "./icons.js";
import { Notice, PagePortal, Portal } from "./overlays.js";
import { NumberInput } from "./controls.js";
import { useWindowStack } from "./windows.js";
import { methodNamed, preferredStart, preferredView, sameJson, saveViewPreferences } from "./picks.js";
import { GroupPanel, ruleExtras } from "./rules.js";
import { GraphDisplay } from "./graph.js";
import { Breadcrumb, GROUP_LOCKED, MembersWindow, SaveMenu, Tree, ViewBar, viewOptionsPlace, ViewOptionsWindow } from "./tree.js";
import { suppliedTo } from "./exchanges.js";
import {
  FlowContribution, GlobalPanel, ImpactsPanels, MultiIndicator, ProcessContributions, TreeExport,
  UncharacterisedPanel
} from "./impacts.js";
import { ProcessWindow } from "./process-window.js";

export {
  TabTree
};

// ``initial``: { state } a saved view, { inherit, root? } settings taken from another tab,
// or { defaultRoot: true } (first start: the model's default process)
// ``float``: a floating window of the workspace (App: { win, target, onClose, onBack, onDock, follow, useInTab, … }),
// else a tab: the same process window, with the same tree and panels
function TabTree({ id, info, initial, visible, onSave, onTitle, onOpenTab, onNewTab, onCloseTab, float }) {
  const windows = useContext(WindowsContext);
  // Edit mode: merges, custom names and replaced suppliers only change how the view looks, not the data: they are
  // left out (and kept in the tab, for the view mode); pins, cut-off and groups stay
  const editor = useContext(EditorContext);
  const editing = editor.editing;
  const box = useRef(null);
  const treeSection = useRef(null);
  // Keyboard navigation: the row the arrows move from (and its position, kept when it
  // disappears, e.g. moved to others) and the start of a Shift+arrow range
  const cursor = useRef({ id: null, index: 0 });
  const anchor = useRef(null);
  // Set by o / m / g: once the rows are back, select the cursor row, or the row now at its
  // position (moved to others, unmerged, ungrouped), so that the keys keep going
  const followCursor = useRef(false);
  const [root, setRoot] = useState(null);
  const [amount, setAmount] = useState(1);
  // The method(s) and the group rules are those of the workspace (the picks), shared by all tabs. The tab keeps the rules
  // scoped to a row of its tree, which mean nothing to the others. The explorer of a window takes the method of the tab
  // and has rules of its own.
  const picks = useContext(PicksContext);
  const [ownRules, setOwnRules] = useState([]);
  const method = picks.method;
  const chartMethods = picks.chartMethods;
  const rules = useMemo(() => [...picks.rules, ...ownRules], [picks.rules, ownRules]);
  function setRules(next) {
    const list = typeof next === "function" ? next(rules) : next;
    if (list.length > rules.length && view.groupByRules === false) {
      setView({ ...view, groupByRules: true });
      setUndo({ message: "Group by rules is on again: the rule you added groups the tree." });
    }
    const shared = list.filter((r) => r.scope === "*");
    if (!sameJson(shared, picks.rules)) picks.setRules(shared);
    setOwnRules(list.filter((r) => r.scope !== "*"));
  }
  // The options of the view (cut-off, display, colours, columns…; not the names: see viewNaming) are the tab's own; the ones of the last tab
  // changed are the preferences that a new tab starts with
  const [cutoff, setCutoffState] = useState(() => preferredStart().cutoff);
  // Never under 0 (nor not a number, from an old or hand-edited save): 0 is the least, all rows with an impact shown
  const setCutoff = (v) => setCutoffState(Number.isFinite(+v) && +v > 0 ? +v : 0);
  const [cutoffBasis, setCutoffBasis] = useState(() => preferredStart().cutoffBasis);
  const [ownView, setView] = useState(() => preferredView(!!initial?.state));
  // The names follow the Name display of the workspace (the Tabs panel), not the tab: ``view.naming`` and
  // ``view.recipe`` come from the picks, for every reader of the view
  const view = useMemo(() => ({ ...ownView, ...viewNaming(picks?.naming || DEFAULT_NAMING) }), [ownView, picks?.naming]);
  const [display, setDisplay] = useState(() => preferredStart(!!initial?.state).display);
  const [orientation, setOrientation] = useState(() => loadPreference("orientation", "horizontal"));
  const [cycles, setCycles] = useState(() => loadPreference("cycles", "off") === "on");
  // kept once changed, not at the first render (the defaults of a first start are not written: see DEFAULT_VIEW_COLUMNS)
  const viewChanged = useRef(false);
  useEffect(() => {
    if (!viewChanged.current) { viewChanged.current = true; return; }
    saveViewPreferences({ view, display, orientation, cycles });
  }, [view, display, orientation, cycles]);
  const [undo, setUndo] = useState(null);
  // The members of its others, merged and group rows: tool windows of its own (``useWindowStack``); the objects (a
  // process, a flow, a model, an exchange) open in the floating windows of the workspace (``WindowsContext``), or, in a
  // floating window, in place (← comes back)
  const stack = useWindowStack();
  const floating = stack.floating;
  const infoTarget = floating.find((p) => !p.pinned)?.target || (windows?.unpinnedOpen(float?.key) ? {} : null);
  const openInfo = (target) => {
    if (target.bundle) return stack.open(target);
    const next = withContext(target);
    return float ? float.follow(next) : windows.open(next, id);
  };
  // What the window of a row needs of this tree goes along: an exchange, its row's place in the tree; a flow, the
  // process of this window as its scope
  function withContext(target) {
    const { row } = target;
    if (target.exchange && row) {
      const path = [];
      for (let r = row; r; r = rowsById.get(r.parent)) if (r.meta && r.kind === "process") path.unshift(r.meta.name);
      return { ...target, context: { parents: row.kind === "process" ? suppliedTo(row, rowsById) : [], path, rootImpact,
        renamed: target.direct ? rowsById.get(row.parent)?.custom : row.custom } };
    }
    if (target.flow !== undefined && !target.scope && root) return { ...target, scope: { index: root.index, name: root.name, location: root.location, amount } };
    return target;
  }
  // Without a key: the windows not pinned (its own, and the workspace's but this one)
  const closeInfo = (key) => { stack.close(key); if (!key) windows?.closeUnpinned(float?.key); };
  const [focus, setFocus] = useState(null);
  const focusTimer = useRef(null);
  const [expanded, setExpanded] = useState(new Set());
  const [pinned, setPinned] = useState(new Set());
  const [others, setOthers] = useState(new Set());
  const [merges, setMerges] = useState([]);
  const [ungrouped, setUngrouped] = useState(new Set());  // "group by product" rows the user ungrouped
  const [undoSteps, setUndoSteps] = useState([]);  // states before the changes, the last one undone first
  // Inputs replaced by another supplier: {row id of the input: activity index}
  const [substitutions, setSubstitutions] = useState({});
  const [selection, setSelection] = useState(new Set());
  const [rawData, setData] = useState({ methods: [], rows: [] });
  // Custom row names (labelKey → name), part of the tab's view; applied to the rows here
  // so that the tree, the windows and the chart all read them
  const [labels, setLabels] = useState({});
  const [renaming, setRenaming] = useState(null);
  const allData = useMemo(() => {
    const rows = withLabels(rawData.rows, editing ? {} : labels);
    return { ...rawData, rows: organizing(view) ? splitRows(rows, view) : rows };
  }, [rawData, labels, editing, view.organize, view.organizeFlows]);
  // Hide others: the others rows are left out of the list, the tree and the Sankey (the chart keeps them)
  const data = useMemo(() => (view.hideOthers ? { ...allData, rows: withoutOthers(allData.rows) } : allData),
    [allData, view.hideOthers]);
  const [error, setError] = useState(null);
  // The sub-panel of the window's Impacts panel (Process, Flow, Uncharacterised, Rules), kept by the tab
  const [contributionTab, setContributionTab] = useState("characterisation");
  // The window of the view options (the Tabs panel's button, key v): { x, y, rect, pinned }, or null
  const [optionsWindow, setOptionsWindow] = useState(null);
  const openViewOptions = (x, y) => setOptionsWindow((p) => ({ x, y, rect: p?.rect ?? null, pinned: p?.pinned ?? false }));
  useEffect(() => {
    // key v: the tab in focus (``detail.id``), else the tree clicked last
    const show = (e) => (e.detail?.id ?? keyboardOwner) === id && openViewOptions(...viewOptionsPlace(id));
    document.addEventListener("lca:custom-view", show);
    return () => document.removeEventListener("lca:custom-view", show);
  }, [id]);

  useEffect(() => {
    if (initial?.state?.root) restoreTab(initial.state);
    else startTab();
  }, []);
  useEffect(() => onTitle(id, root), [root]);

  // Where a saved process is in this database: { target, same }, same when it is still
  // at its saved position, else found by name and location; null when it is not there
  async function locateRoot(saved) {
    if (saved.index < info.activities) {
      const there = await request(`/api/activity/${saved.index}`);
      if (there.name === saved.name && there.location === saved.location) return { target: saved, same: true };
    }
    const found = await request("/api/search", { text: "", predicate: { all: [
      { field: "name", op: "eq", value: saved.name }, { field: "location", op: "eq", value: saved.location }] }, limit: 1 });
    return found.results.length ? { target: found.results[0], same: false } : null;
  }

  // A tab of the saved workspace. Its state refers to activities, flows and methods by position:
  // when the database was rebuilt since with another layout (positions may have moved), the
  // process and methods are found again by name, and what refers to other positions
  // (expanded rows, pins, moved rows, merges, names, groups of this tree) is not restored.
  // Tabs saved before layouts were recorded: as long as the process did not move.
  async function restoreTab(saved) {
    const sameLayout = saved.layout === info.layout;
    const found = sameLayout ? { target: saved.root, same: true } : await locateRoot(saved.root).catch(() => null);
    if (!found) {
      startTab();
      setError(`${saved.root.name} (${saved.root.location}), the process of this tab, is not in this database any more.`);
      return;
    }
    const { target } = found;
    const same = found.same && (sameLayout || !saved.layout);
    setRoot(target); setAmount(saved.amount ?? 1);
    setCutoff(saved.cutoff ?? DEFAULT_CUTOFF); setCutoffBasis(saved.cutoffBasis || "parent");
    setOwnRules(same ? (saved.rules || []).filter((r) => r.scope !== "*") : []);
    setExpanded(new Set(same ? saved.expanded : [String(target.index)]));
    setPinned(new Set(same ? saved.pinned || [] : []));
    setOthers(new Set(same ? saved.others || [] : []));
    setMerges(same ? saved.merges || [] : []);
    setUngrouped(new Set(same ? saved.ungrouped || [] : []));
    setSubstitutions(same ? saved.substitutions || {} : {});
    setLabels(same ? saved.labels || {} : {});
    if (!same) setUndo({ message: "This database was rebuilt since the tab was saved: expansions, pins, moved rows, merges and names were not restored." });
  }

  function startTab() {
    const i = info;
    // A new tab keeps the cut-off of the tab it was opened from (the method and the rules are the workspace's); the
    // explorer of a window starts with the rules it is given
    const base = initial?.inherit;
    if (base) {
      setCutoff(base.cutoff ?? DEFAULT_CUTOFF);
      setCutoffBasis(base.cutoffBasis || "parent");
    }
    if (initial?.root) selectRoot(initial.root);
    else if (initial?.defaultRoot && i.default_root) selectRoot(i.default_root);
    else document.querySelector(".top-bar .fu-input input")?.focus({ preventScroll: true });
  }

  {
    ROOT_SETTERS[id] = (r) => { setKeyboardOwner(id); selectRoot(r); };
    WINDOW_OPENERS[id] = (x, y) => root && openInfo({ index: root.index, row: null, x, y });
    MODEL_WINDOW_OPENERS[id] = (category, x, y) => openInfo({ category, x, y });
    VIEW_OPTIONS_OPENERS[id] = openViewOptions;
    TAB_API[id] = { view, setView };
  }
  function selectRoot(r) {
    setRoot(r);
    setExpanded(new Set([String(r.index)]));
    setPinned(new Set());
    setOthers(new Set());
    setMerges([]);
    setUngrouped(new Set());
    setSubstitutions({});
    setOwnRules([]);
    setSelection(new Set());
    setUndo(null);
  }

  // Pins are exceptions to one cut-off, and moved rows mix with the cut-off rows in
  // "others": a new cut-off starts from a clean slate, with an undo.
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const describeCustom = (p, o) => [p.size && `${plural(p.size, "pinned row")}`, o.size && `${plural(o.size, "row")} moved to others`].filter(Boolean).join(" and ");
  function changeCutoff(next, basis = cutoffBasis) {
    if (pinned.size || others.size) {
      setUndo({ message: `Cut-off changed: ${describeCustom(pinned, others)} reset.`, undoable: true });
      setPinned(new Set());
      setOthers(new Set());
    }
    setCutoff(next);
    setCutoffBasis(basis);
  }
  // Switching the mode keeps the number between the two shares (total, parent); else the
  // default of the new mode (a count of rows for "top")
  function changeCutoffMode(mode) {
    const shares = ["total", "parent"];
    const keep = shares.includes(mode) && shares.includes(cutoffBasis);
    changeCutoff(keep ? cutoff : CUTOFF_DEFAULTS[mode], mode);
  }
  // Back to the plain tree: collapsed, no pins or moved rows, no groups (rules, quick
  // groups, group by product), no merges and no custom names; the notice can undo it all
  function resetView() {
    const removed = [describeCustom(pinned, others), ownRules.length && plural(ownRules.length, "grouping rule"),
      merges.length && plural(merges.length, "merge"), view.groupProducts && "group by product",
      Object.keys(substitutions).length && plural(Object.keys(substitutions).length, "replaced input"),
      Object.keys(labels).length && plural(Object.keys(labels).length, "custom name")].filter(Boolean).join(", ");
    nextLabel.current = { label: "Reset", detail: removed ? `Removed: ${removed}` : "The process alone" };
    setUndo({ message: `View reset${removed ? ` (${removed} removed)` : ""}${picks.rules.length ? `; the rule set ${picks.set} of the workspace stays (Rules panel)` : ""}.`,
      undoable: !!removed });  // folding alone is no step to undo
    setExpanded(new Set([String(root.index)]));
    setPinned(new Set());
    setOthers(new Set());
    setOwnRules([]);
    setMerges([]);
    setUngrouped(new Set());
    setSubstitutions({});
    setLabels({});
    if (view.groupProducts) setView({ ...view, groupProducts: false });
    setSelection(new Set());
    closeInfo();
  }
  // Undo: each change of the tree, groups, pins, names and settings is a step. Expanding and
  // collapsing are no steps of their own: they are kept with the step they fall in. A functional
  // unit's first change has nothing to go back to (no step), so a new tab starts without steps.
  const edits = { root, amount, method, cutoff, cutoffBasis, chartMethods, rules, pinned: [...pinned], others: [...others],
    merges, substitutions, labels, ungrouped: [...ungrouped], view };
  const editKey = JSON.stringify(edits);
  const expandedKey = JSON.stringify([...expanded]);
  // Each step carries the name of its change (``describeEdit``: { label, detail }, null for a change that is not of the
  // tree, such as the impact model or a view option: undone by Ctrl+Z, but no step of the breadcrumb). The steps undone
  // (``redoSteps``, the nearest last) are the states after them: the breadcrumb goes forward to them until the next change.
  const undoBase = useRef(null);  // the state seen last: { key, edits, expanded }
  const [redoSteps, setRedoSteps] = useState([]);
  const nextLabel = useRef(null);  // the name of the next step, when its change says it better than the states (Reset)
  const namesBefore = useRef(new Map());  // the rows' names before the change, to name the rows a step moved
  // A group or merge just made is named in place (its name preselected, in rename mode): { id, kind } of its row. The
  // name validated finishes that step (``Group: name``, ``Merge: name``); its rename is part of it, no step of its own.
  const naming = useRef(null);
  const amendStep = useRef(false);  // the next change belongs to the last step (the name of the group or merge just made)
  useEffect(() => {
    const before = undoBase.current;
    undoBase.current = { key: editKey, edits, expanded: [...expanded] };
    if (amendStep.current && before && before.key !== editKey) amendStep.current = false;
    else if (before && before.key !== editKey && before.edits.root) {
      const step = { ...before, change: nextLabel.current || describeEdit(before.edits, edits, namesBefore.current) };
      setUndoSteps((steps) => [...steps.slice(-99), step]);
      setRedoSteps([]);
    }
    nextLabel.current = null;
  }, [editKey, expandedKey]);
  // Back or forward to the state after ``target`` steps (the undo steps' count then): Ctrl+Z, the Undo buttons and the breadcrumb
  function travel(target) {
    const undo = [...undoSteps], redo = [...redoSteps];
    let at = undoBase.current;
    while (undo.length > target) { const s = undo.pop(); redo.push({ ...at, change: s.change }); at = s; }
    while (undo.length < target && redo.length) { const r = redo.pop(); undo.push({ ...at, change: r.change }); at = r; }
    if (at === undoBase.current) return false;
    setUndoSteps(undo); setRedoSteps(redo);
    restoreStep(at);
    return true;
  }
  const undoLast = () => travel(undoSteps.length - 1);
  function restoreStep(step) {
    undoBase.current = step;
    const e = step.edits;
    setRoot(e.root); setAmount(e.amount);
    {
      picks.setMethod(e.method); picks.setChartMethods(e.chartMethods);
      const shared = e.rules.filter((r) => r.scope === "*");
      if (!sameJson(shared, picks.rules)) picks.setRules(shared);
    }
    setOwnRules(e.rules.filter((r) => r.scope !== "*"));
    setCutoff(e.cutoff); setCutoffBasis(e.cutoffBasis); setView(e.view);
    setPinned(new Set(e.pinned)); setOthers(new Set(e.others)); setMerges(e.merges); setSubstitutions(e.substitutions); setLabels(e.labels);
    setUngrouped(new Set(e.ungrouped)); setExpanded(new Set(step.expanded)); setSelection(new Set());
    return true;
  }

  const viewState = (exp = expanded) => ({
    root: [root.index], amount, expanded: [...exp], rules: [...(view.groupByRules === false ? [] : rules), ...flowRulesOf(view)], cutoff: cutoffValue(cutoff, cutoffBasis), cutoff_basis: cutoffBasis, method, methods: chartMethods,
    pinned: [...pinned], others: [...others], merges: editing ? [] : merges, ungrouped: [...ungrouped],
    substitutions: editing ? {} : substitutions, group_products: view.groupProducts, collapse_singletons: view.collapseSingletons,
    colour_rules: rules,
    attribution: picks.attribution,
  });

  useEffect(() => {
    if (!root || !info) return;
    let cancelled = false;
    request("/api/rows", viewState())
      .then((d) => { if (!cancelled) { setData(d); setError(null); } })
      .catch((e) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [root, amount, method, picks.attribution, cutoff, cutoffBasis, expanded, rules, chartMethods, pinned, others, merges, ungrouped, substitutions, ...TREE_OPTIONS.map((k) => view[k]), info, editing]);
  // The tab's state is kept for the next visit (renaming does not reload the rows)
  useEffect(() => {
    if (!root || !info) return;
    onSave(id, { root, amount, method, cutoff, cutoffBasis, expanded: [...expanded], rules, chartMethods, ...pick(view, TREE_OPTIONS), pinned: [...pinned], others: [...others], merges, ungrouped: [...ungrouped], substitutions, labels,
      layout: info.layout, methodName: info.methods[method]?.name, chartMethodNames: chartMethods.map((k) => info.methods[k]?.name) });
  }, [root, amount, method, cutoff, cutoffBasis, expanded, rules, chartMethods, ...TREE_OPTIONS.map((k) => view[k]), pinned, others, merges, ungrouped, substitutions, labels, info]);
  function startRename(row) {
    if (editing || !labelKey(row)) return;
    // The tree and Sankey views have no inline editor: ask
    if (display !== "list") {
      const name = window.prompt("Rename (empty: original name)", rowNames(row, rowsById, view).main);
      if (name !== null) rename(row, name);
    } else setRenaming(row.id);
  }
  function rename(row, name) {
    setRenaming(null);
    const made = naming.current?.id === row.id ? naming.current : null;
    naming.current = null;
    const original = baseRowNames(row, rowsById, view).main;
    if (made) {
      // The name of a group or merge just made (Esc or empty: its preselected name): it finishes that step
      const final = name?.trim() || original;
      setUndoSteps((steps) => steps.length ? [...steps.slice(0, -1), { ...steps[steps.length - 1],
        change: { label: `${made.kind}: ${final}`, detail: `${made.kind === "Group" ? "A group" : "A merged process"} of this tree, named ${final}` } }] : steps);
    }
    if (name === null) return;
    // A group just made is its rule: the name is the rule's (as the Rules panel and By rule show it), its row id follows
    const rule = made?.kind === "Group" ? manualRuleFor(row) : -1;
    if (rule >= 0 && name.trim() && name.trim() !== original) {
      const parent = ownerOf(row);
      let final = name.trim();
      for (let n = 2; rules.some((r, j) => j !== rule && r.scope === parent && r.name === final); n++) final = `${name.trim()} ${n}`;
      amendStep.current = true;
      setRules(rules.map((r, j) => (j === rule ? { ...r, name: final } : r)));
      setExpanded(new Set([...expanded].map((x) => (x === row.id ? `${parent}/g:${final}` : x))));
      return;
    }
    const key = labelKey(row);
    const next = { ...labels };
    if (!name.trim() || name.trim() === original) delete next[key];
    else next[key] = name.trim();
    if (made && !sameJson(next, labels)) amendStep.current = true;
    setLabels(next);
  }
  // A group or merge just made: its row in rename mode, its name preselected (the List display; the others keep it)
  function nameNew(rowId, kind) {
    if (!rowId || editing || display !== "list") return rowId;
    naming.current = { id: rowId, kind };
    setRenaming(rowId);
    return rowId;
  }

  const rootImpact = data.rows[0]?.impacts[0] || 0;
  const rowsById = useMemo(() => new Map(data.rows.map((r) => [r.id, r])), [data]);
  useEffect(() => {
    namesBefore.current = new Map(data.rows.map((r) => [r.id, rowNames(r, rowsById, view).main]));
  }, [rowsById]);
  useEffect(() => {
    setSelection((sel) => {
      const shown = [...sel].filter((id) => rowsById.has(id));
      return shown.length === sel.size ? sel : new Set(shown);
    });
  }, [rowsById]);
  const selectedRows = [...selection].map((id) => rowsById.get(id)).filter(Boolean);
  const selectedTotals = selectedProcessTotals(rowsById, selection);
  const siblings =selectedRows.length >= 2 && selectedRows.every((r) => ownerOf(r) === ownerOf(selectedRows[0]))
    && !ownerOf(selectedRows[0]).includes("/g:");
  const canGroup = siblings && (selectedRows.every((r) => r.kind === "process") || selectedRows.every((r) => r.kind === "flow"));
  // Groups of processes carry their members' products, so they can be merged too: one
  // group alone (turned into a merged process), or with sibling processes
  const mergeable = (r) => r.kind === "process" || r.kind === "merged" || (r.kind === "group" && r.products);
  const canMerge = (siblings && selectedRows.every(mergeable))
    || (selectedRows.length === 1 && selectedRows[0].kind === "group" && !!selectedRows[0].products);
  const mergeSelected = () => nameNew(mergeRows(selectedRows), "Merge");
  // Merges come before rules, so a merged group's rule no longer claims its members; a
  // manual group of this parent has no use left and is removed
  function mergeRows(rows) {
    const scope = ownerOf(rows[0]);
    const products = [...new Set(rows.flatMap((r) => (r.products || [productOf(r.id)])))];
    // Merging a merged row with more processes replaces its merge
    setMerges([...merges.filter((m) => m.scope !== scope || !m.products.some((p) => products.includes(p))), { scope, products }]);
    const groups = rows.filter((r) => r.kind === "group");
    const manual = new Set(groups.map(manualRuleFor).filter((i) => i >= 0));
    if (manual.size) setRules(rules.filter((_, j) => !manual.has(j)));
    const mergedId = `${scope}/m:${[...products].sort((a, b) => a - b).join("+")}`;
    if (groups.some((g) => g.expanded)) {
      const groupIds = new Set(groups.flatMap((g) => [g.id, `!${g.id}`]));
      setExpanded(new Set([...[...expanded].filter((id) => !groupIds.has(id)), mergedId]));
    }
    setSelection(new Set());
    return mergedId;
  }
  function unmerge(row) {
    setMerges(merges.filter((m) => !(m.scope === ownerOf(row) && m.products.length === row.products.length
      && m.products.every((p) => row.products.includes(p)))));
  }
  // An input supplied by another activity (a saved view). Keyed by the input's row id without
  // the replacement.
  function revertInput(row) {
    const rest = { ...substitutions };
    delete rest[row.replaced];
    setUndo({ message: `Supplier of ${rowNames(row, rowsById, view).main} back to the original.`, undoable: true });
    setSubstitutions(rest);
  }

  function toggle(rows) {
    // Same semantics as View.expand / View.collapse ("!" marks a group collapsed on purpose);
    // several rows for a node of the tree view's cycles mode, shown in several places
    const next = new Set(expanded);
    for (const row of Array.isArray(rows) ? rows : [rows]) {
      if (row.expanded) {
        next.delete(row.id);
        if (row.kind === "group") next.add(`!${row.id}`);
      } else {
        next.delete(`!${row.id}`);
        next.add(row.id);
      }
    }
    setExpanded(next);
  }
  function select(row, additive) {
    // Clicking the only selected row again unselects it (closes the others panel)
    if (!additive && selection.size === 1 && selection.has(row.id)) { setSelection(new Set()); return; }
    const next = new Set(additive ? selection : []);
    additive && selection.has(row.id) ? next.delete(row.id) : next.add(row.id);
    setSelection(next);
    cursor.current = { id: row.id, index: data.rows.indexOf(row) };
    if (!additive) anchor.current = row.id;
  }
  // ``target``: { flow, flows?, activities? } (activities whose exchange of the flow is shown)
  const showFlowInfo = (target, e) => { e.preventDefault(); openInfo({ ...target, x: e.clientX, y: e.clientY }); };
  // The window of a row: a process (or direct emissions: its emitter), a flow, or the
  // members of a bundle (others, merged, group); null when there is nothing to show
  // ``exchange``: a process's exchange (comment, uncertainty) rather than its activity
  function infoTargetOf(row, exchange = false) {
    if (row.kind === "others" || row.kind === "merged" || row.kind === "group") return { bundle: row.id };
    if (row.kind === "flow") return { flow: row.flow.index, activities: (row.emitters || []).map((m) => m.index), exchange };
    return row.meta ? { index: row.meta.index, row, direct: row.kind === "direct", exchange } : null;
  }
  function showInfo(row, e, exchange = false) {
    e.preventDefault();
    // A right-click opens the window of the row's process or flow, as everywhere; its exchange is its (i) (or i)
    const target = infoTargetOf(row, exchange);
    if (target) openInfo({ ...target, x: e.clientX, y: e.clientY });
  }
  // A visible row, or one bundled in an others row (bundle windows follow the rows)
  const findRow = (rowId) => rowsById.get(rowId) || data.rows.flatMap((r) => r.members || []).find((m) => m.id === rowId);
  // Open the tree down to a process found elsewhere (Whole product system panel)
  async function goTo(product, context = {}) {
    try {
      const found = await request("/api/locate", { ...viewState(), product, ...context });
      const target = found.path[found.path.length - 1];
      setUndo({
        message: `Opened the tree at ${target.name} (${target.location}), ${found.path.length - 1} levels down along its largest supply path${found.found ? "" : " — shown as far as merged rows allow"}.`,
      });
      setExpanded(new Set(found.expanded));
      setPinned(new Set(found.pinned));
      setOthers(new Set(found.others));
      setFocus(found.target);
      clearTimeout(focusTimer.current);
      focusTimer.current = setTimeout(() => setFocus(null), 4000);
      setError(null);
    } catch (e) { setError(e.message); }
  }
  function groupSelected() { return nameNew(groupRows(selectedRows), "Group"); }
  // A group of sibling rows. Its name (renamed in place once made, see nameNew): the product name when the processes all
  // deliver one product; else "group N". A default name already in use gets a number.
  function groupRows(members) {
    const parent = ownerOf(members[0]);
    const sameProduct = members.every((r) => r.kind === "process") && members.every((r) => productNameOf(r) === productNameOf(members[0]));
    let name;
    {
      const base = sameProduct ? productNameOf(members[0]) : `group ${rules.filter((r) => r.predicate?.products || r.predicate?.flows).length + 1}`;
      name = base;
      for (let n = 2; rules.some((r) => r.scope === parent && r.name === name); n++) name = `${base} ${n}`;
    }
    const rule = members[0].kind === "flow"
      ? { predicate: { flows: members.map((r) => r.flow.index) }, target: "flows" }
      : { predicate: { products: members.map((r) => productOf(r.id)) } };
    setRules([...rules, { name, ...rule, scope: parent }]);
    setExpanded(new Set([...expanded, `${parent}/g:${name}`]));
    setSelection(new Set());
    return `${parent}/g:${name}`;
  }
  const unpin = (row) => { const next = new Set(pinned); next.delete(row.id); setPinned(next); };
  // Out of others: no longer moved there, and pinned in case it is below the cut-off
  function pin(ids) {
    setOthers(new Set([...others].filter((id) => !ids.includes(id))));
    setPinned(new Set([...pinned, ...ids]));
  }
  function moveToOthers(ids) {
    setOthers(new Set([...others, ...ids]));
    const nextPinned = new Set(pinned);
    ids.forEach((id) => nextPinned.delete(id));
    setPinned(nextPinned);
    setSelection(new Set());
  }
  const movableSelection = selectedRows.filter(movable);
  // The × (move to others) or pin of one of several selected rows is the one of all of them
  const ofSelection = (ids, keep) => (ids.length === 1 && selection.size > 1 && selection.has(ids[0])
    ? movableSelection.filter(keep).map((r) => r.id) : ids);
  const moveSelectedToOthers = (ids) => moveToOthers(ofSelection(ids, (r) => !inOthers(r)));
  const pinSelected = (ids) => pin(ofSelection(ids, inOthers));
  // A bundle that disappeared (all its members shown, unmerged, ungrouped) closes its window
  useEffect(() => {
    const live = (p) => !p.target.bundle || findRow(p.target.bundle);
    stack.keep(live);
  }, [floating, data]);
  const manualRuleFor = (groupRow) => rules.findIndex((r) => r.predicate && !r.disabled && r.scope === ownerOf(groupRow) && `${ownerOf(groupRow)}/g:${r.name}` === groupRow.id);
  // A group that can be ungrouped: one of a rule, or one of "group by product"
  const ungroupable = (groupRow) => !!groupRow.by_product || manualRuleFor(groupRow) >= 0;
  // A group made by a rule that cannot be undone from the row ("group by" rules): it stays while the rule is active
  const groupLocked = (groupRow) => groupRow.kind === "group" && !ungroupable(groupRow);
  function ungroup(groupRow) {
    if (groupRow.by_product) { setUngrouped(new Set([...ungrouped, groupRow.id])); return; }
    const i = manualRuleFor(groupRow);
    if (i >= 0) setRules(rules.filter((_, j) => j !== i));
  }
  // Put an ungrouped "group by product" back: its members are bundled again
  const regroup = (groupId) => setUngrouped(new Set([...ungrouped].filter((id) => id !== groupId)));
  // Turning "group by product" on starts from a clean slate: the groups ungrouped before are grouped again
  const setDisplayView = (next) => { if (next.groupProducts && !view.groupProducts) setUngrouped(new Set()); setView(next); };
  // Saved views store names (method, process) as well as positions: node ids are
  // positions in the model, valid only for the model the view was saved from.
  // Version 2: ``cutoff`` is a fraction, as in the API (the page shows a percentage; version 1 stored it)
  function viewFile() {
    return {
      format: "lca_viewer view", version: 2,
      model: { title: info.title, activities: info.activities },
      root, amount, method: info.methods[method].name, chartMethods: chartMethods.map((k) => info.methods[k].name),
      cutoff: +cutoffValue(cutoff, cutoffBasis).toFixed(8), cutoffBasis, expanded: [...expanded], rules, pinned: [...pinned], others: [...others], merges, ungrouped: [...ungrouped], substitutions, labels,
      display: { ...pick(view, Object.keys(DEFAULT_VIEW)), recipe: view.recipe },
    };
  }
  function exportView() {
    const name = root ? `${root.name}-${root.location}`.replace(/[^\w.-]+/g, "_").slice(0, 60) : "view";
    download(`lca-view-${name}.json`, JSON.stringify(viewFile(), null, 2), "application/json");
  }
  async function copyView() {
    try { await navigator.clipboard.writeText(JSON.stringify(viewFile(), null, 2)); setUndo({ message: "View copied to the clipboard as JSON." }); }
    catch { setError("The browser did not allow copying to the clipboard."); }
  }
  // The settings of a first start (the view of this tab, and the method, the rules and the names of the workspace)
  function loadDefaults() {
    setView({ ...defaultView(), recipe: { ...DEFAULT_RECIPE } });
    setDisplay(defaultStart().display);
    setCutoff(defaultStart().cutoff);
    setCutoffBasis(defaultStart().cutoffBasis);
    picks.resetDefaults();
    setUndo({ message: "Default settings loaded." });
  }
  async function loadView(file) {
    try {
      const saved = JSON.parse(await file.text());
      if (!saved.root || !Array.isArray(saved.expanded)) throw new Error("This file is not a saved view.");
      // Same process at the same position: everything applies; otherwise find it by name
      const found = await locateRoot(saved.root);
      if (!found) throw new Error(`${saved.root.name} (${saved.root.location}) is not in this database.`);
      const { target, same: sameModel } = found;
      // The method, the models shown together and the rules of the file are the workspace's now (the rules as a set of their own)
      {
        const named = (names) => (names || []).map((n) => methodNamed(info, n)).filter((i) => i >= 0);
        if (saved.method && methodNamed(info, saved.method) >= 0) picks.setMethod(methodNamed(info, saved.method));
        if (saved.chartMethods && named(saved.chartMethods).length) picks.setChartMethods(named(saved.chartMethods));
        const shared = (saved.rules || []).filter((r) => r.scope === "*");
        if (shared.length && !sameJson(shared, picks.rules)) picks.loadSet(file.name.replace(/\.json$/i, "").replace(/^lca-view-/, ""), shared);
      }
      setUndo({
        message: `View loaded from ${file.name}: its settings, rules and methods${sameModel ? "" : " — saved from another model: expansions, pins, moved rows, merges and names were not restored"}.`,
      });
      setRoot(target);
      setAmount(saved.amount ?? 1);
      // A share is saved as a fraction (version 2), "top n" as its count
      setCutoff(saved.cutoff === undefined ? DEFAULT_CUTOFF : saved.cutoffBasis === "top" || saved.version < 2 ? saved.cutoff : +(saved.cutoff * 100).toFixed(6));
      setCutoffBasis(saved.cutoffBasis || "parent");
      setOwnRules(sameModel ? (saved.rules || []).filter((r) => r.scope !== "*") : []);
      setExpanded(new Set(sameModel ? saved.expanded : [String(target.index)]));
      setPinned(new Set(sameModel ? saved.pinned || [] : []));
      setOthers(new Set(sameModel ? saved.others || [] : []));
      setMerges(sameModel ? saved.merges || [] : []);
      setUngrouped(new Set(sameModel ? saved.ungrouped || [] : []));
      setSubstitutions(sameModel ? saved.substitutions || {} : {});
      setLabels(sameModel ? saved.labels || {} : {});
      if (saved.display) {
        // Views saved before the columns menu have a Comments switch
        const { comments, ...display } = saved.display;
        setView(oneGrouping(withOrganize({ ...defaultView(), recipe: display.recipe || view.recipe, ...pick(display, Object.keys(DEFAULT_VIEW)),
          ...(!display.columns && comments ? { columns: [...DEFAULT_COLUMNS, "comment"] } : {}) }, display)));
      }
      setSelection(new Set());
      setError(null);
    } catch (e) {
      setError(`Could not load the view: ${e.message}`);
    }
  }

  // Enter or a double-click on a row of the tree (Ctrl/⌘: in a new tab): a process becomes the process of the tab, a flow
  // opens in a flow tab (a process tab cannot show it); a bundle has nothing to use. True when it was used
  function useRow(row, inTab = false) {
    if (row.kind === "process" && row.meta) {
      if (inTab) onOpenTab(id, row.meta);
      else if (row.meta.index !== root?.index) { closeInfo(); selectRoot(row.meta); }
      return true;
    }
    if (row.kind === "flow" && row.flow && tabUse) { tabUse.flow({ flow: row.flow.index }, inTab); return true; }
    return false;
  }
  // Keys on the selected row (see docs/ui.md); returns true when the key was used
  function onTreeKey(e) {
    const rows = data.rows;
    if (visible && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z") return undoLast();
    const inTab = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === "Enter";  // the process in a new tab
    if (!visible || !rows.length || ((e.ctrlKey || e.metaKey) && !inTab) || e.altKey) return false;
    const typed = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    // The tree view with the root on top: ←/→ go across the processes (the siblings), and ↑/↓ collapse/expand (↓ goes
    // on to the first child, ↑ to the parent). They are handled as the keys of the list, which expands with → and
    // collapses with ←, and moves with ↓/↑.
    const vertical = display === "graph" && orientation === "vertical";
    const across = vertical && (typed === "ArrowLeft" || typed === "ArrowRight");
    const key = !vertical ? typed
      : across ? (typed === "ArrowRight" ? "ArrowDown" : "ArrowUp")
        : typed === "ArrowDown" ? "ArrowRight" : typed === "ArrowUp" ? "ArrowLeft" : typed;
    // t: a new tab like this one; w: close this tab (the tabs of the workspace, not the windows')
    if ((key === "t" || key === "w") && !e.shiftKey) {
      if (key === "t") onNewTab(id); else onCloseTab(id);
      return true;
    }
    const found = rows.findIndex((r) => r.id === cursor.current.id);
    const row = rows[found >= 0 ? found : Math.min(cursor.current.index, rows.length - 1)];
    const moveTo = (r) => {
      cursor.current = { id: r.id, index: rows.indexOf(r) };
      anchor.current = r.id;
      setSelection(new Set([r.id]));
      closeInfo();
    };
    // After g / m the new group or merged row is selected, so that the same key undoes it
    const selectNew = (rowId) => {
      cursor.current = { id: rowId, index: found };
      anchor.current = rowId;
      setSelection(new Set([rowId]));
    };
    if (key === "Escape") {
      if (infoTarget || !selection.size) return false;  // windows close themselves
      setSelection(new Set());
      return true;
    }
    // Nothing selected yet (or the row is gone): the arrows start from the last position
    if (found < 0 || !selection.size) {
      if (!key.startsWith("Arrow")) return false;
      moveTo(row);
      return true;
    }
    if ((key === "ArrowDown" || key === "ArrowUp") && e.shiftKey) {
      // Extend over siblings only: what Group and Merge act on
      const siblings = rows.filter((r) => r.parent === row.parent);
      const next = siblings[siblings.indexOf(row) + (key === "ArrowDown" ? 1 : -1)];
      if (!next) return true;
      const start = siblings.findIndex((r) => r.id === anchor.current);
      const from = start >= 0 ? start : siblings.indexOf(row);
      const to = siblings.indexOf(next);
      setSelection(new Set(siblings.slice(Math.min(from, to), Math.max(from, to) + 1).map((r) => r.id)));
      if (start < 0) anchor.current = row.id;
      cursor.current = { id: next.id, index: rows.indexOf(next) };
      return true;
    }
    switch (key) {
      case "ArrowDown":
      case "ArrowUp": {
        const next = across
          ? (() => { const siblings = rows.filter((r) => r.parent === row.parent); return siblings[siblings.indexOf(row) + (key === "ArrowDown" ? 1 : -1)]; })()
          : rows[found + (key === "ArrowDown" ? 1 : -1)];
        if (next) moveTo(next);
        else if (key === "ArrowUp") {  // above the top row: the panel selection (Process, Used by…)
          setSelection(new Set());
          treeSection.current?.closest(".docked-window")?.querySelector(".panel-bar button.active")?.focus();
        }
        return true;
      }
      case "ArrowRight":
        // Expand; if already open, go to the first child
        if (row.expandable && !row.expanded) toggle(row);
        else if (rows[found + 1]?.parent === row.id) moveTo(rows[found + 1]);
        return true;
      case "ArrowLeft":
        // Collapse; if already closed, go to the parent
        if (row.expandable && row.expanded) toggle(row);
        else if (rowsById.has(row.parent)) moveTo(rowsById.get(row.parent));
        return true;
      case " ":
      case "i": {
        // Space: the row's window (the activity); i: its exchange (info: comment, uncertainty)
        if (infoTarget) { closeInfo(); return true; }
        const el = treeSection.current?.querySelector(`[data-id="${CSS.escape(row.id)}"]`)?.getBoundingClientRect();
        showInfo(row, { preventDefault() {}, clientX: el ? el.left + 40 : 200, clientY: el ? el.bottom : 200 }, key === "i");
        return true;
      }
      case "o":
        // Inside an expanded others row, o pins (takes out of others) instead
        if (movableSelection.length && movableSelection.every(inOthers)) pin(movableSelection.map((r) => r.id));
        else if (movableSelection.length) { followCursor.current = true; moveToOthers(movableSelection.filter((r) => !inOthers(r)).map((r) => r.id)); }
        return true;
      case "m":
        if (editing) return true;
        followCursor.current = true;
        if (selectedRows.length === 1 && row.kind === "merged") unmerge(row);
        else if (canMerge) selectNew(mergeSelected());
        else followCursor.current = false;
        return true;
      case "r":
        if (!editing && selectedRows.length === 1) startRename(row);
        return true;
      case "e":
        // Edit mode: the form of the process (its exchanges, products, documentation)
        if (!editing || selectedRows.length !== 1 || row.kind !== "process" || !row.meta) return false;
        editor.openForm({ edit: { database: row.meta.database, code: row.meta.code } });
        return true;
      case "Enter":
        // The process becomes the process of the tab (a flow opens in a flow tab); with Ctrl/⌘ in a new tab instead
        if (selectedRows.length !== 1) return false;
        return useRow(row, inTab);
      case "g":
        followCursor.current = true;
        if (selectedRows.length === 1 && row.kind === "group" && ungroupable(row)) ungroup(row);
        else if (selectedRows.length === 1 && row.kind === "process") {
          // One process: its product group back if it was ungrouped; else its same-named siblings grouped
          const same = rows.filter((r) => r.kind === "process" && r.parent === row.parent && productNameOf(r) === productNameOf(row));
          if (row.regroup) regroup(row.regroup);
          else if (same.length > 1) selectNew(groupRows(same));
          else followCursor.current = false;
        }
        else if (canGroup) selectNew(groupSelected());
        else followCursor.current = false;
        return true;
      default:
        return false;
    }
  }
  const treeKey = useRef(onTreeKey);
  treeKey.current = onTreeKey;
  useEffect(() => {
    const onKey = (e) => {
      // Another floating window that has the focus has its own keys; so has a row of a panel of this window (the
      // window's keys, ``dockedKeys``), floating or docked
      const own = box.current?.contains(e.target);
      if (keyboardOwner !== id || e.target.closest?.("input, textarea, select, [contenteditable], .window > .window-header, .window > .panel-bar, .window > .info-body")
        || (!own && e.target.closest?.(".floating-window"))) return;
      // A tree button clicked last (▸, a chip) would also react to Space
      if (document.activeElement?.tagName === "BUTTON" && treeSection.current?.contains(document.activeElement)) document.activeElement.blur();
      if (treeKey.current(e)) e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [id]);
  useEffect(() => {
    if (!followCursor.current || !data.rows.length) return;
    followCursor.current = false;
    const row = rowsById.get(cursor.current.id) || data.rows[Math.min(cursor.current.index, data.rows.length - 1)];
    cursor.current = { id: row.id, index: data.rows.indexOf(row) };
    anchor.current = row.id;
    setSelection(new Set([row.id]));
  }, [data]);
  // Keep the row moved to in view (list display)
  useEffect(() => {
    const el = cursor.current.id && treeSection.current?.querySelector(`.tree [data-id="${CSS.escape(cursor.current.id)}"]`);
    if (el && selection.has(cursor.current.id)) el.scrollIntoView({ block: "nearest" });
  }, [selection, data]);

  const methodInfo = info.methods[method];
  // A double-click (Enter) on a row of its lists and windows: a process becomes the process of the tab; a flow or a
  // model opens in a new tab (a process tab cannot show it), with this tab's process as the flow's scope
  const tabUse = {
    process: (index, inTab) => activityOf(index, method).then((found) => {
      closeInfo();
      if (inTab) onOpenTab(id, found);
      else if (found.index !== root?.index) selectRoot(found);
    }).catch((e) => setError(e.message)),
    flow: (target) => {
      closeInfo();
      onOpenTab(id, { ...target, scope: root ? { index: root.index, name: root.name, location: root.location, amount } : null });
    },
    model: (m) => { closeInfo(); onOpenTab(id, { model: { method: m } }); },
  };
  // The members of an others, merged or group row: a tool window of this tree (the objects are the workspace's windows)
  function renderWindow(p) {
    const t = p.target;
    const bundle = t.bundle ? findRow(t.bundle) : null;
    const follow = (next) => openInfo({ ...next, x: (t.x ?? 200) + 40, y: (t.y ?? 140) + 40 });
    const common = { key: p.key, target: t, win: stack.win(p), onClose: () => closeInfo(p.key), onBack: stack.back(p) };
    if (bundle?.kind === "others") return html`<${MembersWindow} ...${common} row=${bundle} rows=${data.rows} rootImpact=${rootImpact}
        cutoff=${cutoff} cutoffBasis=${cutoffBasis} pinned=${pinned} setPinned=${setPinned} others=${others} setOthers=${setOthers} view=${view}
        onMember=${(r) => { const next = infoTargetOf(r); if (next) follow(next); }} />`;
    if (bundle?.parts) return html`<${MembersWindow} ...${common} row=${bundle} methodInfo=${methodInfo} rootImpact=${rootImpact}
        actions=${bundle.kind === "merged"
          ? !editing && html`<button onClick=${() => unmerge(bundle)} title="Split back into the original processes">Unmerge</button>`
          : html`
            ${bundle.products && !editing && html`<button onClick=${() => mergeRows([bundle])} title="Merge into one process whose inventory is the union of the members'">Merge</button>`}
            ${ungroupable(bundle) && html`<button onClick=${() => ungroup(bundle)}>Ungroup</button>`}
            ${groupLocked(bundle) && html`<button disabled title=${GROUP_LOCKED}>Ungroup</button>`}`}
        onMember=${(part) => follow(part.flow !== undefined
          ? { flow: part.flow, activities: (bundle.emitters || []).map((m) => m.index) }
          : { index: part.index, row: null, parents: suppliedTo(bundle, rowsById) })} />`;
    return null;
  }
  // The options of the view: in their window (View)
  const cutoffBare = html`
    <label><${NumberInput} class="cutoff" value=${cutoff} min=${cutoffBasis === "top" ? 1 : 0} max=${cutoffBasis === "top" ? undefined : 100}
      step=${cutoffBasis === "top" ? 1 : 0.5} onValue=${(v) => changeCutoff(v)} aria-label="Cut-off"
      title="Changing the cut-off resets pinned rows and rows moved to others" /> ${CUTOFF_MODES[cutoffBasis].unit}</label>
    <select class="cutoff-mode" aria-label="Cut-off mode" value=${cutoffBasis} title=${CUTOFF_MODES[cutoffBasis].hint}
      onChange=${(e) => changeCutoffMode(e.target.value)}>
      ${Object.entries(CUTOFF_MODES).map(([key, mode]) => html`<option value=${key} title=${mode.hint}>${mode.label}</option>`)}
    </select>`;
  // The breadcrumb: the process the steps start from, then the steps of the tree; those undone are ahead (greyed)
  const start = undoSteps[0]?.edits.root || root;
  const crumbs = root ? [
    { label: start.index === root.index && data.rows[0] ? rowNames(data.rows[0], rowsById, view).main : start.name,
      detail: `${start.name} (${start.location}): the tree as it started`, target: 0 },
    ...undoSteps.map((s, i) => s.change && { ...s.change, target: i + 1 }),
    ...[...redoSteps].reverse().map((r, j) => r.change && { ...r.change, target: undoSteps.length + j + 1, ahead: true }),
  ].filter(Boolean) : [];
  const shownAt = Math.max(...crumbs.filter((c) => c.target <= undoSteps.length).map((c) => c.target), 0);

  const viewBar = html`<${ViewBar} view=${view} setView=${setDisplayView} fields=${info.group_by_fields}
    legend=${colorLegend(allData.rows, view)} onPick=${picks.pickColor} onColours=${picks.showColours} />`;
  // The options of the view, in a window of their own (the button of the tab's row in the Tabs panel, key v)
  const viewOptionsActions = html`
    <button class="icon-plain" disabled=${!root} onClick=${resetView} aria-label="Reset the view" title="Reset: the process alone, undoable"><${ResetIcon} /></button>
    <${SaveMenu} icon disabled=${!root} onSave=${exportView} onLoad=${loadView} onCopy=${copyView} onDefaults=${loadDefaults} />`;
  const viewOptions = html`
    <div class="view-options">
      <div class="view-group" role="group" aria-label="Display">
        <span class="view-group-label">Display</span>
        <span class="segmented">
          ${[["list", "List", "Table"], ["graph", "Graph", "Boxes"], ["sankey", "Sankey", "Bands"]].map(([k, label, hint]) => html`
            <button class=${display === k ? "primary" : ""} title=${hint} onClick=${() => setDisplay(k)}>${label}</button>`)}
        </span>
      </div>
      <div class="view-group" role="group" aria-label="Cut-off">
        <span class="view-group-label">Cut-off</span>
        ${cutoffBare}
      </div>
      ${viewBar}
    </div>`;
  // The tree, the first panel of the process of the tab (its window's panels are the others)
  const treeNode = html`
    <section class="tree-section" ref=${treeSection} onMouseDown=${() => { setKeyboardOwner(id); }}>
          ${undo && html`<${Notice} place="tree" message=${undo.message} action=${undo.undoable ? "Undo" : null}
            onAction=${() => { setUndo(null); undoLast(); }} onDismiss=${() => setUndo(null)} />`}
          ${error && html`<div class="error">${error}</div>`}
          ${display === "list"
            ? html`<${Tree} rows=${data.rows} rootImpact=${rootImpact} shareBasis=${shareBasisOf(cutoffBasis)} selection=${selection} onToggle=${toggle} onSelect=${select}
                renaming=${renaming} onStartRename=${startRename} onRename=${rename}
                onUngroup=${ungroup} onRegroup=${regroup} ungroupable=${ungroupable} groupLocked=${groupLocked} onMergeGroup=${(r) => mergeRows([r])} onUnpin=${unpin} onPin=${pinSelected} onMoveToOthers=${moveSelectedToOthers} onInfo=${showInfo} onUse=${useRow} onUnmerge=${unmerge} onRevert=${revertInput} view=${view} focus=${focus}
                onColumns=${(columns) => setView({ ...view, columns })} />`
            : html`<${GraphDisplay} rows=${data.rows} rootImpact=${rootImpact} shareBasis=${shareBasisOf(cutoffBasis)} selection=${selection} onToggle=${toggle} onSelect=${select}
                onUngroup=${ungroup} onRegroup=${regroup} ungroupable=${ungroupable} groupLocked=${groupLocked} onMergeGroup=${(r) => mergeRows([r])} onUnpin=${unpin} onPin=${pinSelected} onMoveToOthers=${moveSelectedToOthers} onInfo=${showInfo} onUse=${useRow} onUnmerge=${unmerge} view=${view}
                orientation=${orientation} setOrientation=${setOrientation} cycles=${cycles} setCycles=${setCycles} sankey=${display === "sankey"} focus=${focus} />`}
          ${selection.size > 1 && html`
            <div class="selection-bar">
              <span>${selection.size} selected · o or × moves them to others</span>
              <button disabled=${!canGroup} onClick=${groupSelected}
                title="Bundle the selected sibling rows under one row; expanding it shows them">Group</button>
              ${!editing && html`<button disabled=${!canMerge} onClick=${mergeSelected}
                title="Combine the selected sibling processes (or the processes of a selected group) into one process: inventories added, common inputs summed">Merge</button>`}
              <button onClick=${() => setSelection(new Set())} aria-label="Clear selection">×</button>
            </div>`}
          <div class="toolbar"><span class="hint">
            ${root ? `Total: ${fmt(rootImpact)} ${methodInfo.unit}` : ""}
          </span>
            ${crumbs.length > 1 && html`<${Breadcrumb} crumbs=${crumbs} at=${shownAt} onGo=${(c) => { setUndo(null); travel(c.target); }} />`}
            ${selectedTotals.count > 0 && html`
              <span class="spacer"></span>
              <span class="hint selected-total" title="Selected processes, merged processes and groups of processes: a row inside another selected one is not counted again">
                Selected (${selectedTotals.count} ${selectedTotals.count === 1 ? "process" : "processes"}): ${selectedTotals.amounts} · impact ${fmt(selectedTotals.impact)} ${methodInfo.unit}
              </span>`}
            ${allData.rows.length > 0 && html`
              <span class="spacer"></span>
              <${TreeExport} data=${allData} info=${info} method=${method} view=${view} />`}
          </div>
        </section>`;
  // What the docked process window of the tab has more than a floating one (``treePanels`` of ProcessWindow; the tree's export is at the foot of its
  // Explore panel, above): the multi indicator chart and table in Characterisation, and the Impacts panel (what
  // the right sidebar of View mode held: the process, flow, uncharacterised and rules contributions of the tab's process
  // and amount)
  const openProcessInfo = (index, x, y) => openInfo({ index, row: null, x, y });
  const contributionPanel = root && {
    chart: () => html`<${ProcessContributions} info=${info} root=${root} amount=${amount} method=${method} onInfo=${openProcessInfo} />`,
    flows: () => html`<${FlowContribution} info=${info} root=${root} amount=${amount} method=${method}
      onLocate=${goTo} onInfo=${openProcessInfo} onFlowInfo=${showFlowInfo} rules=${rules} setRules=${setRules} />`,
    missing: () => html`<${UncharacterisedPanel} info=${info} root=${root} amount=${amount} method=${method}
      chartMethods=${chartMethods} onFlowInfo=${showFlowInfo} />`,
    global: () => html`<${GlobalPanel} info=${info} root=${root} amount=${amount} method=${method} rules=${rules} view=${view}
      rule=${picks.attribution} setRule=${picks.setAttribution} onLocate=${goTo} onInfo=${openProcessInfo} />`,
  }[contributionTab];
  const treePanels = {
    characterisation: html`<${MultiIndicator} key=${editing ? "edit" : "view"} data=${allData} info=${info} chartMethods=${chartMethods}
      view=${view} onPickMethods=${() => picks.show("methods")} />`,
    contributionTab,
    contribution: root && ((characterisation, count) => html`<${ImpactsPanels} tab=${contributionTab} setTab=${setContributionTab}
      counts=${{ characterisation: count }} panel=${contributionPanel ? contributionPanel() : characterisation} />`),
  };
  return html`
    <${TabUseContext.Provider} value=${tabUse}>
    <div class="fu-view" ref=${box} style=${{ display: visible ? "" : "none" }}>
      ${root
        ? html`<${ProcessWindow} docked=${!float} active=${visible} tree=${treeNode} target=${{ index: root.index, row: null, ...(float ? float.target : {}) }}
            win=${float ? float.win : {}} model=${info} onDock=${float ? float.onDock : undefined}
            method=${method} methodInfo=${methodInfo} rootImpact=${rootImpact} rowsById=${rowsById} onClose=${float ? float.onClose : () => {}} onBack=${float ? float.onBack : null}
            onUseAsRoot=${float ? float.useInTab : selectRoot} onOpenTab=${(r, place) => onOpenTab(id, r, place)} root=${root} amount=${amount}
            onFollow=${(next) => openInfo(next)} onGoTo=${(index) => goTo(index)}
            onDown=${() => {  // ↓ on the panel selection: back to the tree, on its top row
              setKeyboardOwner(id);
              document.activeElement?.blur();
              const top = data.rows[0];
              if (top) { cursor.current = { id: top.id, index: 0 }; anchor.current = top.id; setSelection(new Set([top.id])); }
            }} treePanels=${treePanels} />`
        : !float && treeNode}
      ${floating.length > 0 && html`<${PagePortal}>${floating.map(renderWindow)}<//>`}
      ${optionsWindow && html`<${PagePortal}>
        <${ViewOptionsWindow} target=${optionsWindow} title=${root ? `${root.name} (${root.location})` : "No process yet"}
          win=${{ rect: optionsWindow.rect, pinned: optionsWindow.pinned,
            onPin: () => setOptionsWindow((p) => p && { ...p, pinned: !p.pinned }), onRect: (rect) => setOptionsWindow((p) => p && { ...p, rect }) }}
          actions=${viewOptionsActions} onClose=${() => setOptionsWindow(null)}>${viewOptions}<//>
      <//>`}
      <${Portal} slot=${`groups-${id}`}>
        <${GroupPanel} info=${info} rules=${rules} setRules=${setRules} view=${view} setView=${setView}
          selectedRow=${selectedRows.length === 1 ? selectedRows[0] : null}
          shared=${{ set: picks.set }} extras=${ruleExtras(picks)} />
      <//>
    </div>
    <//>`;
}

// The name of a step of the tree (the breadcrumb): what changed from ``a`` to ``b`` (the states of ``edits``), as
// { label, detail }; null when it is no change of the tree (the impact model, a view option). ``names``: the rows' names
// before the change (row id → name). Several changes at once (a cut-off resets pins): the first of this list names it.
function describeEdit(a, b, names = new Map()) {
  const added = (x, y) => y.filter((v) => !x.some((w) => sameJson(v, w)));
  const rows = (ids) => {
    const known = ids.map((id) => names.get(id)).filter(Boolean);
    return known.length ? known.slice(0, 3).join(", ") + (ids.length > 3 ? `, … (${ids.length})` : "") : plural(ids.length, "row");
  };
  if (a.root?.index !== b.root?.index) return { label: `Process: ${b.root.name}`, detail: `${b.root.name} (${b.root.location})` };
  if (a.amount !== b.amount) return { label: `Amount: ${fmt(b.amount)}`, detail: `The amount of the process: ${fmt(b.amount)}` };
  if (a.cutoff !== b.cutoff || a.cutoffBasis !== b.cutoffBasis) {
    const mode = CUTOFF_MODES[b.cutoffBasis] || {};
    return { label: `Cut-off ${b.cutoff} ${mode.unit || ""}`.trim(), detail: `Cut-off: ${b.cutoff} ${mode.unit || ""} ${mode.label || ""}`.trim() };
  }
  const merged = added(a.merges, b.merges), unmerged = added(b.merges, a.merges);
  if (merged.length) return { label: `Merge (${merged[0].products.length})`, detail: `${plural(merged[0].products.length, "process", "processes")} merged into one` };
  if (unmerged.length) return { label: "Unmerge", detail: `${plural(unmerged[0].products.length, "process", "processes")} split back` };
  const ruleOn = added(a.rules, b.rules), ruleOff = added(b.rules, a.rules);
  if (ruleOn.length) {
    const r = ruleOn[0], row = r.scope && r.scope !== "*";
    return { label: `${row ? "Group" : "Rule"}: ${r.name}`, detail: row ? `${r.name}: a group of this tree` : `${r.name}: a rule of the rule set` };
  }
  if (ruleOff.length) return { label: `Ungroup: ${ruleOff[0].name}`, detail: `${ruleOff[0].name} removed` };
  const toOthers = b.others.filter((id) => !a.others.includes(id)), back = a.others.filter((id) => !b.others.includes(id));
  if (toOthers.length) return { label: `Others: ${plural(toOthers.length, "row")}`, detail: `Moved to others: ${rows(toOthers)}` };
  const pins = b.pinned.filter((id) => !a.pinned.includes(id)), unpins = a.pinned.filter((id) => !b.pinned.includes(id));
  if (back.length || pins.length) return { label: `Pin: ${plural((pins.length ? pins : back).length, "row")}`, detail: `Shown again: ${rows(pins.length ? pins : back)}` };
  if (unpins.length) return { label: `Unpin: ${plural(unpins.length, "row")}`, detail: `Unpinned: ${rows(unpins)}` };
  if (a.ungrouped.length !== b.ungrouped.length) return { label: b.ungrouped.length > a.ungrouped.length ? "Ungroup product" : "Regroup product", detail: "A group of group by product" };
  if (!!a.view.groupProducts !== !!b.view.groupProducts) return { label: `Group by product ${b.view.groupProducts ? "on" : "off"}`, detail: "A view option of the tree" };
  if (!sameJson(a.substitutions, b.substitutions)) {
    const more = Object.keys(b.substitutions).length >= Object.keys(a.substitutions).length;
    return { label: more ? "Replaced input" : "Input restored", detail: more ? "An input supplied by another process" : "An input back to its original supplier" };
  }
  if (!sameJson(a.labels, b.labels)) {
    const key = Object.keys({ ...a.labels, ...b.labels }).find((k) => a.labels[k] !== b.labels[k]);
    return b.labels[key] ? { label: `Rename: ${b.labels[key]}`, detail: `Renamed ${a.labels[key] || "a row"} to ${b.labels[key]}` }
      : { label: "Original name", detail: `${a.labels[key]}: back to its original name` };
  }
  return null;
}
