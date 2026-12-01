// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The **Process explorer** (glossary 1.1), a panel of the left sidebar: the search of its root, and its tree (`TabTree`, the *Explore* panel of a process window).
import { useMemo, useState } from "preact/hooks";
import { html } from "./html.js";
import { count, unit } from "./format.js";
import { EXPLORER, ROOT_SETTERS } from "./state.js";
import { processNames } from "./names.js";
import { toPredicate } from "./query.js";
import { EmptyState } from "./overlays.js";
import { ListView, pointOf } from "./list.js";
import { FoundName, PanelSearch, processQuery, processTip, useFound } from "./search.js";
import { NameDisplay } from "./picks.js";
import { TabTree } from "./process-tab.js";

export {
  ProcessExplorer
};

const LIMIT = 100;  // processes listed; words and filters narrow the others in

// The tree is that of a process tab, apart from the tabs: its own root, chosen with the search above it, and its own
// view state, kept with the workspace (``initial``, ``onSave``, as a tab's). While the search has words or filters, its
// results take the place of the tree: a click selects one, a double-click (Enter) makes it the root, with Ctrl/⌘ opens
// it in a new tab instead, a right-click (Space) opens its floating window (``onWindow(process, e)``). ``shown``: the
// panel is in sight (a tree out of sight takes no key); ``root``: the title of its root (``onTitle``);
// ``onOpenTab(from, target)``: what is used in a tab; ``onFocus()``: the explorer was pressed (its tree takes the keys,
// the Rules panel shows its rules)
function ProcessExplorer({ info, shown, initial, root, onSave, onTitle, onOpenTab, onWindow, onFocus }) {
  const [text, setText] = useState("");
  const [filters, setFilters] = useState(processQuery);
  const [listing, setListing] = useState(false);  // the results asked for (the tree shows again once a root is chosen)
  const predicate = useMemo(() => toPredicate(filters), [filters]);
  const searching = listing && Boolean(text.trim() || predicate);
  const { found, error, stale } = useFound(shown && searching ? { text: text.trim(), predicate, limit: LIMIT } : null);
  const processes = found?.results || [];
  const choose = (p) => {
    document.activeElement?.blur();  // the keys go to the tree
    setText("");
    setListing(false);
    ROOT_SETTERS[EXPLORER]?.(p);
  };
  const use = (p, inTab) => (inTab ? onOpenTab(EXPLORER, p) : choose(p));
  // In the search box: ↓ goes to the first result, Enter makes it the root, Esc goes back to the tree
  const keys = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); e.currentTarget.closest(".explorer-panel").querySelector(".found-list tbody [data-nav]")?.focus(); }
    else if (e.key === "Enter" && searching && !stale && processes[0]) use(processes[0], e.ctrlKey || e.metaKey);
    else if (e.key === "Escape") { setText(""); setListing(false); }
  };
  return html`
    <div class="explorer-panel" onMouseDownCapture=${onFocus} onFocusIn=${onFocus}>
      <${PanelSearch} text=${text} setText=${(value) => { setText(value); setListing(true); }} label="Root process"
        placeholder=${root ? `Root: ${root.name} | ${root.location}` : "Root: search a process…"}
        title="Words of a name, a product or a location: the process chosen becomes the root of the tree"
        onFocus=${() => setListing(true)} onKeyDown=${keys}
        query=${filters} setQuery=${(next) => { setFilters(next); setListing(true); }} empty=${processQuery} fields=${info.query_fields}
        names=${html`<${NameDisplay} kind="process" info=${info} />`} />
      ${searching && html`
        <div class="found-count muted">
          <span>${!found ? "…" : `${count(found.total)} process${found.total === 1 ? "" : "es"}`}</span>
          <button class="link" onClick=${() => setListing(false)}>Back to the tree</button>
        </div>
        ${error && html`<div class="error">${error}</div>`}
        ${!found ? !error && html`<${EmptyState} busy>Searching…<//>` : html`
          <${ListView} className="found-list" noun="process" rows=${processes} rowKey=${(p) => p.index} filter=${false} columnsKey="explorerSearchColumns"
            nameWidth=${150} empty="No process of the project matches." infoButton=${false}
            onUse=${use} onOpen=${(p, e) => { const [x, y] = pointOf(e); onWindow(p, { clientX: x, clientY: y }); }}
            hint="Double-click or Enter: make it the root (Ctrl/⌘: open it in a new tab) · Right-click or Space: its floating window"
            more=${found.total > processes.length && `${count(found.total - processes.length)} more: type words or add a filter`}
            columns=${[
              { key: "name", label: "Process", sort: false, value: (p) => processNames(p).main, tip: processTip,
                cell: (p) => html`<${FoundName} names=${processNames(p)} />` },
              { key: "unit", label: "Unit", kind: "unit", width: 58, sort: false, value: (p) => (p.unit ? unit(p.unit) : "") },
            ]} />`}`}
      <div class="explorer-tree" style=${{ display: searching ? "none" : "" }}>
        <${TabTree} id=${EXPLORER} explorer info=${info} initial=${initial} visible=${shown && !searching} onSave=${onSave} onTitle=${onTitle}
          onOpenTab=${onOpenTab} />
      </div>
    </div>`;
}
