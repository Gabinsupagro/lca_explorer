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
import { loadPreference, savePreference } from "./prefs.js";
import { CountLine, flowQuery, flowTip, FoundName, NamesFoot, PanelSearch, useFound } from "./search.js";
import { NameDisplay } from "./picks.js";

export {
  BiospherePanel
};

const LIMIT = 200;  // flows listed; words and filters narrow the others in
// Several values in a narrow cell: the first, and how many more (all of them in the tooltip)
const shortList = (values) => (values.length > 1 ? `+${values.length - 1} · ${values[0]}` : values[0] || "–");
// The source of a flow, shown as one more column (the one chosen above the list): [key, label, header, its values]
const SOURCES = [
  ["used_by", "Used by database", "Used by", (f) => f.used_by || []],
  ["database", "Biosphere database", "Biosphere", (f) => (f.database ? [f.database] : [])],
  ["characterised_by", "Characterised by", "Methods", (f) => f.characterised_by || []],
  ["none", "No source column", "", null],
];

// The elementary flows of the project: words (name, compartment, synonyms, CAS number) and filters on their fields; the
// most exchanged first while nothing is typed. Their **source**, one column of them: the technosphere databases that
// exchange the flow, its biosphere database, or the impact methods with a factor for it (each also a filter field). A click selects a flow, a double-click (or Enter) opens it in a new tab
// (``onOpenTab(flow)``), a right-click (Space) in a floating window (``onWindow(flow, e)``). ``shown``: the panel is in
// sight (else nothing is asked of the server)
function BiospherePanel({ info, shown, onOpenTab, onWindow }) {
  const [text, setText] = useState("");
  const [filters, setFilters] = useState(flowQuery);
  const [source, setSource] = useState(() => loadPreference("flowSource", "used_by"));
  const chooseSource = (key) => { setSource(key); savePreference("flowSource", key); };
  const predicate = useMemo(() => toPredicate(filters), [filters]);
  const { found, error, stale } = useFound(shown ? { target: "flows", text: text.trim(), predicate, limit: LIMIT } : null);
  const flows = found?.results || [];
  const names = html`<${NameDisplay} kind="flow" info=${info} />`;
  const [, , header, valuesOf] = SOURCES.find(([key]) => key === source) || SOURCES[0];
  const sourceSelect = html`<select class="source-select" value=${source} aria-label="Source column" title="The source of the flows shown as a column"
    onChange=${(e) => chooseSource(e.target.value)}>
    ${SOURCES.map(([key, label]) => html`<option key=${key} value=${key}>${label}</option>`)}
  </select>`;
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
        heading="Elementary flows" names=${names} />
      ${error && html`<div class="error">${error}</div>`}
      ${!found ? !error && html`<${EmptyState} busy>Reading the flows…<//>` : html`
        <${CountLine} tools=${sourceSelect} names=${names}>${count(found.total)} flow${found.total === 1 ? "" : "s"}${text.trim() ? "" : ", the most used first"}<//>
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
            ...(valuesOf ? [{ key: "source", label: header, width: 112, sort: false, optional: false, value: (f) => valuesOf(f).join(", ") || "–",
              cell: (f) => html`<span class="source-cell" title=${valuesOf(f).join("\n") || "None"}>${shortList(valuesOf(f))}</span>` }] : []),
          ]} />`}
      <${NamesFoot} names=${names} />
    </div>`;
}
