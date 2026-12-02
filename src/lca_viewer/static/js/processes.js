// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The *Processes* panel of the left sidebar: the search of the processes of the project, and their list.
import { useMemo, useState } from "preact/hooks";
import { html } from "./html.js";
import { count, unit } from "./format.js";
import { processNames } from "./names.js";
import { fieldLabel, toPredicate } from "./query.js";
import { EmptyState } from "./overlays.js";
import { ListView, pointOf } from "./list.js";
import { FoundName, PanelSearch, processQuery, processTip, useFilterShown, useFound } from "./search.js";
import { NameDisplay } from "./picks.js";

export {
  ProcessesPanel
};

const LIMIT = 200;  // processes listed; words and filters narrow the others in
// The metadata a process can show as columns, hidden until chosen (right-click on the headers): what the database
// records, among the fields of the filters
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const metadataColumns = (fields) => ["location", "reference_product", "name",
  ...fields.filter((f) => !["location", "reference_product", "name", "unit", "flow_type"].includes(f)), "code"]
  .map((f) => ({ key: `meta.${f}`, label: f === "code" ? "Code" : capital(fieldLabel(f)), hidden: true, sort: false, width: 120,
    value: (p) => p[f] || "" }));

// The processes of the project: words (name, product, location) and filters on their fields; by name while nothing is
// typed. A click selects a process, a double-click (or Enter) opens it in a new tab, on *Explore*
// (``onOpenTab(process)``), a right-click (Space) in a floating window (``onWindow(process, e)``). ``shown``: the panel
// is in sight (else nothing is asked of the server)
function ProcessesPanel({ info, shown, onOpenTab, onWindow, onManage }) {
  const [text, setText] = useState("");
  const [filters, setFilters] = useState(processQuery);
  const [filterOn, toggleFilter] = useFilterShown("processes");
  const predicate = useMemo(() => (filterOn ? toPredicate(filters) : null), [filters, filterOn]);
  const { found, error, stale } = useFound(shown ? { text: text.trim(), predicate, limit: LIMIT } : null);
  const processes = found?.results || [];
  const names = html`<${NameDisplay} kind="process" info=${info} />`;
  // In the search box: ↓ goes to the first process, Enter opens it
  const keys = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); e.currentTarget.closest(".processes-panel").querySelector(".found-list tbody [data-nav]")?.focus(); }
    else if (e.key === "Enter" && !stale && processes[0]) onOpenTab(processes[0]);
    else if (e.key === "Escape") setText("");
  };
  return html`
    <div class="processes-panel">
      <${PanelSearch} text=${text} setText=${setText} label="Search processes" placeholder="Search processes: name, product, location…"
        title="Words of a name, a product or a location. Enter opens the first process in a new tab" onKeyDown=${keys}
        query=${filters} setQuery=${setFilters} empty=${processQuery} fields=${info.query_fields} heading="Processes" names=${names} filterOn=${filterOn} toggleFilter=${toggleFilter} />
      ${error && html`<div class="error">${error}</div>`}
      ${!found ? !error && html`<${EmptyState} busy>Reading the processes…<//>` : html`
        <div class="found-count muted">${count(found.total)} process${found.total === 1 ? "" : "es"}</div>
        <${ListView} className="found-list" noun="process" rows=${processes} rowKey=${(p) => p.index} filter=${false} columnsKey="processListColumns"
          nameWidth=${150} empty="No process of the project matches." infoButton=${false}
          onUse=${(p) => onOpenTab(p)} onOpen=${(p, e) => { const [x, y] = pointOf(e); onWindow(p, { clientX: x, clientY: y }); }}
          hint="Double-click or Enter: open it in a new tab · Right-click or Space: its floating window"
          more=${found.total > processes.length && `${count(found.total - processes.length)} more: type words or add a filter`}
          columns=${[
            { key: "name", label: "Process", sort: false, value: (p) => processNames(p).main, tip: processTip,
              cell: (p) => html`<${FoundName} names=${processNames(p)} />` },
            { key: "unit", label: "Unit", kind: "unit", width: 58, sort: false, value: (p) => (p.unit ? unit(p.unit) : "") },
            ...metadataColumns(info.query_fields),
          ]} />`}
      ${onManage && html`<p class="panel-action"><button onClick=${onManage} aria-haspopup="dialog"
        title="Delete processes from the databases of the project">Manage processes…</button></p>`}
    </div>`;
}
