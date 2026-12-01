// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The steps of a tree (glossary: *Step*, *Breadcrumb*) as data: their names, and the changes that cancel or update one. No components.
import { fmt, plural } from "./format.js";
import { CUTOFF_MODES } from "./rows.js";
import { sameJson } from "./picks.js";

export { addStep, describeEdit, updateCutoffStep, withoutGroup, withoutMerge, withoutName, withoutProductChange };

// A step is { key, edits, expanded, change, made }: ``edits`` the state of the tree before it (``key``: the same as one
// text), ``change`` its name (``describeEdit``), ``made`` what its change made, for the change that undoes it:
// { group: rule }, { merge, absorbed: [merges it replaced], rules: [groups it removed] }, { rename: label key } or
// { product: "group by product" row id }. The history is the ``steps`` and ``now``, the state after the last one. The
// functions below take both and return both rewritten, as if the cancelled change had never been made: no crumb and no
// undo brings it back. null: no step made it, so the change is a step of its own.
const withKey = (state) => ({ ...state, key: JSON.stringify(state.edits) });
const statesOf = (steps, now) => [...steps, now].map((s) => s.edits);
const without = (object, keep) => Object.fromEntries(Object.entries(object).filter(([k]) => keep(k)));

// ``change(edits, i)`` made to the states after step ``from``. The steps ``dropped``, and those left with nothing to
// change (a name or a move of a row that is gone), go
function rewriteSteps(steps, now, from, change, dropped = []) {
  const all = [...steps, now].map((s, i) => (i > from ? withKey({ ...s, edits: change(s.edits, i) }) : s));
  return {
    steps: all.slice(0, -1).filter((s, i) => !dropped.includes(i) && !sameJson(s.edits, all[i + 1].edits)),
    now: all[all.length - 1],
  };
}
// The step that brought in what ``has`` finds in state ``at`` (there ever since); -1: there from the first state, or not
// there at all
function broughtBy(states, has, at = states.length - 1) {
  if (!has(states[at])) return -1;
  let i = at;
  while (i > 0 && has(states[i - 1])) i--;
  return i - 1;
}
// The state without the rows ``gone``: their pins, moved rows and names, and what was made under them
function withoutRows(e, gone) {
  const kept = (id) => !gone(id);
  return { ...e,
    rules: e.rules.filter((r) => r.scope === "*" || kept(r.scope)), merges: e.merges.filter((m) => kept(m.scope)),
    pinned: e.pinned.filter(kept), others: e.others.filter(kept), ungrouped: e.ungrouped.filter(kept),
    substitutions: without(e.substitutions, kept), labels: without(e.labels, (k) => !(k.startsWith("r:") && gone(k.slice(2)))) };
}
// A group of the tree is its rule, whatever its name
const sameGroup = (a, b) => a.scope === b.scope && a.target === b.target && sameJson(a.predicate, b.predicate);
const mergeKey = (m) => `${m.scope}/m:${[...m.products].sort((a, b) => a - b).join("+")}`;

// Ungroup: the step that made the group is cancelled
function withoutGroup(steps, now, rule) {
  const states = statesOf(steps, now);
  const k = broughtBy(states, (e) => e.rules.some((r) => sameGroup(r, rule)));
  const made = steps[k]?.made?.group;
  if (!made || !sameGroup(made, rule)) return null;
  const strip = (e) => {
    const ids = e.rules.filter((r) => sameGroup(r, rule)).map((r) => `${r.scope}/g:${r.name}`);
    return withoutRows({ ...e, rules: e.rules.filter((r) => !sameGroup(r, rule)) }, (id) => ids.includes(id));
  };
  // "Group by rules", switched on by that step for this group alone, goes back off
  const before = states[k];
  const alone = before.view.groupByRules === false
    && states.slice(k + 1).every((e) => e.view.groupByRules !== false && sameJson(strip(e).rules, before.rules));
  const off = (e) => { const s = strip(e); return { ...s, view: { ...s.view, groupByRules: false } }; };
  return rewriteSteps(steps, now, k, alone ? off : strip, [k]);
}

// Unmerge: the step that made the merge is cancelled, with those of the merges it had replaced (Unmerge splits into the
// original processes); the groups those steps removed are back
function withoutMerge(steps, now, merge) {
  const states = statesOf(steps, now);
  const chain = [];
  const trace = (m, at) => {
    const id = mergeKey(m);
    const k = broughtBy(states, (e) => e.merges.some((x) => mergeKey(x) === id), at);
    const made = steps[k]?.made;
    if (!made?.merge || mergeKey(made.merge) !== id) return false;
    chain.push({ k, id, rules: made.rules });
    return made.absorbed.every((a) => trace(a, k));
  };
  if (!trace(merge, steps.length)) return null;
  const ids = chain.map((c) => c.id);
  const gone = (id) => ids.some((m) => id === m || id.startsWith(`${m}/`));
  const restored = (e, i) => chain.filter((c) => i > c.k).flatMap((c) => c.rules)
    .filter((r) => !e.rules.some((x) => sameGroup(x, r)));
  // A group made since under the name of one to restore would share its row: then the unmerge is a step
  if (states.some((e, i) => restored(e, i).some((r) => e.rules.some((x) => x.scope === r.scope && x.name === r.name)))) return null;
  return rewriteSteps(steps, now, Math.min(...chain.map((c) => c.k)), (e, i) => {
    const left = withoutRows({ ...e, merges: e.merges.filter((m) => !ids.includes(mergeKey(m))) }, gone);
    return { ...left, rules: [...left.rules, ...restored(e, i)] };
  }, chain.map((c) => c.k));
}

// Original name: the renames of the row since it had that name are cancelled
function withoutName(steps, now, key) {
  const states = statesOf(steps, now);
  for (let i = steps.length - 1; i >= 0; i--) {
    if (states[i].labels[key] === states[i + 1].labels[key]) continue;
    if (steps[i].made?.rename !== key) return null;  // named by another change (a merge named in place, a saved view)
    if (states[i].labels[key] === undefined) {
      return rewriteSteps(steps, now, i, (e) => ({ ...e, labels: without(e.labels, (k) => k !== key) }));
    }
  }
  return null;
}

// A "group by product" row regrouped after it was ungrouped (or the other way round): the first of the two is cancelled
function withoutProductChange(steps, now, id) {
  const states = statesOf(steps, now);
  const has = (e) => e.ungrouped.includes(id);
  let k = steps.length - 1;
  while (k >= 0 && has(states[k]) === has(states[k + 1])) k--;
  if (steps[k]?.made?.product !== id) return null;
  const was = has(states[k]);
  return rewriteSteps(steps, now, k, (e) => {
    const rest = e.ungrouped.filter((x) => x !== id);
    return { ...e, ungrouped: was ? [...rest, id] : rest };
  }, [k]);
}

const cutoffChange = (cutoff, basis) => {
  const mode = CUTOFF_MODES[basis] || {};
  return { label: `Cut-off ${cutoff} ${mode.unit || ""}`.trim(), detail: `Cut-off: ${cutoff} ${mode.unit || ""} ${mode.label || ""}`.trim(), cutoff: true };
};
// One cut-off step at most: a new cut-off updates it where it is, for every state after it, and so resets the rows
// pinned or moved to others since, as any new cut-off does (``reset``). null: no cut-off step yet
function updateCutoffStep(steps, now, cutoff, cutoffBasis, reset = { pinned: [], others: [] }) {
  const k = steps.findIndex((s) => s.change?.cutoff);
  if (k < 0) return null;
  const named = steps.map((s, i) => (i === k ? { ...s, change: cutoffChange(cutoff, cutoffBasis) } : s));
  return rewriteSteps(named, now, k, (e) => ({ ...e, cutoff, cutoffBasis, ...reset }));
}
// ``steps`` with ``step`` (the state before a change, with its name) added, ``edits`` the state after it. A change of the
// cut-off among other things (default settings, a saved view) while there is a cut-off step: that step takes the new
// cut-off, its pins and moved rows left as they are, and what is added is the rest of the change, if there is any
function addStep(steps, step, edits, names) {
  const updated = step.change?.cutoff && updateCutoffStep(steps, step, edits.cutoff, edits.cutoffBasis, {});
  if (!updated) return [...steps, step];
  const before = updated.now;
  if (sameJson(before.edits, edits)) return updated.steps;
  return [...updated.steps, { ...before, change: describeEdit(before.edits, edits, names), made: step.made }];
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
  if (a.cutoff !== b.cutoff || a.cutoffBasis !== b.cutoffBasis) return cutoffChange(b.cutoff, b.cutoffBasis);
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
