# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The *Steps* panel of a tree and the undo history of its changes, in the page's script: read as text, and the pure
parts (js/steps.js, the order of js/steps-panel.js) run in node (no browser here)."""

import json
import shutil
import subprocess

import pytest

from lca_viewer.server import STATIC
from page_source import APP, body  # noqa: E402,F401

CSS = (STATIC / "style.css").read_text(encoding="utf-8")


def test_each_step_is_named_by_describe_edit():
    tab = body("TabTree")
    assert "describeEdit(before.edits, edits, names)" in tab and "const names = namesBefore.current;" in tab
    names = body("describeEdit")
    for label in ("Merge (", "Unmerge", "\"Group\" : \"Rule\"", "Ungroup: ", "Others: ", "Pin: ", "Unpin: ", "cutoffChange(",
                  "familyOf(a, b)", "Replaced input", "Rename: "):
        assert label in names, label
    assert names.rstrip().endswith("return null;\n}")  # not a change of the tree: no crumb
    assert "label: `Cut-off ${cutoff} " in APP


def test_reset_view_is_a_step():
    tab = body("TabTree")
    reset = tab[tab.index("function resetView("):tab.index("function undoLast") if "function undoLast" in tab else None]
    assert 'nextLabel.current = { label: "Reset"' in reset


def test_undo_and_the_breadcrumb_travel_through_the_same_steps():
    tab = body("TabTree")
    assert "const undoLast = () => travel(undoSteps.length - 1);" in tab
    assert "setRedoSteps([]);" in tab  # a new change drops the steps ahead
    assert "travel(c.target)" in tab
    assert "change: s.change, made: s.made" in tab and "change: r.change, made: r.made" in tab  # kept when undone and redone


def test_the_breadcrumb_is_the_steps_panel_beside_or_below_the_tree():
    tab = body("TabTree")
    assert "<div class=${`explore-body ${stepsAt}`}>" in tab and "${stepsPanel}" in tab
    panel = body("StepsPanel")
    assert 'aria-label="Steps of the tree"' in panel and "ahead" in panel and "aria-current=" in panel
    assert 'e.key === "ArrowUp"' in panel and "!e.altKey" in panel  # moved from the keys too
    assert "step-remove" in panel and "<input" not in panel and "<select" not in panel  # nothing edited there
    # folded: the icons of the steps, named (and valued) by their tooltips
    assert 'class="step-name step-icon"' in panel and "title=${c.label}" in panel
    assert ".steps-panel.right {" in CSS and ".steps-panel.bottom {" in CSS and ".breadcrumb" not in CSS
    assert "steps: order, group_flows:" in tab and 'attribution: "first_match"' in tab


def test_the_view_options_keep_their_sections_organise_by_renamed():
    bar = body("ViewBar")
    for label in ("Section by", "Group by", "Color by", "Rows", "Group flows", "Hide others", "Collapse singletons"):
        assert label in bar, label
    assert "Organise by" not in APP and "${ruleSet}" in bar


def test_the_totals_of_the_selection_start_with_the_impact():
    foot = body("TabTree")
    assert "Selected (${selectedTotals.count}): ${[`${fmt(selectedTotals.impact)} ${methodInfo.unit}`, selectedTotals.amounts]" in foot
    assert '.filter(Boolean).join(" · ")' in foot  # no dot left alone without amounts
    assert "Selected processes, merged processes and groups of processes" in foot  # the tip stays


def test_a_group_or_merge_is_named_in_place_in_the_same_step():
    tab = body("TabTree")
    assert 'nameNew(groupRows(selectedRows), "Group")' in tab and 'nameNew(mergeRows(selectedRows), "Merge")' in tab
    assert "groupName" not in tab and 'placeholder="group name"' not in tab  # no name typed before
    rename = tab[tab.index("function rename("):tab.index("function nameNew(")]
    assert "change: { label: `${made.kind}: ${final}`" in rename
    assert "amendStep.current = true" in rename  # the name's change is part of the group's step
    assert "if (amendStep.current && before && before.key !== editKey) amendStep.current = false;" in tab


def test_the_tab_cancels_the_step_that_a_change_undoes():
    tab = body("TabTree")
    for made in ("nextMade.current = { group }", "nextMade.current = { merge, absorbed, rules:",
                 "nextMade.current = { rename: key }", "nextMade.current = { product: groupId }"):
        assert made in tab, made
    for undone in ("rewrite(withoutGroup(undoSteps, undoBase.current, rules[i]))",
                   "rewrite(withoutMerge(undoSteps, undoBase.current, merge))",
                   "rewrite(withoutName(undoSteps, undoBase.current, key))",
                   "rewrite(withoutProductChange(undoSteps, undoBase.current, groupId))",
                   "updateCutoffStep(undoSteps, undoBase.current, cutoffNumber(next), basis)"):
        assert undone in tab, undone
    assert "if (!back?.()) undoLast();" in tab  # the notice of a cut-off updated in place restores what it reset
    assert "setUndoSteps((steps) => addStep(steps.slice(-99), step, edits, names));" in tab  # every step added


# ---------------------------------------------------------------- the steps, run
HARNESS = """
const fmt = (x) => String(x);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const CUTOFF_MODES = { parent: { label: "of parent", unit: "%" }, top: { label: "largest", unit: "rows" } };
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
ROWS
const fieldLabel = (f) => f;
const FLOW_FIELD_LABELS = { name: "name", compartment: "compartment" };
const ORGANIZE_FLOWS = { compartment: "Compartment", type: "Type" };
const organizeLabel = (f) => f;
const colorModeLabel = (m) => (m === "group" ? "Rules" : m);
const colorModeOf = (view) => (view.groupColors ? view.colorBy || "group" : "none");
STEPS
const first = () => ({ root: { index: 0, name: "bread", location: "GLO" }, amount: 1, method: 0, cutoff: 0, cutoffBasis: "parent",
  chartMethods: [], rules: [], pinned: [], others: [], merges: [], substitutions: {}, labels: {}, ungrouped: [],
  view: { groupByRules: true, groupProducts: false } });
const state = (edits) => ({ key: JSON.stringify(edits), edits, expanded: [] });
// A tab: its changes recorded one after the other as the tab records them
function tab(start = {}) {
  const t = { steps: [], now: state({ ...first(), ...start }) };
  t.make = (change, made) => {
    const edits = { ...t.now.edits, ...change };
    t.steps.push({ ...t.now, change: describeEdit(t.now.edits, edits), made });
    t.now = state(edits);
    return t;
  };
  t.take = (done) => { if (done) Object.assign(t, done); return !!done; };
  t.crumbs = () => t.steps.map((s) => s.change && s.change.label);
  // every state a crumb or an undo can show, the current one last
  t.states = () => [...t.steps, t.now].map((s) => s.edits);
  t.keysMatch = () => [...t.steps, t.now].every((s) => s.key === JSON.stringify(s.edits));
  return t;
}
const group = (name, products, scope = "0") => ({ name, predicate: { products }, scope });
const makeGroup = (t, g) => t.make({ rules: [...t.now.edits.rules, g] }, { group: g });
const makeMerge = (t, products, removed = []) => {
  const merge = { scope: "0", products };
  const absorbed = t.now.edits.merges.filter((m) => m.products.some((p) => products.includes(p)));
  return t.make({ merges: [...t.now.edits.merges.filter((m) => !absorbed.includes(m)), merge],
    rules: t.now.edits.rules.filter((r) => !removed.includes(r)) }, { merge, absorbed, rules: removed });
};
const rename = (t, key, name) => t.make({ labels: { ...t.now.edits.labels, [key]: name } }, { rename: key });
const cut = (t, cutoff) => {
  const done = updateCutoffStep(t.steps, t.now, cutoff, "parent");
  if (!t.take(done)) t.make({ cutoff, pinned: [], others: [] }, null);
  return t;
};
// a change recorded as the tab records any it does not make through a rewrite (default settings, a saved view)
const load = (t, change) => {
  const edits = { ...t.now.edits, ...change };
  t.steps = addStep(t.steps, { ...t.now, change: describeEdit(t.now.edits, edits) }, edits);
  t.now = state(edits);
  return t;
};
const out = {};
SCENARIOS
console.log(JSON.stringify(out));
"""


def run_steps(scenarios: str) -> dict:  # ``scenarios`` fill ``out``
    source = (STATIC / "js" / "steps.js").read_text(encoding="utf-8")
    source = source[source.index("// A step is {"):]  # without the imports and the export list
    rows = (STATIC / "js" / "rows.js").read_text(encoding="utf-8")
    start = rows.index("function groupingOf(")
    grouping = rows[start:rows.index("\n", rows.index("const flowGrouping = ", start)) + 1]
    script = HARNESS.replace("ROWS", grouping).replace("STEPS", source).replace("SCENARIOS", scenarios)
    result = subprocess.run(["node", "-e", script], capture_output=True, text=True, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="needs node")


@needs_node
def test_ungroup_cancels_the_group_step():
    got = run_steps("""
const g = group("group 1", [1, 2]);
const t = makeGroup(makeMerge(tab(), [3, 4]), g);
t.take(withoutGroup(t.steps, t.now, g));
out.last = { crumbs: t.crumbs(), rules: t.now.edits.rules, merges: t.now.edits.merges.length, keys: t.keysMatch() };
// not the last step: the later ones stay, without the group; one about the group's own row goes
const u = makeGroup(tab(), g);
rename(u, "r:0/g:group 1", "mine");
u.make({ others: ["0/g:group 1"] }, null);
u.make({ others: ["0/g:group 1", "0/9"] }, null);
makeMerge(u, [3, 4]);
u.take(withoutGroup(u.steps, u.now, g));
out.middle = { crumbs: u.crumbs(), states: u.states().map((e) => [e.rules.length, e.others, Object.keys(e.labels).length]) };
// renamed since (the Rules panel, or named once made): the same group, by what it takes
const v = makeGroup(tab(), g);
v.make({ rules: [{ ...g, name: "other name" }] }, null);
v.take(withoutGroup(v.steps, v.now, { ...g, name: "other name" }));
out.renamed = { crumbs: v.crumbs(), rules: v.now.edits.rules };
// "Group by rules", switched on for the group alone, goes back off
const w = tab({ view: { groupByRules: false, groupProducts: false } });
w.make({ rules: [g], view: { groupByRules: true, groupProducts: false } }, { group: g });
w.make({ method: 1 }, null);
w.take(withoutGroup(w.steps, w.now, g));
out.off = w.states().map((e) => e.view.groupByRules);
""")
    assert got["last"] == {"crumbs": ["Merge (2)"], "rules": [], "merges": 1, "keys": True}
    assert got["middle"]["crumbs"] == ["Others: 1 row", "Merge (2)"]
    assert got["middle"]["states"] == [[0, [], 0], [0, ["0/9"], 0], [0, ["0/9"], 0]]
    assert got["renamed"] == {"crumbs": [], "rules": []}
    assert got["off"] == [False, False]


@needs_node
def test_the_options_applied_all_at_once_are_listed_as_steps():
    got = run_steps("""
const now = state({ ...first(), cutoff: 2, view: { groupByRules: true, groupProducts: true, groupFields: [], groupFlows: false, organizeFlows: "compartment" } });
const defaults = { setName: "Default", rules: [] };
const listed = (order) => seedSteps(now, defaults, order).map((s) => s.change.label);
out.byDefault = listed([]);
out.asKept = listed(["cutoff", "product", "rules"]);
out.start = seedSteps(now, defaults)[0].edits;
out.nothing = seedSteps(state({ ...first(), view: { groupByRules: false, groupProducts: false, groupFields: [], groupFlows: true, organizeFlows: "compartment" } }), defaults);
// colour and section are steps too: off again, its step goes
const looks = { ...first(), view: { groupByRules: false, groupProducts: false, groupFields: [], groupFlows: true,
  groupColors: true, colorBy: "location", organize: "type", organizeFlows: "none" } };
out.looks = seedSteps(state(looks), defaults).map((s) => s.change.label);
const t = tab({ view: { groupByRules: false, groupColors: false, colorBy: "group" } });
const set = (view) => { const edits = { ...t.now.edits, view: { ...t.now.edits.view, ...view } };
  t.steps = addStep(t.steps, { ...t.now, change: describeEdit(t.now.edits, edits) }, edits); t.now = state(edits); };
set({ colorBy: "location", groupColors: true });
set({ colorBy: "type" });
out.recoloured = t.crumbs();
set({ groupColors: false, colorBy: "group" });
out.uncoloured = t.crumbs();
""")
    assert got["byDefault"] == ["Group by rules on", "Group by product", "Group flows off", "Cut-off 2 %"]
    assert got["asKept"] == ["Cut-off 2 %", "Group by product", "Group flows off", "Group by rules on"]
    assert got["start"]["cutoff"] == 0 and got["start"]["view"]["groupByRules"] is False
    assert got["nothing"] == []
    assert got["looks"] == ["Section by type", "No sections of flows", "Color by location"]
    assert got["recoloured"] == ["Color by type"] and got["uncoloured"] == []


@needs_node
def test_a_group_no_step_made_stays_a_step():
    got = run_steps("""
const g = group("bread", [1, 2]);
const before = tab({ rules: [g] });  // there before the first step (a restored tab)
before.make({ others: ["0/9"] }, null);
out.before = withoutGroup(before.steps, before.now, g);
const loaded = tab().make({ rules: [g] }, null);  // brought in by a saved view
out.view = withoutGroup(loaded.steps, loaded.now, g);
out.product = withoutProductChange(tab({ ungrouped: ["0/g:product:x"] }).steps, state({ ...first(), ungrouped: ["0/g:product:x"] }), "0/g:product:x");
const merged = tab({ merges: [{ scope: "0", products: [1, 2] }] });
out.merge = withoutMerge(merged.steps, merged.now, merged.now.edits.merges[0]);
makeMerge(merged, [1, 2, 3]);  // replaces the merge from before: unmerging cannot be a step back
out.absorbed = withoutMerge(merged.steps, merged.now, merged.now.edits.merges[0]);
""")
    assert got == {"before": None, "view": None, "product": None, "merge": None, "absorbed": None}


@needs_node
def test_unmerge_cancels_the_merge_and_brings_back_the_group_it_removed():
    got = run_steps("""
const g = group("EU", [1, 2]);
const t = makeGroup(tab(), g);
makeMerge(t, [1, 2], [g]);
rename(t, "r:0/m:1+2", "mill");
t.make({ others: ["0/m:1+2/7"] }, null);
t.make({ pinned: ["0/9"] }, null);
t.take(withoutMerge(t.steps, t.now, { scope: "0", products: [2, 1] }));
out.one = { crumbs: t.crumbs(), states: t.states().map((e) => [e.rules.map((r) => r.name), e.merges.length, e.others, e.labels]), keys: t.keysMatch() };
// a merge that replaced a merge: both go (Unmerge splits into the original processes)
const u = makeMerge(tab(), [1, 2]);
u.make({ others: ["0/9"] }, null);
makeMerge(u, [1, 2, 3]);
u.take(withoutMerge(u.steps, u.now, { scope: "0", products: [1, 2, 3] }));
out.chain = { crumbs: u.crumbs(), merges: u.states().map((e) => e.merges.length) };
// a group made since under the name of the one to restore: a step
const v = makeGroup(tab(), g);
makeMerge(v, [1, 2], [g]);
makeGroup(v, group("EU", [5, 6]));
out.clash = withoutMerge(v.steps, v.now, { scope: "0", products: [1, 2] });
""")
    assert got["one"]["crumbs"] == ["Group: EU", "Pin: 1 row"] and got["one"]["keys"] is True
    assert got["one"]["states"] == [[[], 0, [], {}], [["EU"], 0, [], {}], [["EU"], 0, [], {}]]
    assert got["chain"] == {"crumbs": ["Others: 1 row"], "merges": [0, 0]}
    assert got["clash"] is None


@needs_node
def test_original_name_cancels_the_renames_of_the_row():
    got = run_steps("""
const t = rename(tab(), "p:1", "a");
rename(t, "p:2", "other");
rename(t, "p:1", "b");
t.take(withoutName(t.steps, t.now, "p:1"));
out.all = { crumbs: t.crumbs(), labels: t.states().map((e) => e.labels) };
const named = tab({ labels: { "p:1": "kept" } });
rename(named, "p:1", "b");
out.before = withoutName(named.steps, named.now, "p:1");
const m = tab();  // named in place with its merge: the name is that step's
m.make({ merges: [{ scope: "0", products: [1, 2] }], labels: { "r:0/m:1+2": "x" } }, { merge: { scope: "0", products: [1, 2] }, absorbed: [], rules: [] });
rename(m, "r:0/m:1+2", "y");
out.merge = withoutName(m.steps, m.now, "r:0/m:1+2");
""")
    assert got["all"] == {"crumbs": ["Rename: other"], "labels": [{}, {"p:2": "other"}]}
    assert got["before"] is None and got["merge"] is None


@needs_node
def test_regroup_cancels_ungroup_of_a_product_group():
    got = run_steps("""
const id = "0/g:product:bread";
const t = tab().make({ ungrouped: [id] }, { product: id });
t.make({ others: ["0/9"] }, null);
t.take(withoutProductChange(t.steps, t.now, id));
out.regroup = { crumbs: t.crumbs(), ungrouped: t.states().map((e) => e.ungrouped.length) };
const u = tab({ ungrouped: [id] }).make({ ungrouped: [] }, { product: id });  // regrouped, then ungrouped again
u.take(withoutProductChange(u.steps, u.now, id));
out.ungroup = { crumbs: u.crumbs(), ungrouped: u.now.edits.ungrouped };
""")
    assert got["regroup"] == {"crumbs": ["Others: 1 row"], "ungrouped": [0, 0]}
    assert got["ungroup"] == {"crumbs": [], "ungrouped": ["0/g:product:bread"]}


@needs_node
def test_there_is_one_cut_off_step():
    got = run_steps("""
const t = tab().make({ others: ["0/1"] }, null);
cut(t, 1);
t.make({ pinned: ["0/2"] }, null);
makeMerge(t, [3, 4]);
t.make({ others: ["0/5"] }, null);
cut(t, 2);
out.one = { crumbs: t.crumbs(), cuts: t.states().map((e) => [e.cutoff, e.pinned, e.others]), keys: t.keysMatch() };
// back to the cut-off it started from, with nothing reset: no step left
const u = tab().make({ method: 1 }, null);
cut(u, 5);
cut(u, 0);
out.back = u.crumbs();
// ... but a step that reset pins still undoes something
const v = tab().make({ pinned: ["0/2"] }, null);
cut(v, 5);
cut(v, 0);
out.reset = v.crumbs();
""")
    assert got["one"]["crumbs"] == ["Others: 1 row", "Cut-off 2 %", "Merge (2)"] and got["one"]["keys"] is True
    # before the cut-off step, the cut-off and moved rows of then; after it, the new cut-off only, nothing pinned or moved
    assert got["one"]["cuts"] == [[0, [], []], [0, [], ["0/1"]], [2, [], []], [2, [], []]]
    assert got["back"] == [None]
    assert got["reset"] == ["Pin: 1 row", "Cut-off 0 %"]


@needs_node
def test_default_settings_and_saved_views_update_the_cut_off_step():
    got = run_steps("""
const t = tab();
cut(t, 5);
t.make({ pinned: ["0/2"] }, null);
// the cut-off and a view option (default settings): no second cut-off step, the pins stay
load(t, { cutoff: 2, view: { groupByRules: false, groupProducts: false } });
out.view = { crumbs: t.crumbs(), states: t.states().map((e) => [e.cutoff, e.pinned.length, e.view.groupByRules]), keys: t.keysMatch() };
// the cut-off alone: the step is updated, nothing added
load(t, { cutoff: 3, cutoffBasis: "top" });
out.alone = { crumbs: t.crumbs(), cuts: t.states().map((e) => `${e.cutoff} ${e.cutoffBasis}`) };
// a saved view with rows moved: its other changes are a step, named by them
load(t, { cutoff: 4, cutoffBasis: "parent", others: ["0/7"] });
out.rows = { crumbs: t.crumbs(), cuts: t.states().map((e) => e.cutoff), others: t.now.edits.others };
// back to the cut-off the tree started with: the cut-off step has nothing left to undo
load(t, { cutoff: 0, others: [] });
out.back = { crumbs: t.crumbs(), cuts: t.states().map((e) => e.cutoff) };
// no cut-off step yet: the change is the step, and the one the next cut-off updates
const u = load(tab(), { cutoff: 1 });
cut(load(u, { cutoff: 2 }), 3);
out.first = u.crumbs();
""")
    assert got["view"]["crumbs"] == ["Cut-off 2 %", "Pin: 1 row", "Group by rules off"] and got["view"]["keys"] is True
    assert got["view"]["states"] == [[0, 0, True], [2, 0, True], [2, 1, True], [2, 1, False]]
    assert got["alone"] == {"crumbs": ["Cut-off 3 rows", "Pin: 1 row", "Group by rules off"],
                            "cuts": ["0 parent", "3 top", "3 top", "3 top"]}
    assert got["rows"] == {"crumbs": ["Cut-off 4 %", "Pin: 1 row", "Group by rules off", "Others: 1 row"], "cuts": [0, 4, 4, 4, 4],
                           "others": ["0/7"]}
    assert not [c for c in got["back"]["crumbs"] if c and c.startswith("Cut-off")] and set(got["back"]["cuts"]) == {0}
    assert got["first"] == ["Cut-off 3 %"]


@needs_node
def test_a_view_option_switched_back_cancels_its_step_another_choice_takes_its_place():
    got = run_steps("""
// as the tab records a view option: its name, then one step at most for it (addStep)
function option(t, view) {
  const edits = { ...t.now.edits, view: { ...t.now.edits.view, ...view } };
  t.steps = addStep(t.steps, { ...t.now, change: describeEdit(t.now.edits, edits) }, edits);
  t.now = state(edits);
  return t;
}
const by = (k) => processGrouping(k);
const t = tab({ view: { groupByRules: false, groupProducts: false, groupFields: [], hideOthers: false } });
option(t, { hideOthers: true });
t.make({ others: ["0/9"] }, null);
option(t, { groupByRules: true });
out.on = t.crumbs();
option(t, { hideOthers: false });
out.off = { crumbs: t.crumbs(), hidden: t.states().map((e) => !!e.view.hideOthers) };
option(t, by("product"));
option(t, by("location"));
out.replaced = { crumbs: t.crumbs(), fields: t.now.edits.view.groupFields, product: t.now.edits.view.groupProducts, keys: t.keysMatch() };
option(t, by(null));
out.none = t.crumbs();
""")
    assert got["on"] == ["Hide others on", "Others: 1 row", "Group by rules on"]
    assert got["off"] == {"crumbs": ["Others: 1 row", "Group by rules on"], "hidden": [False, False, False]}
    assert got["replaced"] == {"crumbs": ["Others: 1 row", "Group by rules on", "Group by location"],
                               "fields": ["location"], "product": False, "keys": True}
    assert got["none"] == ["Others: 1 row", "Group by rules on"]


@needs_node
def test_steps_are_moved_and_removed_and_apply_in_their_order():
    got = run_steps("""
const t = tab({ view: { groupByRules: false, groupProducts: false, groupFields: [] } });
cut(t, 5);
makeMerge(t, [3, 4]);
t.make({ view: { ...t.now.edits.view, ...processGrouping("location") } }, null);
out.made = orderKeys(t.steps, t.now);
const moved = replaySteps(t.steps, t.now, [2, 0, 1]);
out.moved = { keys: orderKeys(moved.steps, moved.now), crumbs: moved.steps.map((s) => s.change.label),
  same: JSON.stringify(moved.now.edits.merges) === JSON.stringify(t.now.edits.merges) && moved.now.edits.cutoff === 5 };
const removed = replaySteps(t.steps, t.now, [0, 2]);
out.removed = { keys: orderKeys(removed.steps, removed.now), merges: removed.now.edits.merges.length, cutoff: removed.now.edits.cutoff };
""")
    assert got["made"] == ["cutoff", "0/m:3+4", "by:location"]
    assert got["moved"] == {"keys": ["by:location", "cutoff", "0/m:3+4"],
                            "crumbs": ["Group by location", "Cut-off 5 %", "Merge (2)"], "same": True}
    assert got["removed"] == {"keys": ["cutoff", "by:location"], "merges": 0, "cutoff": 5}
