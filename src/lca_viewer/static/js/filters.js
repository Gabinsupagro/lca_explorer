// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The builder of the lists, as the Bases of Obsidian: groups of conditions (all, any or none of them), the sort keys, and the defaults
// the user saves (`useDefault`, `DefaultsMenu`). Pure: `emptyGroup`, `groupTest`, `countConditions`, `describeGroup`, `storedGroup`, `restoredGroup`, `newSortKey`, `storedSort`, `restoredSort`.
import { useState } from "preact/hooks";
import { html } from "./html.js";
import { loadSetting, saveSetting } from "./prefs.js";
import { MenuButton } from "./menus.js";
import { Condition, newCondition } from "./query.js";

export {
  bothDefaults, countConditions, DefaultsMenu, describeGroup, emptyGroup, FilterGroup, groupTest, newSortKey, restoredGroup, restoredSort, SortEditor,
  storedGroup, storedSort, useDefault
};

// ---------------------------------------------------------------- groups and sorts
// A group: { id, combinator: "all" | "any" | "none", items: [conditions (query.js) and groups] }. The ids are Preact keys: a
// condition's comes from ``newCondition``, a group's from here (the keys of a group's items say which kind they are).
let groupIds = 0;
let sortIds = 0;
const COMBINATORS = [["all", "All of the following"], ["any", "Any of the following"], ["none", "None of the following"]];
const emptyGroup = () => ({ id: ++groupIds, combinator: "all", items: [] });
const isGroup = (it) => Array.isArray(it.items);
// The test of the rows a group makes: ``leaf(condition)`` is the test of one condition, null when it has no value yet (it keeps
// every row). The tests left are combined by the group's combinator; null when none is left (every row passes).
function groupTest(group, leaf) {
  const tests = group.items.map((it) => (isGroup(it) ? groupTest(it, leaf) : leaf(it))).filter(Boolean);
  if (!tests.length) return null;
  if (group.combinator === "any") return (r) => tests.some((t) => t(r));
  if (group.combinator === "none") return (r) => !tests.some((t) => t(r));
  return (r) => tests.every((t) => t(r));
}
// The conditions of a group with a value, in its groups too (the count of a filter button)
const countConditions = (group) => group.items.reduce((n, it) => n + (isGroup(it) ? countConditions(it) : it.value?.trim() ? 1 : 0), 0);
// A group in words, joined as its tests are: ``leaf(condition)`` is the words of a condition, null when it is no test.
// ``inside``: within other words, so in brackets when it holds several
function describeGroup(group, leaf, inside = false) {
  const words = group.items.map((it) => (isGroup(it) ? describeGroup(it, leaf, true) : leaf(it))).filter(Boolean);
  if (!words.length) return "";
  const joined = words.join(group.combinator === "all" ? " and " : " or ");
  const bracketed = words.length > 1 ? `(${joined})` : joined;
  if (group.combinator === "none") return `not ${bracketed}`;
  return inside ? bracketed : joined;
}
// A group as the browser keeps it: no ids
const storedGroup = (group) => ({
  combinator: group.combinator,
  items: group.items.map((it) => (isGroup(it) ? storedGroup(it) : { field: it.field, op: it.op, value: it.value })),
});
// A group back from the browser, with new ids. What does not read is left out (a saved filter may be older than the list's
// columns): a condition on a column the list has no longer is kept as it is, and ignored when the rows are tested
function restoredGroup(stored) {
  const group = emptyGroup();
  if (!stored || typeof stored !== "object") return group;
  group.combinator = COMBINATORS.some(([k]) => k === stored.combinator) ? stored.combinator : "all";
  group.items = (Array.isArray(stored.items) ? stored.items : []).flatMap((it) => {
    if (!it || typeof it !== "object") return [];
    if (Array.isArray(it.items)) return [restoredGroup(it)];
    if (typeof it.field !== "string" || typeof it.op !== "string") return [];
    return [newCondition(it.field, it.op, typeof it.value === "string" ? it.value : "")];
  });
  return group;
}
// The sort keys of a list: { id, key, desc } in the order they sort (the first one first); the stored form has no id
const newSortKey = (key, desc = false) => ({ id: ++sortIds, key, desc: !!desc });
const storedSort = (sort) => sort.map(({ key, desc }) => ({ key, desc: !!desc }));
const restoredSort = (stored) => (Array.isArray(stored)
  ? stored.filter((s) => s && typeof s.key === "string").map((s) => newSortKey(s.key, s.desc)) : []);

// ---------------------------------------------------------------- the builder
// A group of conditions: its combinator, its items (each removable; a group in it is a ``FilterGroup`` of its own), and the
// buttons that add a condition (``schema.next()``) or a group. ``onChange(group)`` gives the group changed (immutable); ``onRemove``
// removes a group from the one it is in (none for the root). A condition on a field the list has not is shown with it, as chosen
function FilterGroup({ group, onChange, onRemove, fields, schema, source }) {
  const setItem = (i, next) => onChange({ ...group, items: group.items.map((x, j) => (j === i ? next : x)) });
  const removeItem = (i) => onChange({ ...group, items: group.items.filter((_, j) => j !== i) });
  const fieldsOf = (c) => (fields.includes(c.field) ? fields : [c.field, ...fields]);
  return html`
    <div class=${`filter-group ${onRemove ? "nested" : ""}`}>
      <div class="row filter-head">
        <select value=${group.combinator} aria-label="Combine the conditions" onChange=${(e) => onChange({ ...group, combinator: e.target.value })}>
          ${COMBINATORS.map(([k, label]) => html`<option key=${k} value=${k}>${label}</option>`)}
        </select>
        ${onRemove && html`<button type="button" class="filter-remove" aria-label="Remove this group" title="Remove this group and its conditions"
          onClick=${onRemove}>×</button>`}
      </div>
      ${group.items.map((it, i) => (isGroup(it)
        ? html`<${FilterGroup} key=${`g${it.id}`} group=${it} fields=${fields} schema=${schema} source=${source}
            onChange=${(next) => setItem(i, next)} onRemove=${() => removeItem(i)} />`
        : html`<${Condition} key=${`c${it.id}`} condition=${it} fields=${fieldsOf(it)} schema=${schema} source=${source}
            onChange=${(next) => setItem(i, next)} onRemove=${() => removeItem(i)} />`))}
      <div class="row filter-add">
        <button type="button" onClick=${() => onChange({ ...group, items: [...group.items, schema.next()] })}>+ condition</button>
        <button type="button" onClick=${() => onChange({ ...group, items: [...group.items, emptyGroup()] })}>+ group</button>
      </div>
    </div>`;
}

// The sort keys of a list: one row per key (its column, ascending or descending, ↑ to raise it, × to remove it), then *+ sort*.
// ``columns``: [{ key, label }] (the columns of the list); ``name``: what the list lists, for the labels
function SortEditor({ sort, setSort, columns, name = "rows" }) {
  const set = (i, patch) => setSort(sort.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const remove = (i) => setSort(sort.filter((_, j) => j !== i));
  const raise = (i) => setSort(sort.map((s, j) => (j === i - 1 ? sort[i] : j === i ? sort[i - 1] : s)));
  const add = () => {
    const used = new Set(sort.map((s) => s.key));
    const next = columns.find((c) => !used.has(c.key)) || columns[0];
    if (next) setSort([...sort, newSortKey(next.key)]);
  };
  return html`
    <div class="sort-editor">
      ${!sort.length && html`<p class="muted list-empty">No sort: the ${name} are in their order. A click on a header sorts by it.</p>`}
      ${sort.map((s, i) => html`
        <div class="row sort-row" key=${s.id}>
          <span class="muted">${i === 0 ? "Sort by" : "then by"}</span>
          <select value=${s.key} aria-label=${`Sort key ${i + 1} of the ${name}`} onChange=${(e) => set(i, { key: e.target.value })}>
            ${(columns.some((c) => c.key === s.key) ? columns : [{ key: s.key, label: s.key }, ...columns])
              .map((c) => html`<option key=${c.key} value=${c.key}>${c.label}</option>`)}
          </select>
          <select value=${s.desc ? "desc" : "asc"} aria-label=${`Direction of sort key ${i + 1}`} onChange=${(e) => set(i, { desc: e.target.value === "desc" })}>
            <option value="asc">ascending</option>
            <option value="desc">descending</option>
          </select>
          ${i > 0 && html`<button type="button" aria-label=${`Raise sort key ${i + 1}`} title="Raise this key" onClick=${() => raise(i)}>↑</button>`}
          <button type="button" aria-label=${`Remove sort key ${i + 1}`} title="Remove this key" onClick=${() => remove(i)}>×</button>
        </div>`)}
      <div class="row"><button type="button" onClick=${add} disabled=${!columns.length}>+ sort</button></div>
    </div>`;
}

// ---------------------------------------------------------------- defaults
// A setting of a list (or of a panel) that the user can save as its default. The live value starts from the default in force:
// the one saved under ``default.<name>`` for every database, else ``builtIn``; both are in the stored form and go through ``toLive``
// (to the live value) and ``toStored`` (back). ``changed``: the live value differs from the default in force. ``save`` keeps it as
// the default; ``reset`` goes back to the default in force; ``restore`` removes the saved one and goes back to ``builtIn``.
// ``name`` null: nothing is read or written.
function useDefault(name, builtIn, { toLive = (v) => v, toStored = (v) => v } = {}) {
  const [saved, setSaved] = useState(() => (name ? loadSetting(`default.${name}`, null) : null));
  const base = saved ?? builtIn;
  const [value, setValue] = useState(() => toLive(base));
  const changed = JSON.stringify(toStored(value)) !== JSON.stringify(base);
  const save = () => {
    if (!name) return;
    const next = toStored(value);
    saveSetting(`default.${name}`, next);
    setSaved(next);
  };
  const reset = () => setValue(toLive(base));
  const restore = () => {
    if (name) saveSetting(`default.${name}`, null);
    setSaved(null);
    setValue(toLive(builtIn));
  };
  return { value, setValue, changed, custom: saved !== null, save, reset, restore };
}
// Two defaults under one menu: a list's own (its conditions and sort keys) and its owner's, if it has one (the cut-off
// of an Impacts list). Only what changed is saved, so that the rest still follows the app's default
const bothDefaults = (a, b) => (!b ? a : {
  changed: a.changed || b.changed, custom: a.custom || b.custom,
  save: () => [a, b].forEach((s) => s.changed && s.save()), reset: () => [a, b].forEach((s) => s.reset()),
  restore: () => [a, b].forEach((s) => s.restore()),
});
// The *Default ▾* menu of a list or a panel (``state``: what ``useDefault`` returned): save what is shown as the default, go back
// to the default, or restore the app's own
function DefaultsMenu({ state }) {
  const { changed, custom, save, reset, restore } = state;
  return html`<${MenuButton} label="Default ▾" className="list-tool" title="The default of this list: what it shows when it opens. Kept in this browser, for every database"
    items=${[
      { key: "save", label: "Save as default", title: "Keep what is shown as the default of this list", disabled: !changed, run: save },
      { key: "reset", label: "Back to the default", title: "Show the default again (what was saved, else the app's)", disabled: !changed, run: reset },
      { key: "restore", label: "Restore the app's default", title: "Remove the saved default: the app's own is used again", disabled: !custom, run: restore },
    ]} />`;
}
