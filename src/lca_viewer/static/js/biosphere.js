// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The *Biosphere* panel of the left sidebar: the search of the elementary flows of the project, and their list.
import { useMemo, useState } from "preact/hooks";
import { html } from "./html.js";
import { count, unit } from "./format.js";
import { flowTitleNames } from "./names.js";
import { toPredicate } from "./query.js";
import { EmptyState } from "./overlays.js";
import { ListView, pointOf } from "./list.js";
import { flowQuery, flowTip, FoundName, PanelSearch, useFilterShown, useFound } from "./search.js";
import { NameDisplay } from "./picks.js";

export {
  BiospherePanel
};

const LIMIT = 200;  // flows listed; words and filters narrow the others in
// Several values in a narrow cell: the first and how many more; each on a line while the row is selected (and in the tooltip)
const manyValues = (values) => (values.length > 1
  ? html`<span class="cell-short" title=${values.join("\n")}>+${values.length - 1} · ${values[0]}</span><span class="cell-full">${values.map((v) => html`<span key=${v}>${v}</span>`)}</span>`
  : values[0] || "–");
const listColumn = (key, label, valuesOf, more) => ({ key, label, sort: false, width: 112, value: (f) => valuesOf(f).join(", ") || "–",
  tip: (f) => valuesOf(f).join("\n") || "None", cell: (f) => manyValues(valuesOf(f)), ...more });
const textColumn = (key, label, value, more) => ({ key, label, sort: false, width: 110, hidden: true, value: (f) => value(f) || "", ...more });
// The metadata of a flow, columns chosen by a right-click on the headers. Its **sources** are three of them: the
// technosphere databases that exchange it (shown at first), its biosphere database and the impact methods with a factor
const METADATA = [
  listColumn("used_by", "Used by", (f) => f.used_by || [], { name: "used by database" }),
  textColumn("database", "Biosphere", (f) => f.database, { name: "biosphere database" }),
  listColumn("characterised_by", "Methods", (f) => f.characterised_by || [], { name: "characterised by", hidden: true }),
  textColumn("compartment", "Compartment", (f) => f.compartment),
  textColumn("subcompartment", "Subcompartment", (f) => f.subcompartment),
  textColumn("type", "Type", (f) => (f.resource ? "resource" : "emission"), { name: "resource or emission", width: 76 }),
  textColumn("cas", "CAS", (f) => f.cas, { name: "CAS number", width: 90 }),
  textColumn("formula", "Formula", (f) => f.formula, { width: 80 }),
  listColumn("synonyms", "Synonyms", (f) => f.synonyms || [], { hidden: true }),
];

// The elementary flows of the project: words (name, compartment, synonyms, CAS number) and filters on their fields; the
// most exchanged first while nothing is typed. A click selects a flow, a double-click (or Enter) opens it in a new tab
// (``onOpenTab(flow)``), a right-click (Space) in a floating window (``onWindow(flow, e)``). ``shown``: the panel is in
// sight (else nothing is asked of the server)
function BiospherePanel({ info, shown, onOpenTab, onWindow, onManage }) {
  const [text, setText] = useState("");
  const [filters, setFilters] = useState(flowQuery);
  const [filterOn, toggleFilter] = useFilterShown("biosphere");
  const predicate = useMemo(() => (filterOn ? toPredicate(filters) : null), [filters, filterOn]);
  const { found, error, stale } = useFound(shown ? { target: "flows", text: text.trim(), predicate, limit: LIMIT } : null);
  const flows = found?.results || [];
  const names = html`<${NameDisplay} kind="flow" info=${info} />`;
  // In the search box: ↓ goes to the first flow, Enter opens it
  const keys = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); e.currentTarget.closest(".biosphere-panel").querySelector(".found-list tbody [data-nav]")?.focus(); }
    else if (e.key === "Enter" && !stale && flows[0]) onOpenTab(flows[0]);
    else if (e.key === "Escape") setText("");
  };
  return html`
    <div class="biosphere-panel">
      <${PanelSearch} text=${text} setText=${setText} label="Search elementary flows" placeholder="Search elementary flows: name, compartment, CAS…"
        title="Words of a name, a compartment or a synonym, or a CAS number. Enter opens the first flow in a new tab" onKeyDown=${keys}
        query=${filters} setQuery=${setFilters} empty=${flowQuery} fields=${info.flow_search_fields || info.flow_query_fields} flows
        heading="Elementary flows" names=${names} filterOn=${filterOn} toggleFilter=${toggleFilter} />
      ${error && html`<div class="error">${error}</div>`}
      ${!found ? !error && html`<${EmptyState} busy>Reading the flows…<//>` : html`
        <div class="found-count muted">${count(found.total)} flow${found.total === 1 ? "" : "s"}${text.trim() ? "" : ", the most used first"}</div>
        <${ListView} className="found-list" noun="flow" rows=${flows} rowKey=${(f) => f.index} filter=${false} columnsKey="flowSearchColumns"
          nameWidth=${116} empty="No flow of the project matches." infoButton=${false}
          onUse=${(f) => onOpenTab(f)} onOpen=${(f, e) => { const [x, y] = pointOf(e); onWindow(f, { clientX: x, clientY: y }); }}
          hint="Double-click or Enter: open it in a new tab · Right-click or Space: its floating window"
          more=${found.total > flows.length && `${count(found.total - flows.length)} more: type words or add a filter`}
          columns=${[
            { key: "name", label: "Flow", sort: false, value: (f) => flowTitleNames(f).main, tip: flowTip,
              cell: (f) => html`<${FoundName} names=${flowTitleNames(f)} />` },
            { key: "unit", label: "Unit", kind: "unit", width: 40, sort: false, value: (f) => unit(f.unit) },
            { key: "uses", label: "Used", name: "processes using it", title: "Processes of the project with an exchange of the flow", kind: "num",
              width: 46, sort: false, value: (f) => f.uses, format: count },
            ...METADATA,
          ]} />`}
      ${onManage && html`<p class="panel-action"><button onClick=${onManage} aria-haspopup="dialog"
        title="Delete elementary flows from the biosphere databases of the project">Manage flows…</button></p>`}
    </div>`;
}
