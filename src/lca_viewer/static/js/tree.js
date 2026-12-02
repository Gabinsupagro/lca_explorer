// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The List display of the tree (`Tree`), its columns menu, members of a row (`MembersWindow`), saved views (`SaveMenu`), the view bar, the view options strip (`ViewStrip`) and the breadcrumb of the steps (`Breadcrumb`).
import { Fragment } from "preact";
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { fmt, fmtAmount, pct, unit } from "./format.js";
import { dragProcess } from "./state.js";
import { rowNames } from "./names.js";
import { COLOR_HINTS, COLOR_MODES, colorHex, colorModeLabel, colorModeOf, groupColors, paletteStamp } from "./colors.js";
import {
  COLUMNS, columnText, cutoffReason, FLOW_TYPES, flowGrouping, flowTypeOf, groupingOf, hasDetails, inOthers,
  labelKey, movable, ORGANIZE, ORGANIZE_FLOWS, ORGANIZE_FLOWS_HINTS, ORGANIZE_HINTS, organizeLabel, processGrouping, recordedFields, rowAmount,
  sectionOf, shareOf, shortLabel
} from "./rows.js";
import { fieldLabel, FLOW_FIELD_LABELS } from "./query.js";
import { DiskIcon, ViewIcon } from "./icons.js";
import { EmptyState, PagePortal, Popover } from "./overlays.js";
import { ContextMenu, MenuButton } from "./menus.js";
import { RenameInput } from "./controls.js";
import { dblUse, rowHint } from "./list.js";
import { ToolWindow } from "./windows.js";

export {
  Breadcrumb, ColumnMenu, GROUP_LOCKED, MembersWindow, SaveMenu, Tree, ViewBar, ViewStrip
};

// ---------------------------------------------------------------- tree
// Right-click on the headers of the tree or of a list (``ListView``): choose its columns (the name is always there)
// ``options``: the columns to choose from ({ id, label, hint, exchange? }: the tree's by default; a list gives its own);
// ``onReset``: an item that shows the columns of the start again
function ColumnMenu({ at, columns, onChange, onClose, onReset, options = COLUMNS }) {
  const toggle = (id) => onChange(options.map((c) => c.id).filter((x) => (x === id) !== columns.includes(x)));
  const items = [...options.flatMap((c, i) => [
    ...(c.exchange && !options[i - 1]?.exchange ? [{ separator: true }, { heading: "Exchange data" }] : []),
    { key: c.id, label: c.label, title: c.hint, checked: columns.includes(c.id), keep: true, run: () => toggle(c.id) },
  ]), ...(onReset ? [{ separator: true }, { key: "reset", label: "Default columns", title: "The columns this list shows at first", run: onReset }] : [])];
  return html`<${ContextMenu} at=${at} items=${items} label="Columns" onClose=${onClose} />`;
}

const GROUP_LOCKED = "Grouped by a rule (Rules panel): the group stays while the rule is active. Disable or remove the rule to ungroup.";
const COMPACT_WIDTHS = { amount: 96, impact: 72, share: 96 };  // the columns of a compact tree, in px

// ``compact``: in the sidebar (the Process explorer): narrower columns, so that the tree fits it. ``hint``: what the
// gestures of a row do, where they are not those of a tab (``rowHint``)
function Tree({ rows, rootImpact, shareBasis, selection, onToggle, onSelect, onUngroup, onRegroup, ungroupable, groupLocked, onMergeGroup, onUnpin, onPin, onMoveToOthers, onInfo, onUse, onUnmerge, onRevert, view, focus, renaming, onStartRename, onRename, onColumns, defaultColumns, compact = false, hint }) {
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const [columnMenu, setColumnMenu] = useState(null);  // where the columns menu is open: { x, y }
  const shown = new Set(view.columns);
  const extra = COLUMNS.filter((c) => c.exchange && shown.has(c.id));
  const sections = new Map();  // row id -> the section of the last row seen below it
  const previous = { depth: 0 };  // the depth of the row before
  const span = 1 + COLUMNS.filter((c) => shown.has(c.id)).length;
  const colors = useMemo(() => groupColors(rows, view), [rows, view.groupColors, view.colorBy, paletteStamp]);
  const box = useRef(null);
  const scrolledTo = useRef(null);
  // Scroll once to a row found from elsewhere ("Go to in tree"), when it has been rendered
  useEffect(() => {
    const el = focus && focus !== scrolledTo.current && box.current?.querySelector(`[data-id="${CSS.escape(focus)}"]`);
    if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); scrolledTo.current = focus; }
  }, [focus, rows]);
  if (!rows.length) return html`<${EmptyState}>Choose a process to start: search it (Ctrl/⌘ + K).<//>`;
  const widthOf = (c) => (compact && COMPACT_WIDTHS[c.id]) || c.width;
  const columnsWidth = COLUMNS.filter((c) => shown.has(c.id)).reduce((sum, c) => sum + widthOf(c), 0);
  return html`
    <div class="tree" ref=${box}>
      <table style=${{ minWidth: `${compact ? 150 + columnsWidth : Math.max(460, 300 + columnsWidth)}px` }}>
        <colgroup><col />${COLUMNS.filter((c) => shown.has(c.id)).map((c) => html`<col key=${c.id} style=${{ width: `${widthOf(c)}px` }} />`)}</colgroup>
        <thead title="Right-click to choose the columns" onContextMenu=${(e) => { e.preventDefault(); setColumnMenu({ x: e.clientX, y: e.clientY }); }}><tr><th>Product</th>
          ${shown.has("amount") && html`<th class="num">Amount</th>`}${shown.has("impact") && html`<th class="num">Impact</th>`}
          ${shown.has("share") && html`<th title=${`Share of ${shareBasis === "parent" ? "parent" : "total"} (switched with the cut-off basis, total | parent)`}>${compact ? "Share" : `Share of ${shareBasis === "parent" ? "parent" : "total"}`}</th>`}
          ${extra.map((c) => html`<th key=${c.id} title=${c.hint}>${c.label}</th>`)}</tr></thead>
        <tbody>
          ${rows.map((r) => {
            // Organise by: a heading where the section of the rows below a row changes
            // (again when the rows come back from the rows below a sibling)
            const section = r.depth > 0 ? sectionOf(r, view) : null;
            const returned = previous.depth > r.depth;
            previous.depth = r.depth;
            const heading = section && (sections.get(r.parent) !== section.key || returned) && (sections.set(r.parent, section.key), section.label);
            const share = shareOf(r, byId, rootImpact, shareBasis);
            const amount = rowAmount(r);
            const [product, name, location] = r.kind === "process" ? r.label.split(" | ") : [r.label];
            return html`
              <${Fragment} key=${r.id}>
              ${heading && html`<tr class="section"><td colspan=${span} style=${{ "--depth": r.depth }}><span style=${{ paddingLeft: `${r.depth * 16 + 18}px` }}>${heading}</span></td></tr>`}
              <tr data-id=${r.id} ...${dragProcess(r.kind === "process" || r.kind === "direct" ? r.meta?.index : null)} class="${r.kind} ${selection.has(r.id) ? "selected" : ""} ${focus === r.id ? "focus" : ""} ${colors.has(r.id) ? "in-group" : ""}"
                  style=${colors.has(r.id) ? { "--group-color": colors.get(r.id) } : null}
                  onClick=${(e) => onSelect(r, e.ctrlKey || e.metaKey || e.shiftKey)}
                  ...${dblUse(onUse && ((inTab) => onUse(r, inTab)))}
                  onContextMenu=${(e) => onInfo(r, e)}>
                <td style=${{ "--depth": r.depth }}>
                  ${colors.has(r.id) && colorModeOf(view) === "type" && flowTypeOf(r) && html`<span class="type-bar" title=${`${FLOW_TYPES[flowTypeOf(r)].label}: ${FLOW_TYPES[flowTypeOf(r)].hint}`}></span>`}
                  <div class="name" style=${{ paddingLeft: `${r.depth * 16}px` }}>
                    ${r.expandable
                      ? html`<button class="toggle" aria-label=${r.expanded ? "Collapse" : "Expand"}
                               onClick=${(e) => { e.stopPropagation(); onToggle(r); }}>${r.expanded ? "▾" : "▸"}</button>`
                      : html`<span class="toggle"></span>`}
                    ${(r.meta?.multifunctional || r.metas?.some((m) => m.multifunctional)) && html`
                      <span class="mf-badge" title="Co-product: allocated from a multi-output process (its inputs and emissions are a share of the dataset's)">M</span>`}
                    ${renaming === r.id
                      ? html`<${RenameInput} value=${rowNames(r, byId, view).main} renamed=${!!r.custom} onDone=${(name) => onRename(r, name)} />`
                      : html`<span class="label" title=${`${r.custom ? `${r.custom} — renamed from ${r.label}` : r.label}${r.kind === "process" || r.kind === "flow" ? `\n${hint || rowHint(true, !!onUse)}` : ""}`}>
                          ${(() => {
                            const n = rowNames(r, byId, view);
                            return html`${n.main}${n.qual && html` <span class="loc">${n.qual}</span>`}`;
                          })()}
                        </span>`}
                    <span class=${`row-actions ${renaming === r.id ? "renaming" : ""}`}>
                      ${hasDetails(r) && html`
                        <button class="info-btn" title="Comment and uncertainty of the exchange; the process: right-click" aria-label="Details"
                          onClick=${(e) => { e.stopPropagation(); onInfo(r, e, true); }}>i</button>`}
                      ${labelKey(r) && html`
                        <button class="rename-btn" title="Rename in this view — the database is not changed" aria-label="Rename"
                          onClick=${(e) => { e.stopPropagation(); onStartRename(r); }}>✎</button>`}
                      ${r.kind === "group" && ungroupable(r) && html`
                        <button class="chip" onClick=${(e) => { e.stopPropagation(); onUngroup(r); }}>ungroup</button>`}
                      ${groupLocked(r) && html`
                        <button class="chip locked" aria-disabled="true" title=${GROUP_LOCKED} onClick=${(e) => e.stopPropagation()}>ungroup</button>`}
                      ${r.regroup && html`
                        <button class="chip" title="Put back in the group by product it was ungrouped from"
                          onClick=${(e) => { e.stopPropagation(); onRegroup(r.regroup); }}>regroup</button>`}
                      ${r.kind === "group" && r.products && html`
                        <button class="chip merge" title="Merge into one process whose inventory is the union of the members'"
                          onClick=${(e) => { e.stopPropagation(); onMergeGroup(r); }}>merge</button>`}
                      ${r.kind === "merged" && html`<button class="chip merge" title="Split back into the original processes"
                          onClick=${(e) => { e.stopPropagation(); onUnmerge(r); }}>merged ×</button>`}
                      ${r.pinned && html`
                        <button class="chip pin" title="Restored from others, shown despite the cut-off — click to move it back to others"
                          onClick=${(e) => { e.stopPropagation(); onUnpin(r); }}>restored ×</button>`}
                      ${r.replaced && html`
                        <button class="chip merge" title="Supplied by another process — back to the original"
                          onClick=${(e) => { e.stopPropagation(); onRevert(r); }}>replaced ×</button>`}
                      ${movable(r) && (inOthers(r)
                        ? html`<button class="chip pin" title="Restore: move it back from others to the main section, shown in the tree and the chart despite the cut-off"
                            onClick=${(e) => { e.stopPropagation(); onPin([r.id]); }}>restore</button>`
                        : html`<button class="to-others" title="Move to others (out of the tree and the chart)" aria-label="Move to others"
                            onClick=${(e) => { e.stopPropagation(); onMoveToOthers([r.id]); }}>×</button>`)}
                    </span>
                  </div>
                </td>
                ${shown.has("amount") && html`<td class="num" title=${amount}>${amount}</td>`}
                ${shown.has("impact") && html`<td class="num impact">${fmt(r.impacts[0])}</td>`}
                ${shown.has("share") && html`<td class="impact">
                  <div class="share">
                    <div class="track"><div class="fill ${share < 0 ? "neg" : ""}"
                      style=${{ width: `${Math.min(100, Math.abs(share) * 100)}%` }}></div></div>
                    <span>${pct(share)}</span>
                  </div>
                </td>`}
                ${extra.map((c) => html`<td key=${c.id} class="comment" title=${columnText(c, r)}>${columnText(c, r)}</td>`)}
              </tr>
              <//>`;
          })}
        </tbody>
      </table>
      ${columnMenu && html`<${ColumnMenu} at=${columnMenu} columns=${view.columns} onChange=${onColumns} onClose=${() => setColumnMenu(null)}
        onReset=${defaultColumns && (() => onColumns(defaultColumns))} />`}
    </div>`;
}

// ---------------------------------------------------------------- members (others, merged, group rows)
// The **members** tool window of an others, group or merged row: opened like a process's window (right-click, (i),
// Space); a click on a member opens its own window in its place (← comes back). One window for the three kinds of rows,
// whose content differs: an others row lists what it holds (below the cut-off, or moved there by the user), with a
// tick that brings a member back into the tree and the chart (pins it); a merged or group row lists its members (its
// processes, or flows for a group of flows) with their own amounts and impacts, absolute and as a share of the row.
// ``onMember(member)``: a member's window. For an others row: ``rows`` (the tree's), ``cutoff``, ``cutoffBasis``,
// ``pinned`` / ``setPinned``, ``others`` / ``setOthers``, ``view``; for a merged or group row: ``methodInfo``,
// ``actions`` (Merge, Unmerge, Ungroup).
function MembersWindow({ target, win, row, rows = [], rootImpact, onMember, onClose, onBack, ...more }) {
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const { head, footer, help, list } = row.kind === "others" ? othersMembers(row, byId, rows, rootImpact, onMember, more)
    : rowMembers(row, rootImpact, onMember, more);
  return html`
    <${ToolWindow} target=${target} win=${win} label="Members" className="members-window" onClose=${onClose} onBack=${onBack}
      head=${head} footer=${footer}>
      <${Popover} text=${help} label="About the members" />
      ${list}
    <//>`;
}

// The members of an others row: the rows it holds, and the rows of the same parent restored from it (pinned)
function othersMembers(rest, byId, rows, rootImpact, onMember, { cutoff, cutoffBasis, pinned, setPinned, others, setOthers, view }) {
  const parent = byId.get(rest.parent);
  const shownPins = rows.filter((r) => r.parent === rest.parent && r.pinned);
  const items = [...shownPins, ...rest.members].sort((a, b) => Math.abs(b.impacts[0]) - Math.abs(a.impacts[0]));
  const nMoved = rest.members.filter((m) => m.moved).length;
  const nZero = rest.members.filter((m) => !m.moved && m.impacts[0] === 0).length;
  const nCut = rest.members.length - nMoved - nZero;
  const share = (r) => (rootImpact ? r.impacts[0] / rootImpact : 0);
  // Showing = not in others, and pinned in case it is below the cut-off
  function setShown(ids, on) {
    const nextPinned = new Set(pinned), nextOthers = new Set(others);
    ids.forEach((id) => {
      if (on) { nextOthers.delete(id); nextPinned.add(id); } else nextPinned.delete(id);
    });
    setPinned(nextPinned);
    setOthers(nextOthers);
  }
  const reasons = [nCut && `${nCut} ${cutoffReason(cutoff, cutoffBasis)}`,
    nZero && `${nZero} without impact for this method`, nMoved && `${nMoved} moved here by you`].filter(Boolean).join(", ");
  const things = rest.label.includes("flow") ? "flow" : "process";
  return {
    head: { name: html`Others${parent ? html` <span class="muted">under ${shortLabel(parent, byId)}</span>` : ""}`,
      subtitle: `${reasons} · ${fmt(rest.impacts[0])} (${pct(share(rest))})` },
    footer: html`
      <button onClick=${() => setShown(rest.members.map((m) => m.id), true)}>Show all</button>
      <button disabled=${!shownPins.length} onClick=${() => setShown(shownPins.map((m) => m.id), false)}>Hide restored</button>`,
    help: `Tick a ${things} to restore it in the tree and the chart; untick to put it back in others. Click one for its details.`,
    list: html`
      <div class="details-list others">
        <table>
          <tbody>
            ${items.map((r) => {
              const names = rowNames(r, byId, view);
              const amount = rowAmount(r);
              const shown = pinned.has(r.id) && !others.has(r.id);
              return html`
                <tr key=${r.id} class="member" onClick=${(e) => !e.target.closest("input") && onMember(r)}
                    onContextMenu=${(e) => { e.preventDefault(); onMember(r); }}>
                  <td><input type="checkbox" checked=${shown} aria-label="Restore: show in tree and chart" title="Restore: show in tree and chart"
                        onChange=${(e) => setShown([r.id], e.target.checked)} /></td>
                  <td class="name-cell" title=${r.label}>${names.main}${names.qual && html` <span class="loc">${names.qual}</span>`}</td>
                  <td class="reason">${r.moved ? "moved" : r.pinned ? "restored" : r.impacts[0] === 0 ? "no impact" : "cut-off"}</td>
                  <td class="num">${amount}</td>
                  <td class="num">${fmt(r.impacts[0])}</td>
                  <td class="num">${pct(share(r))}</td>
                </tr>`;
            })}
          </tbody>
        </table>
      </div>`,
  };
}

// The members of a merged or group row (processes, or flows for a group of flows): their amounts and impacts, and their
// shares of the row
function rowMembers(row, rootImpact, onMember, { methodInfo, actions }) {
  const parts = [...row.parts].sort((a, b) => Math.abs(b.impacts[0]) - Math.abs(a.impacts[0]));
  // Amounts only add up (and have a share) when every member delivers the same product
  const sameUnit = !!row.unit;
  const total = row.impacts[0];
  const amountOf = (p) => `${fmtAmount(Math.abs(p.amount))} ${unit(p.unit)}${p.waste ? " treated" : ""}`;
  const things = parts.some((p) => p.index === undefined) ? "flows" : "processes";
  const kind = row.kind === "merged" ? "Merged" : "Group";
  return {
    head: { name: html`${row.custom || row.label} <span class="tag-chip">${kind.toLowerCase()}</span>`,
      subtitle: `${parts.length} ${things} · ${fmt(total)} ${methodInfo.unit} (${pct(rootImpact ? total / rootImpact : 0)} of the total)` },
    footer: actions,
    help: `Each member's amount and impact, and its share of the ${kind.toLowerCase()} row.${sameUnit ? "" : ` The ${things} differ in kind: amounts do not add up.`} Click one for its details.`,
    list: html`
      <div class="details-list parts">
        <table>
          <thead><tr>
            <th>${things === "processes" ? "Process" : "Flow"}</th><th class="num">amount</th><th class="num pct">share</th>
            <th class="num">${methodInfo.unit}</th><th class="num pct">share</th>
          </tr></thead>
          <tbody>
            ${parts.map((p) => html`
              <tr key=${p.index ?? `f${p.flow}`} class="member" onClick=${() => onMember(p)}
                  onContextMenu=${(e) => { e.preventDefault(); onMember(p); }}
                  title=${p.flow !== undefined ? `${p.name} | ${p.location}` : `${p.reference_product} | ${p.name} | ${p.location}`}>
                <td class="name-cell">${p.name} <span class="loc">${p.location}</span></td>
                <td class="num">${amountOf(p)}</td>
                <td class="num pct">${sameUnit && row.amount ? pct(p.amount / row.amount) : "–"}</td>
                <td class="num">${fmt(p.impacts[0])}</td>
                <td class="num pct">${total ? pct(p.impacts[0] / total) : "–"}</td>
              </tr>`)}
          </tbody>
          <tfoot><tr>
            <td class="name-cell">${kind}</td>
            <td class="num">${sameUnit ? amountOf(row) : ""}</td><td class="num pct">${sameUnit ? "100%" : ""}</td>
            <td class="num">${fmt(total)}</td><td class="num pct">100%</td>
          </tr></tfoot>
        </table>
      </div>`,
  };
}

function SaveMenu({ disabled, onSave, onLoad, onCopy, onDefaults, icon }) {
  const file = useRef(null);
  return html`
    <span class="split">
      <button disabled=${disabled} onClick=${onSave} aria-label="Save the view" title="Save the view: process, tree, settings, rules, methods">${icon ? html`<${DiskIcon} />` : "Save"}</button>
      <${MenuButton} className="split-arrow" label="▾" title="Load a view, copy it" menuLabel="View" items=${[
        { label: "Load view…", run: () => file.current.click() },
        { label: "Copy view as JSON", disabled, run: onCopy },
        ...(onDefaults ? [{ separator: true }, { label: "Default settings", run: onDefaults,
          title: "As at a first start: list, no cut-off, nothing grouped, direct emissions organised by compartment, full names, no colours, three columns; climate change as method, its family shown together, the default rules; the left sidebar closed, the sidebars' widths fitted to the window" }] : []),
      ]} />
      <input type="file" accept=".json,application/json" ref=${file} style="display:none" aria-label="View file"
             onChange=${(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) onLoad(f); }} />
    </span>`;
}

// ---------------------------------------------------------------- view bar (group by, organize, colours)
// The headers say what the buttons are for, so the buttons are one word
// The colours under Color by, at most this many (the Settings dialog lists them all)
const LEGEND_MAX = 14;
// ``legend``: the colours in use in the tree (colorLegend); ``onPick(key, colour)``: a colour picked; ``onColours``: the Settings dialog;
// ``section``: only that one (organize, group, color, rows: a section of the view options strip), else all of them
function ViewBar({ view, setView, fields = [], legend = [], onPick = () => {}, onColours = () => {}, section }) {
  const set = (patch) => setView({ ...view, ...patch });
  const toggle = (key, label, title, on = !!view[key]) => html`
    <button class=${on ? "primary" : ""} onClick=${() => set({ [key]: !on })} aria-pressed=${on} title=${title}>${label}</button>`;
  // One grouping of the processes and one of the flows (the first would leave nothing to the next): choosing one replaces
  // the other, choosing it again switches it off
  const byProcesses = groupingOf(view).processes, byFlows = groupingOf(view).flows;
  const groupProcesses = (k) => set(processGrouping(byProcesses === k ? null : k));
  const groupFlows = (k) => set(flowGrouping(byFlows === k ? null : k));
  const organize = (key, k) => set({ [key]: view[key] === k ? "none" : k });
  const choice = (on, label, title, run) => html`
    <button class=${on ? "primary" : ""} onClick=${run} aria-pressed=${on} title=${title}>${label}</button>`;
  const item = (on, label, run, title) => ({ key: label, label: `${on ? "✓ " : "   "}${label}`, run, title });
  // The By… menus show what they apply
  const groupMore = [byProcesses && byProcesses !== "product" && fieldLabel(byProcesses, false), ["compartment", "subcompartment"].includes(byFlows) && FLOW_FIELD_LABELS[byFlows]].filter(Boolean);
  const processFields = ["location", ...recordedFields(fields)];  // what Organise by and Color by offer of the processes
  const organizeMore = [view.organize && !["none", "type"].includes(view.organize) && fieldLabel(view.organize, false),
    ["subcompartment", "type"].includes(view.organizeFlows) && `flows: ${ORGANIZE_FLOWS[view.organizeFlows].toLowerCase()}`].filter(Boolean);
  const moreLabel = (chosen) => (chosen.length ? `By ${chosen.join(", ")} ▾` : "By…");
  const colorMode = colorModeOf(view);
  const colorBy = (mode) => set(colorMode === mode ? { groupColors: false } : { colorBy: mode, groupColors: true });
  const colorMore = !["none", "group", "type"].includes(colorMode) ? [fieldLabel(colorMode, false)] : [];
  const shownLegend = legend.slice(0, LEGEND_MAX);
  const sections = {
    organize: html`
      <div class="view-group" role="group" aria-label="Organise by">
        <span class="view-group-label">Organise by</span>
        ${choice(view.organize === "type", ORGANIZE.type, ORGANIZE_HINTS.type, () => organize("organize", "type"))}
        ${choice(view.organizeFlows === "compartment", ORGANIZE_FLOWS.compartment, ORGANIZE_FLOWS_HINTS.compartment, () => organize("organizeFlows", "compartment"))}
        <${MenuButton} label=${moreLabel(organizeMore)} className=${organizeMore.length ? "primary" : ""}
          title="Headings in the list, without grouping: one choice for the processes and one for the direct emissions"
          items=${[
            ...processFields.map((k) => item(view.organize === k, organizeLabel(k), () => organize("organize", k), ORGANIZE_HINTS[k])),
            ...["subcompartment", "type"].map((k) => item(view.organizeFlows === k, `${ORGANIZE_FLOWS[k]} (flows)`, () => organize("organizeFlows", k), ORGANIZE_FLOWS_HINTS[k])),
          ]} />
      </div>`,
    group: html`
      <div class="view-group" role="group" aria-label="Group by">
        <span class="view-group-label">Group by</span>
        ${toggle("groupByRules", "Rules", "By your rules (the Rules panel)", view.groupByRules !== false)}
        ${choice(byProcesses === "product", "Product", "Suppliers of one product", () => groupProcesses("product"))}
        ${choice(byFlows === "name", "Substance", "Flows of a substance", () => groupFlows("name"))}
        <${MenuButton} label=${moreLabel(groupMore)} className=${groupMore.length ? "primary" : ""}
          title="Group by another criterion: location, activity type, compartment… One for the processes and one for the flows: a second one would find nothing left to group"
          items=${[
            ...fields.map((f) => item(byProcesses === f, fieldLabel(f, false), () => groupProcesses(f))),
            ...["compartment", "subcompartment"].map((f) => item(byFlows === f, `${FLOW_FIELD_LABELS[f][0].toUpperCase()}${FLOW_FIELD_LABELS[f].slice(1)} (flows)`, () => groupFlows(f))),
          ]} />
      </div>`,
    color: html`
      <div class="view-group" role="group" aria-label="Color by">
        <span class="view-group-label">Color by</span>
        ${choice(colorMode === "group", COLOR_MODES.group, COLOR_HINTS.group, () => colorBy("group"))}
        ${choice(colorMode === "type", COLOR_MODES.type, COLOR_HINTS.type, () => colorBy("type"))}
        <${MenuButton} label=${moreLabel(colorMore)} className=${colorMore.length ? "primary" : ""}
          title="Colour by another criterion: location, a field of the processes, compartment. One at a time"
          items=${[...processFields, "compartment"].map((k) => item(colorMode === k, `${colorModeLabel(k)}${k === "compartment" ? " (flows)" : ""}`, () => colorBy(k), COLOR_HINTS[k]))} />
      </div>
      ${colorMode !== "none" && html`
        <div class="color-legend" aria-label="Colours in use">
          ${shownLegend.map((c) => html`
            <label key=${c.key} title=${`${c.name}: click to change its colour`}>
              <input type="color" class="swatch" value=${colorHex(c.color)} onInput=${(e) => onPick(c.key, e.target.value)} aria-label=${`Colour of ${c.name}`} />${c.name}</label>`)}
          ${legend.length > LEGEND_MAX && html`<span class="muted">+${legend.length - LEGEND_MAX} more</span>`}
          ${legend.length === 0 && html`<span class="muted">${colorMode === "group" ? "No rule matches these rows." : "Nothing to colour in these rows."}</span>`}
          <button class="link" onClick=${onColours} title="The palette, and every colour picked">Colours…</button>
        </div>`}`,
    rows: html`
      <div class="view-group" role="group" aria-label="Rows">
        <span class="view-group-label">Rows</span>
        ${toggle("hideOthers", "Hide others", "No others rows in the tree")}
        ${toggle("collapseSingletons", "Collapse singletons", "A process made of only one process (a market of one supplier…) shows as that process, down the chain")}
      </div>`,
  };
  return html`<div class="view-bar">${section ? sections[section] : Object.values(sections)}</div>`;
}

// ---------------------------------------------------------------- view options strip
// The displays of the tree: [key, label, hint]
const DISPLAYS = [["list", "List", "Table"], ["graph", "Graph", "Boxes"], ["sankey", "Sankey", "Bands"]];
// The sections of the view options, in the strip's order
const VIEW_SECTIONS = [["display", "Display"], ["cutoff", "Cut-off"], ["organize", "Organise by"], ["group", "Group by"],
  ["color", "Color by"], ["rows", "Rows"]];
// What each section of the view options is set to: a list of short names (empty: nothing chosen)
function viewSettings(view, display, cutoffText) {
  const grouping = groupingOf(view), colorMode = colorModeOf(view);
  const flowField = (f) => `${FLOW_FIELD_LABELS[f][0].toUpperCase()}${FLOW_FIELD_LABELS[f].slice(1)} (flows)`;
  const settings = {
    display: [DISPLAYS.find(([k]) => k === display)?.[1] ?? DISPLAYS[0][1]],
    cutoff: [cutoffText],
    organize: [view.organize && view.organize !== "none" && organizeLabel(view.organize), ORGANIZE_FLOWS[view.organizeFlows] && `${ORGANIZE_FLOWS[view.organizeFlows]} (flows)`],
    group: [view.groupByRules !== false && "Rules",
      grouping.processes && (grouping.processes === "product" ? "Product" : fieldLabel(grouping.processes, false)),
      grouping.flows && (grouping.flows === "name" ? "Substance" : flowField(grouping.flows))],
    color: [colorMode !== "none" && colorModeLabel(colorMode)],
    rows: [view.hideOthers && "Hide others", view.collapseSingletons && "Collapse singletons"],
  };
  return Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, v.filter(Boolean)]));
}
// The view options of a process tab, at the top of its Explore panel: one line of icons, one per section (its tip names
// it and what it is set to; the display's icon is the display shown, the cut-off's shows its value, a dot marks a
// section where something is chosen). A click on an icon shows that section's choices under the line, one section at
// a time; a click again or Esc hides them. ``display``, ``setDisplay``; ``cutoff``: the controls of the cut-off, ``cutoffText``
// its value ("1 %"); ``actions``: Reset and Save ▾, at the end of the line; ``bar``: the props of ``ViewBar`` (the other
// sections); ``strip``: a ref to the strip (its tree focuses it: key v). *Display* has, for the list, its *Columns ▾*
// (``defaultColumns``: what the menu's *Default columns* shows)
function ViewStrip({ display, setDisplay, cutoff, cutoffText, actions, bar, strip, defaultColumns }) {
  const [open, setOpen] = useState(null);
  const [columnMenu, setColumnMenu] = useState(null);  // where the columns menu of the list is open: { x, y }
  const openColumns = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    setColumnMenu({ x: box.left, y: box.bottom + 2 });
  };
  const setColumns = (columns) => bar.setView({ ...bar.view, columns });
  const settings = viewSettings(bar.view, display, cutoffText);
  const summary = (key) => settings[key].join(", ");
  const label = (key) => VIEW_SECTIONS.find(([k]) => k === key)[1];
  const keys = (e) => {
    if (e.key !== "Escape" || !open) return;
    e.preventDefault(); e.stopPropagation();
    strip.current?.querySelector(`[data-section="${open}"]`)?.focus();
    setOpen(null);
  };
  const panel = {
    display: html`
      <div class="view-group" role="group" aria-label="Display">
        <span class="view-group-label">Display</span>
        <span class="segmented">
          ${DISPLAYS.map(([k, name, hint]) => html`
            <button key=${k} class=${display === k ? "primary" : ""} aria-pressed=${display === k} title=${hint} onClick=${() => setDisplay(k)}>
              <${ViewIcon} name=${k} /> ${name}</button>`)}
        </span>
        ${display === "list" && html`<button aria-haspopup="menu" title="The columns of the list (also: right-click its headers)"
          onClick=${openColumns}>Columns ▾</button>`}
      </div>`,
    cutoff: html`
      <div class="view-group" role="group" aria-label="Cut-off">
        <span class="view-group-label">Cut-off</span>
        ${cutoff}
      </div>`,
  }[open] || (open && html`<${ViewBar} ...${bar} section=${open} />`);
  return html`
    <div class="view-strip-box" ref=${strip} onKeyDown=${keys}>
      <div class="view-strip" role="toolbar" aria-label="View options">
        ${VIEW_SECTIONS.map(([key, name]) => html`
          <button key=${key} data-section=${key} onClick=${() => setOpen((o) => (o === key ? null : key))}
            class=${`view-strip-icon${open === key ? " open" : ""}${!["display", "cutoff"].includes(key) && settings[key].length ? " set" : ""}`}
            aria-expanded=${open === key} aria-label=${name} title=${`${name}: ${summary(key) || "none"}`}>
            <${ViewIcon} name=${key === "display" ? display : key} />
            ${key === "cutoff" && html`<span class="view-strip-value">${cutoffText}</span>`}
          </button>`)}
        <span class="spacer"></span>
        ${actions}
      </div>
      ${open && html`<div class="view-strip-panel" role="group" aria-label=${label(open)}>${panel}</div>`}
      ${columnMenu && html`<${PagePortal}>
        <${ColumnMenu} at=${columnMenu} columns=${bar.view.columns} onChange=${setColumns} onClose=${() => setColumnMenu(null)}
          onReset=${defaultColumns && (() => setColumns(defaultColumns))} />
      <//>`}
    </div>`;
}

// ---------------------------------------------------------------- breadcrumb
// The steps of the tree, at the foot of Explore: the process it started from, then each change of the tree (merge,
// group, others, pin, cut-off, rename, reset…). ``crumbs``: { label, detail, target, ahead }, ``target`` the count of
// steps after it; ``at``: the target of the tree shown; ``onGo(crumb)``: back or forward to it. The steps undone are ahead
// (greyed) until the next change. The oldest fold into "… (n)" (a menu) when the strip has no room for them.
const CRUMB_WIDTH = 110;  // px: about one crumb and its separator
function Breadcrumb({ crumbs, at, onGo }) {
  const box = useRef(null);
  const [room, setRoom] = useState(6);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setRoom(Math.max(3, Math.floor(el.clientWidth / CRUMB_WIDTH))));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const folded = crumbs.length > room ? crumbs.slice(0, crumbs.length - room + 1) : [];
  const shown = crumbs.slice(folded.length);
  const crumb = (c) => html`
    <button key=${c.target} class=${`crumb${c.target === at ? " current" : ""}${c.ahead ? " ahead" : ""}`}
      aria-current=${c.target === at ? "step" : undefined} title=${`${c.detail}${c.target === at ? "" : c.ahead ? " (undone: click to redo)" : " (click to go back to it)"}`}
      onClick=${() => c.target !== at && onGo(c)}>${c.label}</button>`;
  return html`
    <nav class="breadcrumb" ref=${box} aria-label="Steps of the tree">
      ${folded.length > 0 && html`<${MenuButton} label=${`… (${folded.length})`} className="crumb" title="The earlier steps" menuLabel="Earlier steps"
        items=${folded.map((c) => ({ key: c.target, label: c.label, title: c.detail, checked: c.target === at, run: () => c.target !== at && onGo(c) }))} />`}
      ${shown.map((c, i) => html`${(i > 0 || folded.length > 0) && html`<span class="crumb-sep" aria-hidden="true">›</span>`}${crumb(c)}`)}
    </nav>`;
}
