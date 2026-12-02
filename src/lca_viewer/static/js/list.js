// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The list (glossary 1.4, U3, U6): `ListView`, its columns, filter box, marks, share gauges, row gestures (`dblUse`, `pointOf`, `rowHint`).
import { Fragment, createContext, h } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { count, fmt, pct, unit } from "./format.js";
import { loadPreference, savePreference } from "./prefs.js";
import { newCondition, NUMBER_OPS, OPS } from "./query.js";
import {
  bothDefaults, countConditions, DefaultsMenu, describeGroup, emptyGroup, FilterGroup, groupTest, newSortKey, restoredGroup, restoredSort, SortEditor,
  storedGroup, storedSort, useDefault
} from "./filters.js";
import { Chevron } from "./icons.js";
import { resizable } from "./column-resize.js";
import { PagePortal } from "./overlays.js";
import { ColumnMenu } from "./tree.js";

export {
  chooseColumns, columnShown, dblUse, listCell, ListColumnsContext, ListView, NameCell, NO_CHOICE, pointOf, readColumnChoice,
  rowHint, saveColumnChoice, ShareGauge, toggled
};

// The gestures of a row (the same in the tree, its graph and the lists of the windows): a click selects, a right-click
// opens its window (as Space), a double-click uses it in the tab (as Enter), Ctrl/⌘ + double-click in a new tab (as
// Ctrl/⌘+Enter). ``use(inTab, e)``; the second click does not select the text.
const dblUse = (use) => (use ? {
  onDblClick: (e) => { e.stopPropagation(); use(e.ctrlKey || e.metaKey, e); },
  onMouseDown: (e) => { if (e.detail > 1) e.preventDefault(); },
} : {});
// Where a gesture on a row happened, for the window it opens: the pointer, else (a key) the right of the row
const pointOf = (e) => {
  if (e?.clientX || e?.clientY) return [e.clientX, e.clientY];
  const r = e?.currentTarget?.getBoundingClientRect?.() || e?.target?.getBoundingClientRect?.();
  return r ? [Math.round(r.left + r.width / 2), r.top] : [Math.round(window.innerWidth / 3), 96];
};
// The tooltip line of a row's name: what its gestures do
const rowHint = (open, use) => [open && "Right-click or Space: its window", use && "Double-click or Enter: use it in this tab (Ctrl/⌘: in a new tab)"]
  .filter(Boolean).join(" · ");
// ---------------------------------------------------------------- lists
// The **list** (docs/glossary.md): one component for every list of the page, so that they look and work alike: the
// filter box above the table, at its left, with the builder of its conditions (``FilterGroup``, filters.js: on the columns, as in
// the search, in groups that match all, any or none of their conditions) and its sort keys (``SortEditor``), both under the
// toolbar; a header that sorts (click; again: the other way) and chooses the columns shown (right-click, or the Columns button:
// ``ColumnMenu``); rows of one height; numbers right-aligned with their unit in a column of its own; shares as gauges; sections;
// a mark column; the empty state, how many rows are shown and *Show all* under it; the defaults the user saves for the list
// (``DefaultsMenu``, under ``columnsKey``). The gestures of a row (``dblUse``): a click selects it; its right-click (or
// Space) opens the window of what it is (``onOpen``); its double-click (or Enter) uses it in the tab, with Ctrl/⌘ in a
// new tab (``onUse(row, inTab)``); its (i) (or i) the exchange it stands for (``onInfo``), and only that. ↑/↓ move between
// the rows (in a window, ``windowKeys`` takes over at the ends of the list).
// ``columns``: { key, label, title?, kind?: "num" | "unit" | "share" | "text" | "chip" (no column of its own: drawn after
//   the name, as a location) | "actions" (buttons) (the first column is the name: its (i), ``chip(row)`` after it),
//   value(row, …), cell?(row, …): its content, format?: of a number, tip?(row): its title, width?: px, sort?: false,
//   name?: its name in words when its label is more (the column menu, the conditions), hidden?: hidden until chosen,
//   optional?: false, always shown }. ``columnsKey``: where the browser keeps the columns chosen (one per list), and the
//   list's saved default (its conditions and sort keys, ``DefaultsMenu``; ``ownerDefaults``: what ``useDefault`` returned
//   to the list's owner, saved and reset by the same menu).
//   ``rows``, ``rowKey(row)``, ``rowClass?(row)``, ``rowProps?(row)``: more attributes of a
//   row (drop targets, a title); ``pinned?(row)``: rows kept on top whatever the order and filter (the current process
//   of *Alternatives*), ``match?(row)``: the text the filter box searches (by default the text columns), ``query`` /
//   ``setQuery``: the filter box's text, when its owner needs it too (a filter made by the server). ``filter``: show the
//   filter box and its toolbar (default: more than 8 rows; ``false``: none), ``filterOff``: the box and toolbar hidden
//   by the user (*Projects*): what they hold filters nothing until shown again; ``filterLabel``: its placeholder; ``empty``: the text of an empty list;
//   ``limit``: rows drawn before *Show all*; ``more``: a line under the list (e.g. *Show all n*: rows the server did not
//   send); ``foot``: rows of a table foot (a total), or ``foot(columns)`` of the columns shown. ``renderRow?(row)``: a row
//   of its own (``ProcessRow``: rows that expand, drawn with the columns shown: ``ListColumnsContext``); ``below?(row, selected)``: rows drawn under a row (what the row selected is made of, a form); ``tools``: beside the filter
//   box; ``drag?(row)``: what a row drags. ``selected`` / ``onSelect(row)``: the row selected (a
//   click), when its owner needs it; ``selectable``: false for a list whose rows are no objects (storage: no selection).
//   ``hint``: the tooltip line of the gestures, when they do something else than open and use (the impact models); or
//   ``hint(row)``, when it depends on the row.
//   ``nameWidth``: the room of the name column, in the table's least width. ``initial``: the sort at first, { key, desc }. ``onSide?(row, right)``: → and ← on a row
//   (a row that folds: the folder tree).
// **Rows of a row** (``nested?``: { rows(row): the rows it holds, or null; open(row); toggle(row, open) }): a chevron
// before its name, the rows it holds indented under it while open, with the gestures of any row; → unfolds it (unfolded:
// goes to its first row), ← folds it, Enter toggles; ← on one of its rows goes to it.
// **Rows made one** (``combine?``: { actions: [{ id, label, result: what it makes, in words }], takes(row): a row it may
// take, note: which rows are listed, run(id, rows, words) }): buttons after *Filter* that give the rows matching the
// filter to the owner, with the filter in words, then clear the filter; disabled without a filter or under two rows
// (their tooltip says why). The owner makes the rows: the list keeps none of it.
// **Sections** (``sections?(rows)``: [{ key, label, items, cells?: cells after the title ({ [column key]: a cell }, under
//   the columns shown), parent?, depth?: nested sections (the key of the section above, its depth 1, 2, …: given in
//   reading order, a parent before its children, a parent may have no items; a section is not drawn while one of its
//   ancestors is folded; its rows and header are indented by its depth), count?: what the header says
//   while folded, actions?: at the right of the header, lead?: a line before its rows (a form), more?: a line after
//   them, open?: kept open, className?, props?: more attributes of the header }], ``noun``: what a section counts): a header bar, the title then the chevron, the count
//   only while folded, the rows in a box joined to the bar. Its header is a stop of ↑/↓: → unfolds it (unfolded: goes to
//   its first row), ← folds it, Space or Enter toggles; ← on a row goes to its header. Folded or open: ``isFolded(key)``
//   / ``onFold(key)`` when the owner keeps it (in the browser), else kept here, ``foldedAtFirst?(key)`` at first. While
//   the filter box has text every section is open, but those folded during this filter.
// The **mark** (``mark``: { kind: "tick" | "cycle", state(row): "off" | "on" (a tick) | "ticked" | "main" (a cycle) |
//   null (no mark), step(row), setAll?(rows, on): a tick on each section header (and on the column's header) that ticks
//   all its rows (partly ticked: –), title?(row), label?(row) }): the box at the left of a row that chooses it; x steps
//   it (on a section header: ticks all its rows).
const LIST_WIDTHS = { num: 84, unit: 84, share: 104 };
function ShareGauge({ value }) {
  const v = Math.max(-1, Math.min(1, value || 0));
  return html`<span class="share-cell"><span class="share-gauge"><i class=${v < 0 ? "negative" : ""} style=${{ width: `${Math.abs(v) * 100}%` }}></i></span>
    <span class="share-pct">${pct(value || 0)}</span></span>`;
}
// A **mark**: a *tick* ("off", "on"; "some": the header of a section partly ticked, –) or a *cycle* ("off" → "ticked" ✓ →
// "main" ★ → "off": the impact models shown together and the main one, the compared tabs and the baseline)
const MARK_SIGNS = { off: "", on: "✓", some: "–", ticked: "✓", main: "★" };
function Mark({ kind = "tick", state = "off", title, label, onStep, disabled }) {
  return html`<button type="button" class=${`row-mark ${kind} ${state}`} disabled=${disabled} title=${title} aria-label=${label}
    aria-pressed=${kind === "tick" ? (state === "some" ? "mixed" : String(state === "on")) : undefined}
    onClick=${(e) => { e.stopPropagation(); onStep?.(e); }} onDblClick=${(e) => e.stopPropagation()}
    onMouseDown=${(e) => e.stopPropagation()}>${MARK_SIGNS[state] ?? ""}</button>`;
}
// The state of the tick of several rows: "on" when all are marked, "some", else "off"
const tickOf = (rows, state) => {
  const n = rows.filter((r) => (state(r) || "off") !== "off").length;
  return n === 0 ? "off" : n === rows.length ? "on" : "some";
};
// A cell after the name, by the kind of its column (shared with ``ProcessRow``)
function listCell(c, r, ...context) {
  const v = c.value(r, ...context);
  const content = c.cell ? c.cell(r, ...context)
    : c.kind === "num" ? (v == null || Number.isNaN(v) ? html`<span class="muted">–</span>` : (c.format || fmt)(v))
    : c.kind === "share" ? (v == null ? "" : html`<${ShareGauge} value=${v} />`)
    : v ?? "";
  const tip = c.tip ? c.tip(r, ...context) : !c.kind || c.kind === "unit" || c.kind === "text" ? (typeof v === "string" ? v : undefined) : undefined;
  return html`<td key=${c.key} class=${c.kind || "text"} title=${tip}>${content}</td>`;
}
// The name of a row: its (i) (the exchange it stands for), the name, a chip after it. The name is no link: a click
// selects the row, a right-click opens its window, a double-click uses it (``dblUse``), which ``hint`` tells in the tooltip
function NameCell({ content, chip, title, hint, depth = 0, toggle, onInfo, infoTitle = "The exchange: amount, comment, uncertainty, pedigree (i)" }) {
  return html`
    <td class="name" title=${[title, hint].filter(Boolean).join("\n") || undefined}>
      <span class="name-cell" style=${depth ? { paddingLeft: `${depth * 16}px` } : null}>
        ${toggle}
        ${onInfo && html`<button type="button" class="info-btn" title=${infoTitle} aria-label="The exchange"
          onClick=${(e) => { e.stopPropagation(); onInfo(e); }}>i</button>`}
        <span class="name-text">${content}</span>
        ${chip}
      </span></td>`;
}
// The columns of a list that can be hidden (right-click on the headers: ``ColumnMenu``): any but the first (the name),
// but those with no header (buttons) and those ``optional: false``
const choosable = (c, i) => i > 0 && c.optional !== false && c.kind !== "actions" && c.label !== "" && c.label != null;
// The first words of a header that holds more than words (a unit)
const wordsOf = (node) => (node == null || typeof node === "boolean" ? "" : typeof node === "string" || typeof node === "number" ? String(node).trim()
  : Array.isArray(node) ? node.map(wordsOf).find(Boolean) || "" : wordsOf(node.props?.children));
// The name of a column in words (the column menu, the fields of the conditions)
const columnName = (c) => c.name ?? (typeof c.label === "string" ? c.label : wordsOf(c.label) || c.key);
// The columns chosen in a list, kept in the browser under its ``columnsKey`` (none: while the list is drawn) as
// { shown: [keys], hidden: [keys] }: a column that comes and goes (those of a product system) keeps its choice, and one
// chosen in neither is shown unless it is ``hidden`` at first. An array is the columns shown, the others hidden (as the
// Exchanges panel kept them before, ``exchangeColumns``).
const NO_CHOICE = { shown: [], hidden: [] };
function readColumnChoice(key) {
  if (!key) return NO_CHOICE;
  try {
    const kept = JSON.parse(loadPreference(key, "null"));
    if (Array.isArray(kept)) return { shown: kept, hidden: null };
    if (Array.isArray(kept?.shown) && Array.isArray(kept?.hidden)) return kept;
  } catch { /* not kept, or not readable */ }
  return NO_CHOICE;
}
const columnShown = (choice, c) => (choice.shown.includes(c.key) ? true : choice.hidden === null || choice.hidden.includes(c.key) ? false : !c.hidden);
// The choice after the column menu: ``keys`` shown among ``options`` (the columns there now), the others kept
const chooseColumns = (choice, options, keys) => {
  const all = options.map((c) => c.key);
  const others = (list) => (list || []).filter((k) => !all.includes(k));
  return { shown: [...others(choice.shown), ...keys], hidden: [...others(choice.hidden), ...all.filter((k) => !keys.includes(k))] };
};
// A choice kept for a list, from its columns menu or from Settings › View options: the lists drawn under that key follow
const COLUMNS_EVENT = "lca:list-columns";
function saveColumnChoice(key, choice) {
  savePreference(key, JSON.stringify(choice));
  window.dispatchEvent(new CustomEvent(COLUMNS_EVENT, { detail: key }));
}
// The columns a list draws, after its choice: ``ProcessRow`` draws its cells with them
const ListColumnsContext = createContext(null);

// The **filter** of a list: the box (the words typed, all the text columns: ``ANY_TEXT``, ``match``), and the conditions
// of its builder (``FilterGroup``, filters.js) on its columns, those of the search (``Condition``). The field of a condition
// is a column, or ``ANY_TEXT``; a number column takes <, >, =… (a share in %), the unit (is, is not, is one of), a text column
// (contains, is, is one of…); the (i) of a column lists its values in the rows.
const ANY_TEXT = "*";
const UNIT_OPS = OPS.filter(([op]) => ["eq", "ne", "in"].includes(op));
const isNumberColumn = (c) => c?.kind === "num" || c?.kind === "share";
// The fields of the conditions of a list (``databaseSchema`` for the search's): its columns ``fields``
function listSchema(fields) {
  const byKey = new Map(fields.map((c) => [c.key, c]));
  const of = (f) => byKey.get(f);
  const next = fields.find(isNumberColumn) || fields[1] || fields[0];
  return {
    label: (f) => (f === ANY_TEXT ? "any text column" : of(f) ? columnName(of(f)) : f),
    ops: (f) => (f === ANY_TEXT ? [["contains", "contains"]] : isNumberColumn(of(f)) ? NUMBER_OPS : of(f)?.kind === "unit" ? UNIT_OPS : OPS),
    number: (f) => isNumberColumn(of(f)),
    short: (f) => of(f)?.kind === "unit",
    classes: () => false,
    help: (f) => !!of(f) && !isNumberColumn(of(f)),
    next: () => (next ? newCondition(next.key, isNumberColumn(next) ? "gt" : next.kind === "unit" ? "eq" : "contains") : newCondition(ANY_TEXT)),
    placeholder: (f) => (of(f)?.kind === "share" ? "%" : undefined),
  };
}
// The values of a column in the rows (the (i) of a condition, the suggestions of its box): { items: [{ value, count }], total }
function columnValues(rows, column, text, limit) {
  const counts = new Map();
  const t = text.trim().toLowerCase();
  if (column && !isNumberColumn(column)) for (const r of rows) {
    const v = column.value(r);
    if (v == null || v === "" || typeof v === "object") continue;
    const s = String(v);
    if (!t || s.toLowerCase().includes(t)) counts.set(s, (counts.get(s) || 0) + 1);
  }
  const items = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, n]) => ({ value, count: n }));
  return { items: items.slice(0, limit), total: items.length, named: false };
}
// A condition as a test of the rows; null: it has no value yet (or none that reads) and keeps every row. "=" and "≠" on a
// number are to the digits typed ("= 0.12": what shows as 0.12)
function listTest({ field, op, value }, column, textOf) {
  const typed = value.trim();
  if (!typed) return null;
  if (field === ANY_TEXT) {
    const words = typed.toLowerCase().split(/\s+/);
    return (r) => { const t = textOf(r).toLowerCase(); return words.every((w) => t.includes(w)); };
  }
  if (!column) return null;
  if (isNumberColumn(column)) {
    const x = Number(typed.replace(",", "."));
    if (Number.isNaN(x)) return null;
    const scale = column.kind === "share" ? 100 : 1;
    const decimals = /e/i.test(typed) ? null : (typed.split(/[.,]/)[1] || "").length;
    const same = (v) => (decimals === null ? Math.abs(v - x) <= Math.abs(x) * 1e-9 : Math.abs(v - x) < 0.5 * 10 ** -decimals);
    return (r) => {
      const raw = column.value(r);
      if (raw == null || Number.isNaN(raw)) return op === "ne";
      const v = raw * scale;
      return { lt: v < x, le: v <= x, gt: v > x, ge: v >= x, eq: same(v), ne: !same(v) }[op] ?? true;
    };
  }
  const t = typed.toLowerCase();
  const text = (r) => String(column.value(r) ?? "").toLowerCase();
  if (op === "regex") {
    let re;
    try { re = new RegExp(typed, "i"); } catch { return null; }
    return (r) => re.test(String(column.value(r) ?? ""));
  }
  if (op === "in") { const list = t.split(",").map((v) => v.trim()).filter(Boolean); return (r) => list.includes(text(r)); }
  if (op === "eq") return (r) => text(r) === t;
  if (op === "ne") return (r) => text(r) !== t;
  if (op === "startswith") return (r) => text(r).startsWith(t);
  const words = t.split(/\s+/);
  return (r) => { const s = text(r); return words.every((w) => s.includes(w)); };
}
// A condition in words (the name of what the filter takes): the words typed, or "Share > 5 %", "Location is CH"
function conditionWords({ field, op, value }, column) {
  const typed = value.trim();
  if (field === ANY_TEXT) return typed;
  const sign = (isNumberColumn(column) ? NUMBER_OPS : OPS).find(([key]) => key === op)?.[1] ?? op;
  return `${columnName(column)} ${sign} ${typed}${column.kind === "share" ? " %" : ""}`;
}
// The filter in words: the box's and those of the conditions in use
function filterWords(text, conditions, byKey, textOf) {
  const box = text.trim();
  const rest = describeGroup(conditions, (c) => (listTest(c, byKey.get(c.field), textOf) ? conditionWords(c, byKey.get(c.field)) : null), !!box);
  return [box, rest].filter(Boolean).join(" and ");
}
const toggled = (set, k) => { const next = new Set(set); next.has(k) ? next.delete(k) : next.add(k); return next; };
function ListView({ columns: given, rows, rowKey, rowClass, rowProps, pinned, match, query, setQuery, filter, filterLabel = "Filter…",
  empty = "Nothing to list.", limit = null, more, foot, sections, noun = "row", renderRow, below, onOpen, onInfo, hasInfo = () => true,
  onUse, tools, drag, initial, className = "", columnsKey, ownerDefaults, mark, selected, onSelect, selectable = true,
  isFolded, onFold, foldedAtFirst, nameWidth = 180, hint: rowTip, onSide, infoButton = true, rowIndent = 0, combine, nested, filterOff }) {
  // The conditions and the sort keys: the default in force (what the user saved for this list, else the built-in one: the
  // sort ``initial``, no condition), kept as they are changed
  const defaults = useDefault(columnsKey ? `list.${columnsKey}` : null,
    { filter: { combinator: "all", items: [] }, sort: initial?.key ? [{ key: initial.key, desc: !!initial.desc }] : [] },
    { toLive: (saved) => ({ filter: restoredGroup(saved?.filter), sort: restoredSort(saved?.sort) }),
      toStored: (v) => ({ filter: storedGroup(v.filter), sort: storedSort(v.sort) }) });
  const { filter: conditions, sort } = defaults.value;
  const setConditions = (next) => defaults.setValue((v) => ({ ...v, filter: next }));
  const setSort = (next) => defaults.setValue((v) => ({ ...v, sort: next }));
  // The columns shown (right-click on the headers, or the Columns button: ``ColumnMenu``), kept under ``columnsKey``
  const [choice, setChoice] = useState(() => readColumnChoice(columnsKey));
  const [columnMenu, setColumnMenu] = useState(null);  // where the column menu is open: { x, y }
  const [panel, setPanel] = useState(null);  // the panel under the toolbar: "filter", "sort", or none (a closed panel still applies)
  const options = given.filter(choosable);
  const visible = given.filter((c, i) => !choosable(c, i) || columnShown(choice, c));
  const columns = visible.filter((c) => c.kind !== "chip");  // the table's columns; the chips go after the name
  const chips = visible.filter((c) => c.kind === "chip");
  const choose = (next) => { setChoice(next); if (columnsKey) saveColumnChoice(columnsKey, next); };
  useEffect(() => {
    if (!columnsKey) return;
    const follow = (e) => { if (e.detail === columnsKey) setChoice(readColumnChoice(columnsKey)); };
    window.addEventListener(COLUMNS_EVENT, follow);
    return () => window.removeEventListener(COLUMNS_EVENT, follow);
  }, [columnsKey]);
  // The filter: the box (the words, in the text columns; ``query``/``setQuery``: its words, when the owner needs them too,
  // a filter made by the server), and the conditions of the builder
  const [text, setTextState] = useState(() => query ?? "");
  const setText = (value) => { setTextState(value); if (setQuery && value !== text) setQuery(value); };
  // the owner's words changed (not by this list): they are the box's
  useEffect(() => {
    if (query !== undefined && query !== text) setTextState(query);
  }, [query]);
  const [all, setAll] = useState(false);
  const [flipped, setFlipped] = useState(new Set());  // the sections folded or unfolded by hand (from ``foldedAtFirst``)
  const [flippedInFilter, setFlippedInFilter] = useState(new Set());  // the sections folded during this filter
  const [ownSelected, setOwnSelected] = useState(null);
  const textOf = match || ((r) => visible.filter((c) => !c.kind || c.kind === "text" || c.kind === "chip").map((c) => String(c.value(r) ?? "")).join(" "));
  // the fields of the conditions and of the sort keys: all the columns (also the hidden ones), but the buttons and the unlabelled
  const fields = given.filter((c, i) => i === 0 || (c.kind !== "actions" && c.label !== "" && c.label != null));
  const byKey = new Map(fields.map((c) => [c.key, c]));
  const textTest = listTest({ field: ANY_TEXT, op: "contains", value: text }, null, textOf);
  const conditionTest = groupTest(conditions, (c) => listTest(c, byKey.get(c.field), textOf));
  const tests = filterOff ? [] : [textTest, conditionTest].filter(Boolean);  // a filter out of sight filters nothing
  const passes = (r) => tests.every((t) => t(r));
  const filtering = tests.length > 0;
  const filterStamp = JSON.stringify([text.trim().toLowerCase(), storedGroup(conditions)]);
  useEffect(() => setFlippedInFilter(new Set()), [filterStamp]);
  const conditionCount = countConditions(conditions);
  // the values of a column, for the (i) and the suggestions of a condition (from the rows of now: ``latest``)
  const latest = useRef(null);
  latest.current = { rows, byKey };
  const source = useMemo(() => ({
    options: (field, text, n) => Promise.resolve(columnValues(latest.current.rows, latest.current.byKey.get(field), text, n)),
  }), []);
  const schema = listSchema(fields);
  const top = pinned ? rows.filter(pinned) : [];
  let shown = (pinned ? rows.filter((r) => !pinned(r)) : rows).filter(passes);
  // the sort keys in turn: the first sorts the rows, the next ones break its ties
  const sortBy = sort.map((s) => ({ key: s.key, desc: !!s.desc, col: byKey.get(s.key) })).filter((s) => s.col);
  const comparers = sortBy.map(({ col, desc }) => (a, b) => {
    const x = col.value(a), y = col.value(b);
    const d = col.kind === "num" || col.kind === "share" ? (x ?? -Infinity) - (y ?? -Infinity) : String(x ?? "").localeCompare(String(y ?? ""));
    return desc ? -d : d;
  });
  const ordered = (list) => (comparers.length
    ? [...list].sort((a, b) => { for (const cmp of comparers) { const d = cmp(a, b); if (d) return d; } return 0; }) : list);
  shown = ordered(shown);
  const filtered = shown.length < rows.length - top.length;
  // Folded or open: while filtering, open but those folded during the filter; else the owner's, or here
  const groups = sections ? sections(shown) : null;
  const folded = (section) => !section.open && (filtering ? flippedInFilter.has(section.key)
    : isFolded ? isFolded(section.key) : !!foldedAtFirst?.(section.key) !== flipped.has(section.key));
  const fold = (section) => {
    if (section.open) return;
    if (filtering) setFlippedInFilter((s) => toggled(s, section.key));
    else if (onFold) onFold(section.key);
    else setFlipped((s) => toggled(s, section.key));
  };
  // nested sections: a section is not drawn while one of its ancestors is folded
  const sectionOf = new Map((groups || []).map((s) => [s.key, s]));
  const underFolded = (s) => { for (let p = sectionOf.get(s.parent); p; p = sectionOf.get(p.parent)) if (folded(p)) return true; return false; };
  // the rows drawn: section headers and the rows of the unfolded sections, up to ``limit`` rows (*Show all*)
  const drawn = [];
  let count = 0;
  const full = () => !all && limit !== null && count >= limit;
  for (const section of groups || [{ key: "", items: shown }]) {
    if (full()) break;
    if (groups && underFolded(section)) continue;
    if (groups) drawn.push({ section });
    if (groups && folded(section)) continue;
    if (groups && section.lead) drawn.push({ lead: section });
    for (const r of section.items) {
      if (full()) break;
      const depth = (section.depth || 0) + (groups ? rowIndent : 0);
      drawn.push({ r, depth });
      count++;
      if (nested?.rows(r) && nested.open(r)) for (const inner of ordered(nested.rows(r))) drawn.push({ r: inner, depth: depth + 1, member: true });
    }
    if (groups && section.more) drawn.push({ note: section });
  }
  const hidden = full() && shown.length > count;
  // A header click: its key turned the other way when it sorts already; else it is the one key (the others are given up)
  const click = (c) => {
    if (c.sort === false) return;
    const own = sort.find((s) => s.key === c.key);
    if (own) setSort(sort.map((s) => (s === own ? { ...s, desc: !s.desc } : s)));
    else setSort([newSortKey(c.key, c.kind === "num" || c.kind === "share")]);
  };
  // the header's mark: the direction, and the rank of the key when there are several
  const sortMark = (c) => {
    const i = sortBy.findIndex((s) => s.key === c.key);
    return i < 0 ? null : `${sortBy[i].desc ? " ↓" : " ↑"}${sortBy.length > 1 ? ` ${i + 1}` : ""}`;
  };
  const [firstColumn, ...rest] = columns;
  const width = columns.length + (mark ? 1 : 0);
  // The row selected: a click (the owner's, or here)
  const chosenKey = selected !== undefined ? selected : ownSelected;
  const select = (r) => { if (!selectable) return; if (onSelect) onSelect(r); else setOwnSelected(rowKey(r)); };
  // The marks: of a row, of a section header (all its rows), of the column's header (all the rows shown)
  const stateOf = (r) => (mark ? mark.state(r) : null);
  const marked = (list) => list.filter((r) => stateOf(r) !== null);
  const tickAll = (list, label) => {
    const own = marked(list);
    if (!mark?.setAll || !own.length) return null;
    const state = tickOf(own, stateOf);
    return html`<${Mark} state=${state} label=${`All of ${label}`} title=${state === "on" ? `Untick all of ${label}` : `Tick all of ${label}`}
      onStep=${() => mark.setAll(own, state !== "on")} />`;
  };
  const rowMark = (r) => {
    const state = stateOf(r);
    return html`<td class="mark-cell">${state !== null && html`<${Mark} kind=${mark.kind} state=${state} title=${mark.title?.(r)} label=${mark.label?.(r)}
      onStep=${() => mark.step(r)} />`}</td>`;
  };
  // ↑/↓ between the rows of this list (and its headers); at its ends, in a window, ``windowKeys`` goes on (to the panel
  // bar, to the next list); elsewhere the keys stop here (they would else move the tree)
  const go = (to) => { to?.focus({ preventScroll: true }); to?.scrollIntoView({ block: "nearest" }); };
  const table = useRef(null);
  const arrows = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return false;
    const list = [...(table.current?.querySelectorAll("tbody [data-nav]") || [])];
    const at = list.indexOf(e.currentTarget);
    const next = list[at + (e.key === "ArrowDown" ? 1 : -1)];
    if (!next && e.currentTarget.closest(".info-body")) return false;
    e.preventDefault(); e.stopPropagation();
    go(next);
    return true;
  };
  const headerOf = (tr) => { let h = tr.previousElementSibling; while (h && !h.matches("tr.list-section")) h = h.previousElementSibling; return h; };
  const typing = (e) => e.target !== e.currentTarget && e.target.closest("input, textarea, select, [contenteditable]");
  const sectionKeys = (section) => (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e) || arrows(e)) return;
    const used = () => { e.preventDefault(); e.stopPropagation(); };
    const open = !folded(section);
    if (e.key === "ArrowRight") {
      used();
      if (!open) fold(section);
      else {
        // its first row, or its first child section (a deeper header); the next header of the same depth is not one
        const next = e.currentTarget.nextElementSibling;
        const deeper = next?.matches("tr.list-section") && (sectionOf.get(next.dataset.section)?.depth || 0) > (section.depth || 0);
        if (deeper || next?.matches("[data-nav]:not(.list-section)")) go(next);
      }
    } else if (e.key === "ArrowLeft") {
      used();
      if (open) fold(section);
      else if (section.parent) go(table.current?.querySelector(`tr.list-section[data-section="${CSS.escape(section.parent)}"]`));
    }
    else if (e.key === " " || e.key === "Enter") { used(); fold(section); }
    else if (e.key === "x" && mark?.setAll) {
      used();
      const own = marked(section.items);
      if (own.length) mark.setAll(own, tickOf(own, stateOf) !== "on");
    }
  };
  // the row that holds a row of a row (``nested``): the one above it that is none
  const holderOf = (tr) => { let h = tr.previousElementSibling; while (h && !h.matches("tr[data-nav]:not(.member)")) h = h.previousElementSibling; return h; };
  const keys = (r, member) => (e) => {
    const inTab = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter";  // Ctrl/⌘+Enter: in a new tab
    if (((e.ctrlKey || e.metaKey || e.altKey) && !inTab) || typing(e)) return;
    if (arrows(e)) return;
    const used = () => { e.preventDefault(); e.stopPropagation(); };
    if (nested?.rows(r) && ["ArrowLeft", "ArrowRight", "Enter"].includes(e.key)) {
      used();
      const open = nested.open(r);
      if (e.key === "Enter") nested.toggle(r, !open);
      else if (e.key === "ArrowLeft") { if (open) nested.toggle(r, false); }
      else if (open) go(e.currentTarget.nextElementSibling);
      else nested.toggle(r, true);
    }
    else if (member && e.key === "ArrowLeft") { used(); go(holderOf(e.currentTarget)); }
    else if (e.key === " " && onOpen) { used(); onOpen(r, e); }
    else if (e.key === "i" && onInfo && hasInfo(r)) { used(); onInfo(r, e); }
    else if (e.key === "Enter" && onUse) { used(); onUse(r, inTab); }
    else if (e.key === "x" && mark && stateOf(r) !== null) { used(); mark.step(r); }
    else if (onSide && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { used(); onSide(r, e.key === "ArrowRight"); }
    else if (groups && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { used(); if (e.key === "ArrowLeft") go(headerOf(e.currentTarget)); }
  };
  const hint = rowTip ?? rowHint(!!onOpen, !!onUse);
  const chipsOf = (r) => html`${firstColumn.chip?.(r)}${chips.map((c) => html`<${Fragment} key=${c.key}>${c.cell ? c.cell(r) : c.value(r)}<//>`)}`;
  // the chevron of a row that holds rows (``nested``)
  const chevronOf = (r) => {
    if (!nested?.rows(r)) return null;
    const open = nested.open(r);
    return html`<button type="button" class="toggle" aria-label=${open ? "Fold" : "Unfold"} aria-expanded=${open} title=${open ? "Fold (←)" : "Unfold (→)"}
      onClick=${(e) => { e.stopPropagation(); nested.toggle(r, !open); }} onKeyDown=${(e) => e.stopPropagation()}
      onDblClick=${(e) => e.stopPropagation()}><${Chevron} open=${open} /></button>`;
  };
  const plainRow = (r, depth = 0, member = false) => {
    const k = rowKey(r);
    const on = selectable && chosenKey !== null && chosenKey !== undefined && k === chosenKey;
    return html`<${Fragment} key=${k}>
      <tr data-nav tabindex="-1" class=${`exchange ${on ? "selected" : ""} ${member ? "member" : ""} ${rowClass?.(r) || ""}`} ...${drag?.(r) || {}} ...${rowProps?.(r) || {}}
        onKeyDown=${keys(r, member)} onClick=${() => select(r)}
        onContextMenu=${onOpen ? (e) => { e.preventDefault(); e.stopPropagation(); onOpen(r, e); } : undefined}
        ...${dblUse(onUse && ((inTab) => onUse(r, inTab)))}>
        ${mark && rowMark(r)}
        <${NameCell} content=${firstColumn.cell ? firstColumn.cell(r) : firstColumn.value(r)} chip=${chipsOf(r)} title=${firstColumn.tip?.(r)}
          hint=${typeof hint === "function" ? hint(r) : hint} depth=${depth} toggle=${chevronOf(r)}
          onInfo=${infoButton && onInfo && hasInfo(r) ? (e) => onInfo(r, e) : null} />
        ${rest.map((c) => listCell(c, r))}
      </tr>
      ${below?.(r, on)}
    <//>`;
  };
  const row = (r, depth = 0, member = false) => (renderRow ? renderRow(r) : plainRow(r, depth, member));
  // the cells of a section's header under the columns shown: { [column key]: a cell } (or the cells as they are)
  const sectionCells = (cells) => (!cells || Array.isArray(cells) || "props" in cells ? cells
    : rest.map((c) => (cells[c.key] ? html`<${Fragment} key=${c.key}>${cells[c.key]}<//>` : html`<td key=${c.key}></td>`)));
  const header = (section) => {
    const open = !folded(section);
    const n = section.items.length;
    return html`
      <tr key=${`s:${section.key}`} class=${`list-section ${section.className || ""}`} data-nav data-section=${section.key} data-depth=${section.depth || 0}
        tabindex="-1" aria-expanded=${open} ...${section.props || {}} onKeyDown=${sectionKeys(section)} onClick=${() => fold(section)}>
        ${mark && html`<td class="mark-cell">${tickAll(section.items, typeof section.label === "string" ? section.label : section.key)}</td>`}
        <td colspan=${section.cells ? 1 : columns.length}><span class="section-head" style=${section.depth ? { paddingLeft: `${section.depth * 16}px` } : null}>
          <span class="section-title">${section.label}</span><${Chevron} open=${open} />
          ${!open && html`<span class="muted section-count">${section.count ?? `${n} ${noun}${n === 1 ? "" : "s"}`}</span>`}
          ${section.actions && html`<span class="section-actions" onClick=${(e) => e.stopPropagation()} onKeyDown=${(e) => e.stopPropagation()}>${section.actions}</span>`}
        </span></td>
        ${sectionCells(section.cells)}
      </tr>`;
  };
  // The toolbar shows with the box (more than 8 rows, or as the list says), and when there is something to see or to undo:
  // conditions in use, a saved default, a cut-off of the owner's changed
  const menu = bothDefaults(defaults, ownerDefaults);
  const showFilter = !filterOff
    && ((filter ?? rows.length > 8) || (filter !== false && (conditionCount > 0 || menu.custom || !!ownerDefaults?.changed)));
  const clear = () => { setText(""); setConditions(emptyGroup()); setPanel((p) => (p === "filter" ? null : p)); };
  // In the filter box: ↓ goes to the first row; Enter does not send the form the list is in; Esc empties it
  const filterKeys = (e) => {
    if (e.key === "Escape" && text) { e.stopPropagation(); setText(""); }
    else if (e.key === "Enter") e.preventDefault();
    else if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); go(table.current?.querySelector("tbody [data-nav]")); }
  };
  // The rows matching the filter that ``combine`` may take, and its buttons
  const taken = combine ? shown.filter(combine.takes) : [];
  const combineButton = ({ id, label, result }) => {
    const why = !filtering ? "Set a filter first (the box, or Filter)"
      : taken.length < 2 ? `Fewer than two rows to take match the filter${taken.length < shown.length ? " (a row is in one group or merged row only)" : ""}` : null;
    return html`<button type="button" class="list-tool" key=${id} disabled=${!!why}
      title=${`${why ?? `The ${taken.length} rows matching the filter`}: ${result}. ${combine.note}`}
      onClick=${() => { combine.run(id, taken, filterWords(text, conditions, byKey, textOf)); clear(); }}>${label}</button>`;
  };
  const togglePanel = (name) => setPanel((p) => (p === name ? null : name));
  const openColumns = (e) => { const r = e.currentTarget.getBoundingClientRect(); setColumnMenu({ x: r.left, y: r.bottom }); };
  const headerTitle = (c) => `${c.title ? `${c.title}. ` : ""}${c.sort === false ? "" : "Click: sort. "}${options.length ? "Right-click: choose the columns." : ""}`.trim();
  const headerMenu = (e) => { if (!options.length) return; e.preventDefault(); setColumnMenu({ x: e.clientX, y: e.clientY }); };
  const chosen = options.filter((c) => columnShown(choice, c)).map((c) => c.key);
  return html`
    <div class=${`list-view ${className}`}>
      ${(showFilter || tools) && html`<div class="list-tools">
        ${showFilter && html`<span class="list-filter-box">
          <input class="list-filter" type="search" placeholder=${filterLabel} value=${text} aria-label="Filter the list"
            onInput=${(e) => setText(e.target.value)} onKeyDown=${filterKeys} />
        </span>`}
        ${showFilter && html`<button type="button" class=${`list-tool ${panel === "filter" ? "on" : ""}`} aria-expanded=${panel === "filter"}
          title=${`Conditions on the columns (a column, an operator, a value), in groups, as in the search${conditionCount ? `: ${conditionCount} in use` : ""}`}
          onClick=${() => togglePanel("filter")}>${conditionCount ? `Filter · ${conditionCount}` : "Filter"}</button>`}
        ${showFilter && combine && combine.actions.map(combineButton)}
        ${showFilter && html`<button type="button" class=${`list-tool ${panel === "sort" ? "on" : ""}`} aria-expanded=${panel === "sort"}
          title="The sort keys: the rows sort by the first, then by the next. A click on a header sorts by it"
          onClick=${() => togglePanel("sort")}>${sort.length ? `Sort · ${sort.length}` : "Sort"}</button>`}
        ${showFilter && options.length > 0 && html`<button type="button" class="list-tool" title="Choose the columns shown" onClick=${openColumns}>Columns</button>`}
        ${showFilter && columnsKey && html`<${DefaultsMenu} state=${menu} />`}
        ${tools}</div>`}
      ${showFilter && panel && html`<div class="list-conditions"
          onKeyDown=${(e) => { if (e.key === "Enter" && e.target.matches("input")) e.preventDefault(); }}>
        ${panel === "filter"
          ? html`<${FilterGroup} group=${conditions} onChange=${setConditions} fields=${[ANY_TEXT, ...fields.map((c) => c.key)]} schema=${schema} source=${source} />`
          : html`<${SortEditor} sort=${sort} setSort=${setSort} columns=${fields.map((c) => ({ key: c.key, label: columnName(c) }))} />`}</div>`}
      ${rows.length === 0 && !groups?.length ? (empty && html`<p class="list-empty">${empty}</p>`) : html`
        <div class="list-body">
        <table ref=${(el) => { table.current = el; resizable(columnsKey && `list.${columnsKey}`)(el); }} class=${`plist ${groups ? "sectioned" : ""} ${mark ? "marked" : ""}`}
          style=${{ minWidth: `${rest.reduce((n, c) => n + (c.width ?? LIST_WIDTHS[c.kind] ?? 110), 0) + nameWidth + (mark ? 26 : 0)}px` }}>
          <colgroup>${mark && html`<col class="mark-cell" style=${{ width: "26px" }} />`}<col />${rest.map((c) => html`<col key=${c.key} style=${{ width: `${c.width ?? LIST_WIDTHS[c.kind] ?? 110}px` }} />`)}</colgroup>
          <thead onContextMenu=${headerMenu}>
            <tr>${mark && html`<th class="mark-cell">${!groups && tickAll(shown, "the rows shown")}</th>`}${columns.map((c) => html`
              <th key=${c.key} data-col=${c.key} class=${`${c === firstColumn ? "name" : c.kind || "text"} ${sortMark(c) ? "sorted" : ""}`}
                title=${headerTitle(c) || undefined} onClick=${() => click(c)}>
                ${c.label}${sortMark(c) ?? ""}</th>`)}</tr>
          </thead>
          <${ListColumnsContext.Provider} value=${columns}>
          <tbody>
            ${top.map((r) => row(r))}
            ${drawn.map(({ section, lead, note, r, depth, member }) => (section ? header(section)
              : lead ? html`<tr key=${`l:${lead.key}`} class="section-lead"><td colspan=${width}>${lead.lead}</td></tr>`
              : note ? html`<tr key=${`m:${note.key}`} class="more"><td colspan=${width}>${note.more}</td></tr>` : row(r, depth, member)))}
          </tbody>
          <//>
          ${foot && html`<tfoot>${typeof foot === "function" ? foot(columns) : foot}</tfoot>`}
        </table>
        ${shown.length === 0 && rows.length > 0 && html`<p class="list-empty">No ${noun} matching the filter · <button type="button" class="link" onClick=${clear}>clear it</button></p>`}
        ${shown.length > 0 && filtered && html`<p class="list-note">${shown.length} of ${rows.length - top.length} shown · <button type="button" class="link" onClick=${clear}>clear the filter</button></p>`}
        ${hidden && html`<p class="list-note"><button type="button" class="link" onClick=${() => setAll(true)}>Show all ${shown.length}</button></p>`}
        </div>`}
      ${more && html`<p class="list-note">${more}</p>`}
      ${columnMenu && html`<${PagePortal}>
        <${ColumnMenu} at=${columnMenu} columns=${chosen} options=${options.map((c) => ({ id: c.key, label: columnName(c), hint: c.title }))}
          onChange=${(keys) => choose(chooseColumns(choice, options, keys))} onClose=${() => setColumnMenu(null)}
          onReset=${choice.shown.length || choice.hidden?.length !== 0 ? () => choose(NO_CHOICE) : null} />
      <//>`}
    </div>`;
}
