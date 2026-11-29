// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The process window (glossary 1.3): its panels; `ProcessRow`.
import { Fragment } from "preact";
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { exchangesStamp, request, serverRequest } from "./api.js";
import { count, fmt, fmtAmount, pct, truncate, unit, unitWithQuantity } from "./format.js";
import { dragProcess, EditorContext, PicksContext, TabUseContext } from "./state.js";
import { methodLabel, processTitle } from "./names.js";
import { rowAmount } from "./rows.js";
import { EmptyState } from "./overlays.js";
import { Fold, PanelBar } from "./controls.js";
import { dblUse, listCell, ListColumnsContext, ListView, NameCell, rowHint } from "./list.js";
import { Window, windowKeys } from "./windows.js";
import { datasetUrl, Editable, patchExchange, patchSupplier, quickEdit } from "./edit.js";
import { ExchangeMeta, hasExchangeMeta, NO_ROWS, ProcessExchanges, suppliedTo } from "./exchanges.js";
import { relative } from "./compare.js";

export {
  ProcessWindow
};

// A process in a list of a window (used by, alternatives: ``ListView``'s ``renderRow``): a row like those of the main
// list, which expands. ↑/↓ move between the rows (``windowKeys``), → expands it (or goes to its first child), ← collapses
// it (or goes to the row above it), Space, a right-click or its name opens its window, i or its (i) the exchange it
// stands for, Enter makes it the process.
// ``item``: { index, name, reference_product, location, … }; ``above``: the item it hangs from (the window's process
// for a top row); ``ancestors``: indexes above it (a process already there is a loop: shown, not expanded).
// ``panel``: { columns: the list's (the cells after the name: ``listCell(column, item, above, depth)``; those its list
// shows, ``ListColumnsContext``), label(item),
// chip?(item, depth), rowClass?(item, depth), load(item, above): Promise of { items, more } (its children, none: it does
// not expand), onOpen(item): right-click, Space, onExchange(item, above): the exchange it stands for (none: no (i)),
// onUse(item, inTab): double-click, Enter (it expands with its ▸ or →), empty }
function ProcessRow({ item, above, depth, ancestors, panel }) {
  const columns = useContext(ListColumnsContext) || panel.columns;  // the columns its list shows
  const [open, setOpen] = useState(false);
  const [kids, setKids] = useState(null);
  const loop = ancestors.includes(item.index);
  const expandable = !loop && !!panel.load;
  useEffect(() => {
    if (!open || kids || !expandable) return;
    panel.load(item, above).then(setKids).catch(() => setKids({ items: [], more: 0 }));
  }, [open]);
  const exchange = panel.onExchange && !(depth === 0 && !above);
  const keys = (e) => {
    const inTab = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter";  // Ctrl/⌘+Enter: in a new tab
    if ((e.ctrlKey || e.metaKey || e.altKey) && !inTab) return;
    const row = e.currentTarget;
    const used = () => { e.preventDefault(); e.stopPropagation(); };
    const rows = () => [...row.closest(".info-body").querySelectorAll("[data-nav]")];
    const go = (to) => { to?.focus({ preventScroll: true }); to?.scrollIntoView({ block: "nearest" }); };
    if (e.key === " ") { used(); panel.onOpen(item); }
    else if (e.key === "i") { used(); if (exchange) panel.onExchange(item, above); }
    else if (e.key === "Enter") { used(); panel.onUse(item, inTab); }
    else if (e.key === "ArrowRight" && expandable) {
      if (!open) { used(); setOpen(true); return; }
      const all = rows();
      const next = all[all.indexOf(row) + 1];
      if (next && Number(next.dataset.depth) > depth) { used(); go(next); }
    } else if (e.key === "ArrowLeft") {
      if (open) { used(); setOpen(false); }
      else if (depth > 0) {
        used();
        const all = rows();
        go(all.slice(0, all.indexOf(row)).reverse().find((r) => Number(r.dataset.depth) === depth - 1));
      }
    }
  };
  const span = columns.length;
  return html`<${Fragment}>
    <tr class=${`exchange ${panel.rowClass?.(item, depth) || ""}`} data-nav data-depth=${depth} tabindex="-1" ...${dragProcess(item.index)} onKeyDown=${keys}
        ...${dblUse(panel.onUse && ((inTab) => panel.onUse(item, inTab)))}
        onContextMenu=${(e) => { e.preventDefault(); e.stopPropagation(); panel.onOpen(item, e); }}>
      <${NameCell} depth=${depth} title=${`${item.reference_product ?? ""} | ${item.name} | ${item.location}`} content=${panel.label(item)}
        hint=${rowHint(true, !!panel.onUse)}
        chip=${html`<span class="loc-chip">${item.location}</span>${panel.chip?.(item, depth) || ""}`}
        toggle=${loop
          ? html`<span class="toggle muted" title="Already above this process: a loop">↺</span>`
          : expandable
            ? html`<button class="toggle" aria-label=${open ? "Collapse" : "Expand"} onClick=${(e) => { e.stopPropagation(); setOpen(!open); }}>${open ? "▾" : "▸"}</button>`
            : html`<span class="toggle"></span>`}
        onInfo=${exchange ? (e) => panel.onExchange(item, above, e) : null} />
      ${columns.slice(1).map((c) => listCell(c, item, above, depth))}
    </tr>
    ${open && !kids && html`<tr><td colspan=${span} class="muted">…</td></tr>`}
    ${open && kids && kids.items.length === 0 && html`<tr><td colspan=${span} class="muted">${panel.empty || "Nothing below it."}</td></tr>`}
    ${open && kids && kids.items.map((c, i) => html`
      <${ProcessRow} key=${`${c.index}-${i}`} item=${c} above=${item} depth=${depth + 1} ancestors=${[...ancestors, item.index]} panel=${panel} />`)}
    ${open && kids && kids.more > 0 && html`
      <tr class="more"><td colspan=${span} class="muted">+ ${kids.more} more</td></tr>`}
  <//>`;
}

// ---------------------------------------------------------------- activity info window (right click)
const DETAIL_SECTIONS = [
  ["comment", "Description"], ["product_information", "Product"],
  ["included_activities_start", "Starts with"], ["included_activities_end", "Ends with"],
];

// Two windows of a process: the **process window** (Space, right-click: its tree, exchanges, impacts, users,
// alternatives, information) and the **exchange window** of a tree row (i, (i): the amount in this tree and the comment
// and uncertainty of the input, ``target.exchange``). ``onFollow(target)`` opens another in place. ``target.parents``:
// for a process opened from a members window (no row of its own), the processes it is an input of, for its exchange.
// ``docked``: the process window of a process tab (``TabTree``), the same panels with the tab's own: the tree (``tree``)
// is its first panel, *Explore*; ``active``: the tab is the one shown (a hidden tab loads nothing); ``treePanels``: what
// the tab's tree adds: { characterisation: the multi indicator chart and table under the totals, contribution(node,
// label): the Impacts panel, its first sub-panel *Multi indicator* the window's own (``node``), contributionTab: the
// sub-panel shown }; ``onDown``: ↓ on the panel bar while *Explore* is shown (into the tree); ``explore``: a count that
// shows *Explore* each time it changes (the tab's view options strip asked for: key v, the Tabs panel).
function ProcessWindow({ target, win, model, method, methodInfo, rootImpact, rowsById = NO_ROWS, onClose, onUseAsRoot, onOpenTab, root, amount, onFollow, onGoTo, onBack, docked, active, tree, onDown, treePanels, onDock, explore }) {
  // ``tree``: the window of a process with its tree (a tab, or a floating window of the workspace): the same panels
  // floating or docked; without it, an exchange (``target.exchange``)
  const full = !!tree;
  const idle = full && !active;
  const exchange = !!target.exchange;
  const use = useContext(TabUseContext);  // a double-click (Enter) on a flow or a model of its lists
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [users, setUsers] = useState(null);
  const [allUsers, setAllUsers] = useState(false);
  // Alternative suppliers: the other activities producing the same product, per unit
  const [alternatives, setAlternatives] = useState(null);
  // Open tab, back to the default on each right-click (following a link inside keeps it)
  const [tab, setTab] = useState(null);
  const body = useRef(null);
  useEffect(() => setTab(null), [target.x, target.y]);
  useEffect(() => { if (explore) setTab("explore"); }, [explore]);
  useEffect(() => {
    if (idle) return;
    setInfo(null);
    request(`/api/activity/${target.index}?method=${method}`).then(setInfo).catch((e) => setError(e.message));
  }, [target.index, method, idle]);
  useEffect(() => { setAllUsers(false); body.current?.scrollTo(0, 0); }, [target.index]);
  // Exchanges as in the dataset, and for a tree row, the parent's input of this product
  // (comment, uncertainty): ``link`` is [{ meta, inputs }], one per parent dataset using it
  // (several under a merged row), also when the row is in a group or an others row
  const [exchanges, setExchanges] = useState(null);
  const [link, setLink] = useState(null);
  // An exchange of a tree row: what its tree gave it (``target.context``: the processes it is an input of, its path, its name)
  const parentMetas = target.context?.parents || (target.row ? (target.row.kind === "process" ? suppliedTo(target.row, rowsById) : []) : target.parents || []);
  const parentKey = parentMetas.map((m) => m.index).join(",");
  useEffect(() => {
    setExchanges(null);
    if (exchange || idle) return;
    request(`/api/activity/${target.index}/exchanges?method=${method}`).then(setExchanges).catch(() => setExchanges(null));
  }, [target.index, method, exchange, idle, exchangesStamp]);
  useEffect(() => {
    setLink(null);
    if (!exchange || !parentMetas.length) return;
    let live = true;
    Promise.all(parentMetas.map((m) => request(`/api/activity/${m.index}/exchanges?method=${method}&product=${target.index}`)
      .then((r) => ({ meta: m, inputs: r.inputs }))))
      .then((links) => live && setLink(links.filter((l) => l.inputs.length)))
      .catch(() => live && setLink(null));
    return () => { live = false; };
  }, [target.index, parentKey, method, exchange]);
  useEffect(() => {
    setUsers(null);
    if (exchange || idle) return;
    const fu = root ? `&root=${root.index}&amount=${amount}` : "";
    request(`/api/activity/${target.index}/users?method=${method}&limit=${allUsers ? 1000 : 15}${fu}`)
      .then(setUsers).catch((e) => setError(e.message));
  }, [target.index, method, root, amount, allUsers, exchange, idle]);
  useEffect(() => {
    setAlternatives(null);
    if (target.direct || exchange || idle) return;
    request(`/api/activity/${target.index}/alternatives?method=${method}`)
      .then(setAlternatives).catch(() => setAlternatives(null));
  }, [target.index, method, exchange, idle]);
  // Edit mode: the dataset as the project holds it (what the fields stand for), and what can be changed in place
  const ctx = useContext(EditorContext);
  const [ds, setDs] = useState(null);
  useEffect(() => {
    setDs(null);
    if (!ctx.editing || !info) return;
    let live = true;
    serverRequest(datasetUrl(ctx.origin, info.database, info.code)).then((r) => live && setDs(r)).catch(() => { /* not a Brightway process */ });
    return () => { live = false; };
  }, [ctx.editing, info?.database, info?.code, ctx.staged]);
  const locked = !!info && (ctx.locked.includes(info.database) || !!ds?.locked);
  const stagedHere = !!ds && ctx.staged.some((c) => c.kind === "edit" && c.database === ds.database && c.code === ds.code);
  const own = (patch) => quickEdit(ctx, info.database, info.code, patch);
  const inDataset = (meta) => ({ locked: ctx.locked.includes(meta.database), change: (patch) => quickEdit(ctx, meta.database, meta.code, patch) });
  const row = target.row;
  const renamed = target.context ? target.context.renamed : target.direct ? rowsById.get(row?.parent)?.custom : row?.custom;  // a name given to its row (✎)
  const path = target.context?.path || [];
  if (!target.context) for (let r = row; r; r = rowsById.get(r.parent)) if (r.meta && r.kind === "process") path.unshift(r.meta.name);
  const d = info?.details || {};
  const production = exchanges?.production;
  const asMeta = (a) => ({ index: a.index, name: a.name, location: a.location });
  // Following a row replaces the panel, and the row that had the focus: the window takes it, to keep the keys
  // (``e``: the click, where a docked panel opens the window; a window keeps its place)
  const follow = (next, e) => {
    body.current?.closest(".floating-window")?.focus({ preventScroll: true });
    onFollow(e?.clientX !== undefined ? { ...next, x: e.clientX, y: e.clientY } : next);
  };
  const openActivity = (index, e) => follow({ index, row: null }, e);
  // The exchange of ``index``'s product in the dataset of ``user``
  const openExchange = (index, user, e) => follow({ index, row: null, parents: [asMeta(user)], exchange: true }, e);
  // Enter on a process: it becomes the process of the tab (Ctrl/⌘+Enter: of a new tab)
  const useAsRoot = (item, inTab) => request(`/api/activity/${item.index}?method=${method}`)
    .then((found) => { if (inTab || !onUseAsRoot) onOpenTab(found); else onUseAsRoot(found); onClose(); })
    .catch((e) => setError(e.message));
  // The panels of processes (exchanges, used by, alternatives) are lists like the main one: see ProcessRow
  const base = info && { index: target.index, name: info.name, location: info.location, unit: info.unit, database: info.database, code: info.code };
  const inputsOf = (item) => Promise.all([
    request(`/api/activity/${item.index}/exchanges?method=${method}`), request(`/api/activity/${item.index}?method=${method}`)])
    .then(([found, of]) => {
      const inputs = found.inputs.filter((e) => e.amount >= 0 && !["production", "substitution", "generic production"].includes(e.type));
      return { items: inputs.slice(0, 15).map((e) => ({ ...e, of: of.cumulative_per_unit })), more: Math.max(0, inputs.length - 15) };
    });
  const usersOf = (item) => request(`/api/activity/${item.index}/users?method=${method}&limit=15${root ? `&root=${root.index}&amount=${amount}` : ""}`)
    // Below a process, all its users, as on the first level (the server lists those of the tab's product system first,
    // largest flow first; *In chain* tells them apart): keeping only those would say "No process uses it." of a
    // process outside the chain, which its own window shows used
    .then((found) => ({ items: found.users, more: found.count - found.users.length }));
  // The lists of processes (used by, alternatives) are ListViews whose rows expand (ProcessRow), with the same columns
  // (the process of the tab itself has no users in its own product system, but for loops and solver noise)
  const inChain = !!root && root.index !== target.index;
  const usersPanel = {
    load: usersOf, empty: "No process uses it.", label: (u) => u.name,
    onOpen: (u, e) => openActivity(u.index, e), onExchange: (u, above, e) => openExchange(above.index, u, e), onUse: useAsRoot,
    columns: [
      { key: "name", label: "Process", value: (u) => `${u.name} ${u.location}` },
      { key: "per_unit", label: "Per unit", kind: "num", format: fmtAmount, title: `${unit(info?.unit)} ${users?.waste ? "of waste " : ""}per unit of the process's product`,
        value: (u) => Math.abs(u.per_unit) },
      { key: "unit", label: "Unit", kind: "unit", value: (u, above = base) => `${unit(above?.unit)}/${unit(u.unit)}` },
      ...(inChain ? [
        { key: "flow", label: "In chain", kind: "num", format: fmtAmount, title: `Amount it takes in the product system of ${root.name}`, value: (u) => (Math.abs(u.flow) > 1e-12 ? Math.abs(u.flow) : null) },
        { key: "chain_unit", label: "Unit", kind: "unit", width: 56, value: (u, above = base) => (Math.abs(u.flow) > 1e-12 ? unit(above?.unit) : "") },
        { key: "share", label: "Share", kind: "share", title: "Share of what the product system makes of it", value: (u) => u.share || null },
      ] : []),
    ],
  };
  // Edit mode, on the window of an input of a process: "use instead" links that exchange, in the dataset(s) of the
  // process(es) above, to an alternative (same amount): staged like any other change
  const replaceable = ctx.editing && !exchange && !target.direct && parentMetas.length > 0;
  async function useInstead(a) {
    try {
      const alt = await request(`/api/activity/${a.index}?method=${method}`);
      const node = { database: alt.database, code: alt.code, name: alt.name, reference_product: alt.reference_product,
        location: alt.location, unit: alt.unit, categories: [], type: "process" };
      for (const m of parentMetas) {
        const found = await request(`/api/activity/${m.index}/exchanges?product=${target.index}`);
        const e = found.inputs[0];
        if (!e) throw new Error(`This input is not in the dataset of ${m.name}`);
        // (a model built before the build recorded what exchanges link to: the product itself is what the dataset links to)
        await quickEdit(ctx, m.database, m.code, patchSupplier(e.input || [info.database, info.code], node));
      }
      onClose();
    } catch (err) { setError(err.message); }
  }
  const alternativesPanel = {
    load: inputsOf, empty: "No input from the technosphere.", label: (a) => a.name,
    chip: (a, depth) => (a.current && depth === 0 ? html` <span class="muted">current</span>` : ""), rowClass: (a, depth) => (a.current && depth === 0 ? "current" : ""),
    onOpen: (a, e) => openActivity(a.index, e), onExchange: (a, above, e) => openExchange(a.index, above, e), onUse: useAsRoot,
    columns: [
      { key: "name", label: `Processing ${alternatives?.product ?? info?.reference_product ?? "the product"}`, value: (a) => `${a.name} ${a.location}`,
        title: "The processes making the same product, in the same unit (below an expanded one: its inputs)" },
      { key: "per_unit", label: "Impact", kind: "num", title: `Cumulative impact per unit of ${alternatives?.product ?? "the product"} (below an expanded one: of each input)`,
        value: (a, above, depth) => (depth ? a.impact || null : a.per_unit) },
      { key: "unit", label: "Unit", kind: "unit", width: 130, value: (a, above, depth) => `${methodInfo.unit} / ${unit(depth ? above?.unit : a.unit ?? alternatives?.unit)}` },
      { key: "relative", label: "vs. current", kind: "num", title: "Its impact over the current supplier's (below an expanded one: the share of each input in it)",
        value: (a, above, depth) => (depth ? (a.impact && a.of ? a.impact / a.of : null) : a.relative),
        cell: (a, above, depth) => (depth ? html`<span class="muted">${a.impact && a.of ? `${pct(a.impact / a.of)} of it` : ""}</span>`
          : a.relative === null || a.relative === undefined ? "" : `${a.relative > 0 ? "+" : ""}${pct(a.relative)}`) },
      ...(replaceable ? [{ key: "use", label: "", width: 96, sort: false, value: () => "",
        cell: (a, above, depth) => (depth === 0 && !a.current ? html`<button class="chip" title="Link this input to that process instead (same amount): staged, applied with the other changes"
          onClick=${(e) => { e.stopPropagation(); useInstead(a); }}>use instead</button>` : "") }] : []),
    ],
  };
  // Characterisation: its total impacts per unit of its product (cumulative, G, and direct, U: nothing solved) in the
  // method of the tab and in the models shown together (the Methods panel)
  const [characterisation, setCharacterisation] = useState(null);
  const chartMethods = useContext(PicksContext)?.chartMethods || [];
  const totalMethods = [method, ...chartMethods.filter((k) => k !== method)].filter((k) => model.methods[k]);
  // The exchange window is its one panel; the activity's: Explore first (the tree of a tab; the explorer of a window: a
  // direct emissions row opens on its emissions), then its exchanges as the dataset records them, its impacts, what
  // makes its score (a tab's window only: the Impacts panel, of the tab's process and amount), users, alternatives,
  // information (what the process is, and its description)
  const tabs = (info || full) && !exchange ? [
    full && { id: "explore", label: "Explore", icon: "explore" },
    info && exchanges && { id: "exchanges", label: "Exchanges", count: exchanges.available ? (production ? 1 : 0) + exchanges.inputs.length + exchanges.flows.length : null, icon: "exchanges" },
    info && !treePanels?.contribution && { id: "characterisation", label: "Impacts", count: totalMethods.length, icon: "impacts" },
    treePanels?.contribution && { id: "contribution", label: "Impacts", icon: "impacts" },
    info && { id: "users", label: users?.waste ? "Treats" : "Used by", count: users?.count, icon: "users" },
    alternatives && !target.direct && { id: "alternatives", label: "Alternatives", count: alternatives.count, icon: "alternatives" },
    info && { id: "information", label: "Information", icon: "information" },
  ].filter(Boolean) : [];
  const shown = exchange ? "tree" : tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id;
  useEffect(() => { body.current?.scrollTo(0, 0); }, [shown]);
  // Docked (a tab): the keys of the windows in the rows of its panels (↑ on the first row: back to its active panel in
  // the panel bar); the tree has its own keys, and the panel bar ``tabKeys``
  const tabsBar = useRef(null);
  const dockedKeys = (e) => {
    if (!body.current?.contains(e.target)) return;
    windowKeys({ tabs, shown, setTab, body, onClose, toTabs: () => tabsBar.current?.querySelector("button.active")?.focus() })(e);
  };
  useEffect(() => {
    if (!(shown === "characterisation" || (shown === "contribution" && treePanels?.contributionTab === "characterisation")) || idle) return;
    let live = true;
    request(`/api/activity/${target.index}/characterisation?method=${method}`)
      .then((c) => live && setCharacterisation({ ...c, index: target.index })).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [shown, treePanels?.contributionTab, target.index, method, idle]);
  const characterised = characterisation?.index === target.index && characterisation.method === method ? characterisation : null;
  const totals = characterised && totalMethods.filter((k) => k < characterised.totals.cumulative.length)
    .map((k) => ({ method: k, cumulative: characterised.totals.cumulative[k] }));
  // Its total impacts in the methods (in a tab's window, the first sub-panel of Contribution; with, there, the multi
  // indicator chart and table of the tab's tree)
  const characterisationNode = info && html`
            <section>
              ${!characterised ? html`<${EmptyState} busy>Reading its impacts…<//>` : html`
                <${Fold} id="impacts.multi.totals" title="Totals">
                <${ListView} key=${`totals-${target.index}`} noun="model" rows=${totals} rowKey=${(t) => t.method} columnsKey="multiIndicatorColumns"
                  rowClass=${(t) => (t.method === method ? "current" : "")}
                  onOpen=${(t, e) => follow({ category: t.method }, e)} onUse=${use && ((t, inTab) => use.model(t.method, inTab))}
                  columns=${[
                    { key: "method", label: "Impact model", title: "The main model and the models shown together (Methods panel), per unit of the product: open one for its window",
                      value: (t) => `${methodLabel(model.methods[t.method])} [${model.methods[t.method].unit} / ${unit(info.unit)}]`,
                      tip: (t) => `${model.methods[t.method].name.join(" | ")} [${model.methods[t.method].unit}]: its impact model window`,
                      chip: (t) => (t.method === method ? html`<span class="muted">main</span>` : "") },
                    { key: "cumulative", label: "Total", kind: "num", title: "Per unit of the product, its whole product system included", value: (t) => t.cumulative },
                  ]} />
                <//>`}
            </section>
            ${!idle && treePanels?.characterisation}`;
  return html`
    <${Window} docked=${docked} target=${target} win=${win} label=${exchange ? "Exchange" : "Process"}
      className=${exchange ? "process-window exchange-window" : "process-window"} onClose=${onClose} onBack=${onBack}
      onDock=${onDock !== undefined ? onDock : info && !exchange && !docked ? (place) => { onOpenTab(info, place); onClose(); } : null}
      menu=${info && !exchange ? [
        // (docked: the process of the tab, already in a tab)
        ...(onUseAsRoot && !docked ? [{ label: "Use in this tab", title: "Show this process in the tab in focus", run: () => { onUseAsRoot(info); onClose(); } }] : []),
        ...(docked ? [] : [{ label: "Open in new tab", title: "Open it in a new tab (or drag the window by its header to a tab bar or the edge of a pane)",
          run: () => { if (onDock) onDock(null); else { onOpenTab(info); onClose(); } } }]),
        ...(ctx.editing && ctx.origin ? [{ label: "Edit…", disabled: locked,
          title: locked ? "Its database is locked: unlock it in the Projects dialog" : "Open the form of this process: the change is staged, then applied with the others",
          run: () => { ctx.openForm({ edit: { database: info.database, code: info.code } }); onClose(); } }] : []),
      ] : []}
      onKeyDown=${full ? dockedKeys : windowKeys({ tabs, shown, setTab, body, onClose, exchange })}
      head=${{
        name: html`${target.direct ? "Direct emissions of " : ""}${renamed || (info ? processTitle(info) : "…")}${" "}
          ${info && html`<span class="loc-chip">${info.location}</span>`}
          ${stagedHere && html` <span class="chip staged" title="A change of this process is staged: the values below are those of the last build">changes staged</span>`}
          ${ctx.editing && locked && html` <span class="chip" title="Its database is locked">🔒 locked</span>`}`,
        subtitle: info && (exchange ? `Exchange · ${info.reference_product} · ${unit(info.unit)}` : `${info.activity_type} · ${info.reference_product} · ${unit(info.unit)}`),
        extra: info && renamed && html`<div class="window-subtitle muted">renamed in this view · ${info.name}</div>` }}>
      ${error && html`<div class="error">${error}</div>`}
      ${(info || docked) && html`
        ${!exchange && html`<${PanelBar} panels=${tabs} current=${shown} setCurrent=${setTab} barRef=${tabsBar} label="Panels of the process"
          onKeyDown=${full ? ((e) => {
            if (e.key !== "ArrowDown") return;
            // ↓: into the panel, on its first row (the tree: ``onDown``)
            e.preventDefault(); e.stopPropagation();
            if (shown === "explore") { onDown?.(); return; }
            const first = body.current?.querySelector("[data-nav]");
            if (first) { first.focus({ preventScroll: true }); first.scrollIntoView({ block: "nearest" }); } else body.current?.scrollBy(0, 48);
          }) : undefined} />`}
        ${full && html`<div class="docked-tree" style=${{ display: shown === "explore" ? "" : "none" }}>${tree}</div>`}
        <div class="info-body" ref=${body} style=${full && shown === "explore" ? { display: "none" } : null}>
          ${shown === "tree" && html`
            <section>
              <h4>${row ? "In this tree" : "Exchange"}</h4>
              <table class="kv">
                ${row?.kind === "process" && html`<tr><th>Amount</th><td>${rowAmount(row)}</td></tr>`}
                ${row && html`<tr><th>Impact</th><td>${fmt(row.impacts[0])} ${methodInfo.unit} (${pct(rootImpact ? row.impacts[0] / rootImpact : 0)} of the total)</td></tr>`}
                ${row && html`<tr><th>Path</th><td>${path.join(" → ")}</td></tr>`}
                ${link?.map(({ meta, inputs }) => inputs.map((e) => html`
                  <tr><th>Input</th><td><${Editable} value=${Math.abs(e.amount)} format=${fmtAmount} disabled=${inDataset(meta).locked || !e.input}
                    title=${e.input ? undefined : "Build this database again once, to edit amounts here"}
                    onCommit=${(t) => inDataset(meta).change(patchExchange(e.input, e.amount, t))} /> ${unit(e.unit)} in the dataset of ${meta.name}
                    <span class="loc-chip">${meta.location}</span>${e.type !== "technosphere" ? html` <span class="muted">(${e.type})</span>` : ""}</td></tr>`))}
              </table>
              ${link?.map(({ meta, inputs }) => inputs.filter(hasExchangeMeta).map((e) => html`
                ${link.length > 1 && html`<p class="muted">In the dataset of ${meta.name} <span class="loc-chip">${meta.location}</span></p>`}
                <${ExchangeMeta} e=${e} />`))}
              ${link && !link.some((l) => l.inputs.some(hasExchangeMeta)) && html`
                <p class="text muted">No comment or uncertainty recorded for this exchange.</p>`}
            </section>`}
          ${shown === "exchanges" && info && exchanges && html`
            <section>
              <${ProcessExchanges} index=${target.index} info=${info} exchanges=${exchanges}
                onOpen=${(r, e) => (r.kind === "flow" ? follow({ flow: r.index }, e) : openActivity(r.index, e))}
                onExchange=${(r, e) => (r.kind === "flow" ? follow({ flow: r.index, activities: [target.index], exchange: true }, e) : openExchange(r.index, base, e))}
                onUse=${(r, inTab) => (r.kind === "flow" ? use?.flow({ flow: r.index }, inTab) : useAsRoot(r, inTab))} />
            </section>`}
          ${shown === "characterisation" && characterisationNode}
          ${shown === "contribution" && !idle && treePanels?.contribution(characterisationNode, totalMethods.length)}
          ${shown === "users" && users && info && html`
            <section>
              <${ListView} key=${`users-${target.index}`} columnsKey="usedByColumns" noun="process" rows=${users.users} rowKey=${(u) => u.index} columns=${usersPanel.columns}
                empty=${users.waste ? "No process in the database generates this waste." : "No process in the database uses this product."}
                renderRow=${(u) => html`<${ProcessRow} key=${u.index} item=${u} above=${base} depth=${0} ancestors=${[target.index]} panel=${usersPanel} />`}
                more=${users.count > users.users.length && html`<button class="link" onClick=${() => setAllUsers(true)}>Show all ${users.count}</button>`} />
            </section>`}
          ${shown === "alternatives" && alternatives && html`
            <section>
              <${ListView} key=${`alternatives-${target.index}`} columnsKey="alternativesColumns" noun="process" columns=${alternativesPanel.columns}
                rows=${[{ ...alternatives.current, current: true, relative: null }, ...alternatives.alternatives]} rowKey=${(a) => a.index} pinned=${(a) => a.current}
                renderRow=${(a) => html`<${ProcessRow} key=${a.index} item=${a} above=${null} depth=${0} ancestors=${a.current ? [] : [target.index]} panel=${alternativesPanel} />`}
                more=${alternatives.count > alternatives.alternatives.length && `+ ${alternatives.count - alternatives.alternatives.length} more, not listed`} />
            </section>`}
          ${shown === "information" && info && html`
          <section>
            <table class="kv">
              <tr><th>Product</th><td>${info.reference_product ?? "–"}</td></tr>
              <tr><th>Unit</th><td title="The unit of its reference product and what it measures">${unitWithQuantity(info.unit)}</td></tr>
              <tr><th>Activity</th><td>${info.name}</td></tr>
              <tr><th>Location</th><td>${info.location ? `${info.location}${info.location_name ? ` · ${info.location_name}` : ""}` : "–"}</td></tr>
              ${info.activity_type && html`<tr><th>Activity type</th><td title="Market (a mix of the suppliers of a product), production, treatment…">${info.activity_type}</td></tr>`}
              ${info.multifunctional && html`<tr><th>Products</th><td>Multifunctional: it has more than one product</td></tr>`}
              ${(d.start_date || d.end_date) && html`<tr><th>Time period</th><td>${d.start_date ?? "?"} – ${d.end_date ?? "?"}</td></tr>`}
              ${info.isic && html`<tr><th>ISIC</th><td>${info.isic}</td></tr>`}
              ${info.cpc && html`<tr><th>CPC</th><td>${info.cpc}</td></tr>`}
              ${(d.classifications || []).filter(([system]) => !(info.isic && /isic/i.test(system)) && !(info.cpc && /cpc/i.test(system)))
                .map(([system, value]) => html`<tr><th>${system}</th><td>${value}</td></tr>`)}
              ${d.synonyms && html`<tr><th>Synonyms</th><td>${d.synonyms.join("; ")}</td></tr>`}
              ${d.authors && Object.entries(d.authors).map(([role, name]) => html`<tr><th>${role}</th><td>${name}</td></tr>`)}
              <tr><th>Database</th><td>${info.database}</td></tr>
              ${info.code && html`<tr><th>Code</th><td class="mono muted">${info.code}</td></tr>`}
              ${d.filename && html`<tr><th>File</th><td class="muted">${d.filename}</td></tr>`}
            </table>
          </section>
          ${ctx.editing && html`<section><h4>Description</h4><p class="text"><${Editable} multiline value=${d.comment || ""} display=${d.comment ? String(d.comment).trim() : "(none: double-click to add one)"}
            edit=${ds ? ds.process.comment : d.comment || ""} disabled=${locked} title="Double-click to change the description (Ctrl+Enter to stage it)"
            onCommit=${(t) => own((dr) => { dr.process.comment = t; })} /></p></section>`}
          ${DETAIL_SECTIONS.filter(([k]) => d[k] && !(ctx.editing && k === "comment")).map(([k, title]) => html`
            <section><h4>${title}</h4><p class="text">${String(d[k]).split("\n").filter((line) => line.trim() !== "None").join("\n").trim()}</p></section>`)}
          ${!ctx.editing && !DETAIL_SECTIONS.some(([k]) => d[k]) && html`
            <p class="muted">No description: the dataset has none, or the model is not opened from its Brightway project (open it from <i>Projects</i>).</p>`}
          ${production && (production.comment || production.properties || production["production volume"]) && html`
            <section>
              <h4>Reference product exchange</h4>
              <table class="kv">
                ${production["production volume"] !== undefined && html`
                  <tr><th>Production volume</th><td>${fmtAmount(production["production volume"])} ${unit(production.unit)} per year</td></tr>`}
                ${production.comment && html`<tr><th>Comment</th><td>${production.comment}</td></tr>`}
                ${Object.entries(production.properties || {}).map(([name, p]) => html`
                  <tr><th>${name}</th><td title=${p.comment || ""}>${typeof p.amount === "number" ? fmtAmount(p.amount) : p.amount} ${p.unit ?? ""}
                    ${p.comment && html`<span class="muted">· ${truncate(p.comment, 80)}</span>`}</td></tr>`)}
              </table>
            </section>`}`}
        </div>`}
    <//>`;
}
