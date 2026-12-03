// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The changes of a tree (its undo history) as data: their names, and the changes that cancel or update one. No components.
import { fmt, plural } from "./format.js";
import { CUTOFF_MODES, flowGrouping, groupingOf, ORGANIZE_FLOWS, organizeLabel, processGrouping } from "./rows.js";
import { colorModeLabel, colorModeOf } from "./colors.js";
import { fieldLabel, FLOW_FIELD_LABELS } from "./query.js";
import { sameJson } from "./picks.js";

export { addStep, describeEdit, orderKeys, replaySteps, seedSteps, stepIcon, updateCutoffStep, withoutGroup, withoutMerge, withoutName, withoutProductChange };

// A step is { key, edits, expanded, change, made }: ``edits`` the state of the tree before it (``key``: the same as one
// text), ``change`` its name (``describeEdit``), ``made`` what its change made, for the change that undoes it:
// { group: rule }, { merge, absorbed: [merges it replaced], rules: [groups it removed] }, { rename: label key } or
// { product: "group by product" row id }. The history is the ``steps`` and ``now``, the state after the last one. The
// functions below take both and return both rewritten, as if the cancelled change had never been made: no undo brings
// it back. null: no step made it, so the change is a step of its own.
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

// The view options that change the tree, each one step at most: a toggle switched back cancels its step, another choice
// among exclusive ones (one grouping of the processes, one of the flows, one rule set) takes its place in it
const viewSwitch = (key, name, isOn = (v) => !!v[key]) => ({
  get: (e) => isOn(e.view), set: (e, on) => ({ ...e, view: { ...e.view, [key]: on } }), name: (on) => `${name} ${on ? "on" : "off"}`,
});
const upper = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
const FAMILIES = {
  rules: viewSwitch("groupByRules", "Group by rules", (v) => v.groupByRules !== false),
  processes: {
    get: (e) => groupingOf(e.view).processes, set: (e, k) => ({ ...e, view: { ...e.view, ...processGrouping(k) } }),
    name: (k) => (k ? `Group by ${k === "product" ? "product" : fieldLabel(k, false)}` : "No grouping of processes"),
  },
  flows: {
    get: (e) => groupingOf(e.view).flows, set: (e, k) => ({ ...e, view: { ...e.view, ...flowGrouping(k) } }),
    name: (k) => (k ? `Group by ${k === "name" ? "substance" : FLOW_FIELD_LABELS[k] || k}` : "No grouping of flows"),
  },
  color: {
    get: (e) => colorModeOf(e.view),
    set: (e, k) => ({ ...e, view: { ...e.view, groupColors: k !== "none", colorBy: k === "none" ? "group" : k } }),
    name: (k) => (k === "none" ? "No colours" : `Color by ${colorModeLabel(k)}`),
  },
  section: {
    get: (e) => e.view.organize || "none", set: (e, k) => ({ ...e, view: { ...e.view, organize: k } }),
    name: (k) => (k === "none" ? "No sections" : `Section by ${organizeLabel(k)}`),
  },
  sectionFlows: {
    get: (e) => e.view.organizeFlows || "none", set: (e, k) => ({ ...e, view: { ...e.view, organizeFlows: k } }),
    name: (k) => (k === "none" ? "No sections of flows" : `Section flows by ${ORGANIZE_FLOWS[k]}`),
  },
  groupFlows: viewSwitch("groupFlows", "Group flows", (v) => v.groupFlows !== false),
  hideOthers: viewSwitch("hideOthers", "Hide others"),
  collapseSingletons: viewSwitch("collapseSingletons", "Collapse singletons"),
  ruleSet: {
    get: (e) => ({ ruleSet: e.ruleSet ?? null, setName: e.setName, shared: (e.rules || []).filter((r) => r.scope === "*") }),
    set: (e, v) => ({ ...e, ruleSet: v.ruleSet, setName: v.setName, rules: [...v.shared, ...(e.rules || []).filter((r) => r.scope !== "*")] }),
    name: (v) => (v.ruleSet ? `Rule set: ${v.ruleSet}` : "Default rule set"),
  },
};
// The view option a change is, when it is that alone
function familyOf(a, b) {
  return Object.keys(FAMILIES).find((key) => {
    const { get, set } = FAMILIES[key];
    if (sameJson(get(a), get(b)) || (key === "ruleSet" && (a.ruleSet ?? null) === (b.ruleSet ?? null))) return false;
    const back = set(b, get(a));
    // (switching "group by product" on forgets the rows ungrouped before)
    return sameJson(back.view, a.view) && sameJson(back.rules, a.rules) && sameJson(a.merges, b.merges) && sameJson(a.labels, b.labels);
  });
}
const familyChange = (key, e) => {
  const label = upper(FAMILIES[key].name(FAMILIES[key].get(e)));
  return { label, detail: label, family: key };
};
// The icon of a step (``ViewIcon``): that of the view option it comes from, else of what was made on rows, by its name
const ROW_ICONS = [[/^(Merge|Unmerge)/, "merge"], [/^(Group:|Rule:|Ungroup|Regroup)/, "group"], [/^Others/, "others"],
  [/^(Pin|Unpin)/, "pin"], [/^(Rename|Original name)/, "rename"], [/^(Replaced input|Input restored)/, "replaced"], [/^Reset/, "reset"]];
function stepIcon(change) {
  if (change.cutoff) return "cutoff";
  if (change.family === "color") return "color";
  if (["section", "sectionFlows"].includes(change.family)) return "organize";
  if (change.family) return ["groupFlows", "hideOthers", "collapseSingletons"].includes(change.family) ? "rows" : "group";
  return ROW_ICONS.find(([name]) => name.test(change.label))?.[1] || "list";
}
// Where the steps of the process shown start: those before it are about the rows of another
const rootStart = (states) => states.reduce((at, e, i) => (i > 0 && states[i - 1].root?.index !== e.root?.index ? i : at), 0);

// The keys of the steps that apply in the order they were made (the server's, view.py ``merge_step``, ``rule_step``):
// merges and hand-made groups, "rules" (switched on), the grouping of the processes and of the flows, the cut-off
function orderKeys(steps, now) {
  const states = statesOf(steps, now), keys = [];
  const add = (key) => { if (!keys.includes(key)) keys.push(key); };
  for (let i = rootStart(states); i + 1 < states.length; i++) {
    const a = states[i], b = states[i + 1];
    b.merges.filter((m) => !a.merges.some((x) => mergeKey(x) === mergeKey(m))).forEach((m) => add(mergeKey(m)));
    // (a hand-made group by the name it has now: it can be renamed since)
    b.rules.filter((r) => r.scope !== "*" && !a.rules.some((x) => sameGroup(x, r))).forEach((r) => add(`${r.scope}/g:${(now.edits.rules.find((x) => sameGroup(x, r)) || r).name}`));
    if (a.view.groupByRules === false && b.view.groupByRules !== false) add("rules");
    const was = groupingOf(a.view), is = groupingOf(b.view);
    if (is.processes && is.processes !== was.processes) add(is.processes === "product" ? "product" : `by:${is.processes}`);
    if (is.flows && is.flows !== was.flows) add(`by:flows:${is.flows}`);
    if (a.cutoff !== b.cutoff || a.cutoffBasis !== b.cutoffBasis) add("cutoff");
  }
  return keys;
}

// The history of a tree that has options already applied (kept from the last visit, a saved view, the options of another
// window, Settings, the options a new process keeps): one step each, as if made one after another from the tree with
// nothing applied, so that the Steps panel lists them all and they move and go like any other. ``now``: the state shown;
// ``defaults``: the default rule set ({ setName, rules }); ``order``: the order they apply in, where it is known (else the
// server's default one, view.py ``_step_order``)
function seedSteps(now, defaults, order = []) {
  const e = now.edits;
  const shared = (e.rules || []).filter((r) => r.scope === "*");
  const hand = (e.rules || []).filter((r) => r.scope !== "*");
  const clean = { ...e, cutoff: 0, merges: [], pinned: [], others: [], ungrouped: [], substitutions: {}, labels: {},
    view: { ...e.view, groupByRules: false, ...processGrouping(null), ...flowGrouping(null), groupFlows: true, hideOthers: false, collapseSingletons: false,
      groupColors: false, colorBy: "group", organize: "none", organizeFlows: "compartment" },
    ruleSet: null, setName: e.ruleSet ? defaults.setName : e.setName, rules: e.ruleSet ? defaults.rules : shared };
  const changes = [];
  const add = (apply, key = null, made = null) => changes.push({ apply, key, made });
  const family = (name, key = null) => {
    const { get, set } = FAMILIES[name];
    if (!sameJson(get(clean), get(e))) add((s) => set(s, get(e)), key);
  };
  if (Object.keys(e.substitutions || {}).length) add((s) => ({ ...s, substitutions: e.substitutions }));
  if (e.ruleSet) family("ruleSet");
  (e.merges || []).forEach((m) => add((s) => ({ ...s, merges: [...s.merges, m] }), mergeKey(m), { merge: m, absorbed: [], rules: [] }));
  hand.forEach((r) => add((s) => ({ ...s, rules: [...s.rules, r] }), `${r.scope}/g:${r.name}`, { group: r }));
  family("rules", "rules");
  const { processes, flows } = groupingOf(e.view);
  if (flows) family("flows", `by:flows:${flows}`);
  if (processes) family("processes", processes === "product" ? "product" : `by:${processes}`);
  family("groupFlows");
  family("collapseSingletons");
  if (e.cutoff > 0) add((s) => ({ ...s, cutoff: e.cutoff }), "cutoff");
  (e.ungrouped || []).forEach((id) => add((s) => ({ ...s, ungrouped: [...s.ungrouped, id] }), null, { product: id }));
  if ((e.pinned || []).length) add((s) => ({ ...s, pinned: e.pinned }));
  if ((e.others || []).length) add((s) => ({ ...s, others: e.others }));
  family("hideOthers");
  family("section");
  family("sectionFlows");
  family("color");
  Object.entries(e.labels || {}).forEach(([key, name]) => add((s) => ({ ...s, labels: { ...s.labels, [key]: name } }), null, { rename: key }));
  // those whose order is known take its places among them
  const listed = changes.filter((c) => order.includes(c.key)).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const sorted = changes.map((c) => (order.includes(c.key) ? listed.shift() : c));
  let state = clean;
  return sorted.map(({ apply, made }) => {
    const next = apply(state);
    const step = { ...withKey({ edits: state, expanded: now.expanded }), change: describeEdit(state, next), made };
    state = next;
    return step;
  });
}

// What a change did, to be made again to another state: items added to and dropped from the lists, keys set and dropped
// in the objects, other values as they are after it
const LISTS = ["rules", "merges", "pinned", "others", "ungrouped"];
const MAPS = ["view", "labels", "substitutions"];
function changeBetween(a, b) {
  const has = (list, v) => list.some((w) => sameJson(v, w));
  return Object.keys(b).filter((k) => !sameJson(a[k], b[k])).map((k) => {
    if (LISTS.includes(k)) {
      const added = b[k].filter((v) => !has(a[k], v)), dropped = a[k].filter((v) => !has(b[k], v));
      return (e) => ({ ...e, [k]: [...e[k].filter((v) => !has(dropped, v) && !has(added, v)), ...added] });
    }
    if (MAPS.includes(k)) {
      const set = Object.fromEntries(Object.entries(b[k]).filter(([x, v]) => !sameJson(a[k][x], v)));
      const dropped = Object.keys(a[k]).filter((x) => !(x in b[k]));
      return (e) => ({ ...e, [k]: { ...without(e[k], (x) => !dropped.includes(x)), ...set } });
    }
    return (e) => ({ ...e, [k]: b[k] });
  });
}
// The history with its changes made again in ``order`` (indexes of ``steps``): one left out is removed, as if never
// made. A change that has nothing left to do goes too
function replaySteps(steps, now, order) {
  const states = statesOf(steps, now);
  const changes = steps.map((_, i) => changeBetween(states[i], states[i + 1]));
  let state = steps[0].edits;
  const made = order.map((i, at) => {
    const step = withKey({ ...steps[i], edits: state, expanded: steps[at].expanded });
    state = changes[i].reduce((e, change) => change(e), state);
    return step;
  });
  const last = withKey({ ...now, edits: state });
  return { steps: made.filter((s, i) => !sameJson(s.edits, (made[i + 1] || last).edits)), now: last };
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
  const family = step.change?.family;
  if (family) {
    const states = [...steps.map((s) => s.edits), step.edits];
    const k = steps.findIndex((s, i) => i >= rootStart(states) && s.change?.family === family);
    if (k >= 0) {
      const { get, set } = FAMILIES[family];
      const named = steps.map((s, i) => (i === k ? { ...s, change: familyChange(family, edits) } : s));
      return rewriteSteps(named, step, k, (e) => set(e, get(edits))).steps;
    }
  }
  const updated = step.change?.cutoff && updateCutoffStep(steps, step, edits.cutoff, edits.cutoffBasis, {});
  if (!updated) return [...steps, step];
  const before = updated.now;
  if (sameJson(before.edits, edits)) return updated.steps;
  return [...updated.steps, { ...before, change: describeEdit(before.edits, edits, names), made: step.made }];
}

// The name of a change of the tree: what changed from ``a`` to ``b`` (the states of ``edits``), as
// { label, detail }; null when it is no change of the tree (the impact model, a view option of its looks). ``names``: the rows' names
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
  const family = familyOf(a, b);
  if (family) return familyChange(family, b);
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
