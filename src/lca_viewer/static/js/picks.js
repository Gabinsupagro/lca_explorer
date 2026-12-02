// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The picks of the left sidebar (impact models, rule set, names) and the *Methods* panel: `initPicks`, `savePicks`, `defaultPicks`, `ImpactModelList`, `modelCycle`, `MethodMenu`, the name display (`NameDisplay`, `ModelNameFormat`), `AddMethodsDialog`, the reference model.
import { useContext, useEffect, useMemo, useState } from "preact/hooks";
import { html } from "./html.js";
import { PROJECT, serverRequest, STORAGE_KEY, useGet } from "./api.js";
import { count, plural, truncate } from "./format.js";
import { loadOption, loadPreference, loadSetting, saveOption, savePreference, saveSetting } from "./prefs.js";
import {
  DEFAULT_NAME_FORMAT, DEFAULT_RECIPE, familyKey, flowHeaderLine, flowTitleNames, METHOD_TOKENS, methodLabel, methodPath,
  nameFormat, namingOf, processHeaderLine, RecipeEditor, sameRecipe
} from "./names.js";
import { RULE_PALETTES } from "./colors.js";
import { DEFAULT_VIEW, defaultStart, defaultView, oneGrouping, withOrganize } from "./rows.js";
import { currentRule, defaultRuleSet } from "./rules.js";
import { EmptyState, Modal, Popover } from "./overlays.js";
import { MenuButton } from "./menus.js";
import { ListView, pointOf } from "./list.js";
import { MappingMenu } from "./mapping-files.js";
import { EditorContext, PicksContext, SETTINGS } from "./state.js";
import { findModels, MODEL_SEARCH, modelQuery, modelSource, PanelSearch, useFilterShown } from "./search.js";
import { toPredicate } from "./query.js";

export {
  AddMethodsDialog, defaultNameFormat, defaultNaming, defaultPicks, familyOf, ImpactModelList, initPicks, LibraryCoverage, methodKey, MethodMenu,
  methodNamed, methodSummary, modelCycle, ModelNameFormat, NameDisplay, preferredStart, preferredView, RECIPE_PREFERENCES, ReferenceMenu, sameJson,
  savePicks, saveViewPreferences, useReferenceMethod
};

// The forms of the Brightway projects section: a new project (empty, or from a backup such as
// BAFU on files.brightway.dev), a database added to a project (ecoSpold2, SimaPro CSV, BAFU, ecoinvent
// with the user's account, with or without the default biosphere and methods), a deletion.
// Each starts a job.
// The key of an impact model by its name (the models chosen at a build, as a Set of keys)
const methodKey = (name) => name.join("\u001f");
// The **impact model list** (docs/glossary.md, U1): a list whose sections are the impact methods (``familyKey``) and whose
// rows are the impact models, with a mark column: the cycle in the Methods panel (``modelCycle``: ✓ shown together, ★
// the main model), the tick where models are chosen for a build, a copy or an addition. ``rows``: [{ key, model: { name,
// unit, library?, matched?, factors? } }]; ``foldedAtFirst(method)``: the sections folded at first (all of them by
// default); ``onOpen`` / ``onUse`` / ``hint``: the row gestures (``ListView``). ``filter``, ``unfolded``, ``empty``,
// ``columnsKey``: for an owner with a search of its own (the Methods panel): no filter box, every section open while it
// searches, its words for an empty list and its own columns. To choose models: ``methods`` ([{ name,
// unit, … }]) and ``chosen`` / ``setChosen`` (a Set of ``methodKey``) in place of ``rows`` and ``mark``: a tick, which a
// double-click (Enter) on a row steps too.
function ImpactModelList({ rows: given, mark: cycle, methods, chosen, setChosen, foldedAtFirst = () => true, onOpen, onUse: use, hint: tip,
  rowClass, className = "", filter, unfolded = false, empty = "No impact model.", columnsKey }) {
  const picking = !!setChosen;
  const rows = useMemo(() => given || methods.map((model) => ({ key: methodKey(model.name), model })), [given, methods]);
  const mark = picking ? tickMark(chosen, setChosen) : cycle;
  const onUse = picking ? (r) => mark.step(r) : use;
  const hint = picking ? "Its box, a double-click or Enter: choose it or leave it out" : tip;
  const order = useMemo(() => [...new Set(rows.map((r) => familyKey(r.model)))], [rows]);
  const sections = (shown) => {
    const by = new Map(order.map((family) => [family, []]));
    shown.forEach((r) => by.get(familyKey(r.model)).push(r));
    return [...by].filter(([, items]) => items.length).map(([family, items]) => ({ key: family, label: family, items, open: unfolded }));
  };
  const name = (m) => { const p = methodParts(m); return html`${p.main}${p.qual && html` <span class="muted">${p.qual}</span>`}`; };
  const lossy = (m) => m.library && m.matched < m.factors;
  return html`<${ListView} columnsKey=${columnsKey || "impactModelColumns"} className=${`model-list ${className}`} noun="model" rows=${rows} rowKey=${(r) => r.key}
    filter=${filter ?? rows.length > 8} filterLabel="Filter the models" mark=${mark} sections=${sections} foldedAtFirst=${foldedAtFirst}
    onOpen=${onOpen} onUse=${onUse} hint=${hint} rowClass=${rowClass} nameWidth=${120} empty=${empty}
    match=${(r) => `${r.model.name.join(" ")} ${r.model.unit || ""}`}
    columns=${[
      { key: "name", label: "Impact model", value: (r) => r.model.name.join(" | "), cell: (r) => name(r.model),
        tip: (r) => `${r.model.name.join(" | ")}${r.model.unit ? ` [${r.model.unit}]` : ""}${r.model.library ? `\nMethods library: ${r.model.matched} of ${r.model.factors} factors on flows of the project` : ""}`,
        chip: (r) => lossy(r.model) && html`<span class="coverage-note" title=${`${count(r.model.factors - r.model.matched)} of its ${count(r.model.factors)} factors find no elementary flow of the project: a build leaves them out`}>${count(r.model.matched)}/${count(r.model.factors)} factors</span>` },
      { key: "unit", label: "Unit", kind: "unit", width: 78, value: (r) => r.model.unit || "" },
      // the parts of the name, columns chosen by a right-click on the headers
      ...[["family", "Impact method"], ["source", "Source"], ["category", "Category"], ["indicator", "Indicator"]].map(([part, label]) => (
        { key: part, label, hidden: true, width: 120, value: (r) => methodPath(r.model)[part] || "" })),
    ]} />`;
}
// The tick of the impact models chosen (a Set of ``methodKey``): a row, or all the rows of an impact method
function tickMark(chosen, setChosen) {
  const set = (list, on) => {
    const next = new Set(chosen);
    list.forEach((r) => (on ? next.add(r.key) : next.delete(r.key)));
    setChosen(next);
  };
  return { kind: "tick", state: (r) => (chosen.has(r.key) ? "on" : "off"), step: (r) => set([r], !chosen.has(r.key)), setAll: set,
    label: (r) => r.model.name.join(" | "), title: (r) => (chosen.has(r.key) ? "Chosen: click to leave it out" : "Click to choose it") };
}
// The methods of the library ticked for a build: how many of their factors find an elementary flow of the project (by
// flow code, else name and compartments), how many a build drops. ``biosphere``: the project's flow databases. A method
// copied from another release of ecoinvent loses the factors of the flows that release added, renamed or split.
function LibraryCoverage({ methods, chosen, biosphere }) {
  const ticked = methods.filter((m) => m.library && chosen.has(methodKey(m.name)));
  if (!ticked.length) return null;
  const matched = ticked.reduce((a, m) => a + m.matched, 0);
  const mapped = ticked.reduce((a, m) => a + (m.mapped || 0), 0);
  const total = ticked.reduce((a, m) => a + m.factors, 0);
  const lossy = ticked.filter((m) => m.matched < m.factors).sort((a, b) => (b.factors - b.matched) - (a.factors - a.matched));
  const from = [...new Set(ticked.flatMap((m) => m.databases || []))].filter((d) => !(biosphere || []).includes(d));
  return html`
    <div class=${`library-coverage${lossy.length ? " lossy" : ""}`}>
      <p><b>Methods library</b>: ${plural(ticked.length, "model")} ticked.
        ${lossy.length ? html` ${count(matched)} of ${count(total)} factors find an elementary flow of the project; <b>${count(total - matched)} are dropped</b>${` (${plural(lossy.length, "model")}): `}flows its biosphere${biosphere?.length ? ` (${biosphere.join(", ")})` : ""} does not have, or names otherwise (a mapping file may find them).`
          : ` All their ${count(total)} factors find an elementary flow of the project.`}
        ${mapped > 0 && html` The mapping files help ${count(mapped)} of them reach ${mapped === 1 ? "a flow" : "flows"}.`}
        ${from.length > 0 && html` <span class="muted">Their factors were read on ${from.join(", ")}: they are found here by flow code (the UUID ecoinvent keeps across releases), else by name and compartments.</span>`}
        <${Popover} label="About methods of another release" text="A factor characterises one elementary flow. ecoinvent publishes its methods for each release, on that release's elementary flows. Flows keep their code (UUID) from one release to the next, so most factors are found; the flows a newer release added are not in an older biosphere (their factors are dropped and change nothing: no exchange of the database uses them), but flows renamed, split or replaced are lost too, and their impacts with them. For an older database, prefer the methods of its own release (those of the project), or copy them from a project of that release." /></p>
      ${lossy.length > 0 && html`<ul class="report-list">${lossy.slice(0, 8).map((m) => html`<li key=${methodKey(m.name)}>${m.name.slice(1).join(" | ")}${" "}<span class="muted small">${count(m.matched)} of ${count(m.factors)} factors (${count(m.factors - m.matched)} dropped)</span></li>`)}
        ${lossy.length > 8 && html`<li class="muted small">and ${plural(lossy.length - 8, "model")} more</li>`}</ul>`}
    </div>`;
}

// A method to read the factors of another against (e.g. the one a new method replaces), among ``choices`` (the methods
// ticked in the Methods panel): kept by name, since positions move when a model is rebuilt, and shared by the
// Uncharacterised panels
function useReferenceMethod(info, choices) {
  const [name, setName] = useState(() => { try { return JSON.parse(loadPreference("coverageReference", "null")); } catch { return null; } });
  const k = name ? methodNamed(info, name) : -1;
  const choose = (i) => {
    const n = i >= 0 ? info.methods[i].name : null;
    setName(n);
    savePreference("coverageReference", JSON.stringify(n));
  };
  return [k >= 0 && choices.includes(k) ? k : null, choose];
}

// The model a coverage list is compared with: a menu of the impact models ticked in the Methods panel (but the main
// one), "none" first; the one chosen is ticked
function ReferenceMenu({ info, value, onChange, choices, exclude }) {
  const listed = [...choices].sort((x, y) => x - y).filter((i) => i !== exclude);
  const name = (i) => `${familyKey(info.methods[i])} · ${methodPath(info.methods[i]).rest.slice(1).join(" | ") || familyKey(info.methods[i])}`;
  return html`
    <span class="reference-menu" title=${listed.length ? "Its factors are shown next to the flows: a flow it characterises and the main model does not is likely a gap. The models ticked in the Methods panel."
      : "Tick impact models in the Methods panel to compare with them"}>
      <span class="view-group-label">Compare with</span>
      <${MenuButton} className="" title="Compare with another impact model" label=${html`${value == null ? "none" : truncate(name(value), 48)} ▾`}
        items=${[{ key: "none", label: `${value == null ? "✓ " : ""}None`, run: () => onChange(-1) },
          ...listed.map((i) => ({ key: `m${i}`, label: `${value === i ? "✓ " : ""}${name(i)}`, title: info.methods[i].name.join(" | "), run: () => onChange(i) }))]} />
    </span>`;
}
// ---------------------------------------------------------------- picks: impact methods and group rules
// The impact methods and the group rules are chosen once for the workspace and shared by all tabs (the Methods and
// Rules panel on the left). The options of the view (display, cut-off, colours, columns…) belong to each tab
// (the view options strip, key v). Methods: the *active* method (tree, charts, totals) and the ones *shown together* (the several
// methods chart, the heat map). Rules: named sets, one of them active; rules scoped to a row of one tree stay in
// their tab. Kept per project in ``localStorage``, by method name (positions change when a model is rebuilt).
const PICKS_KEY = `${STORAGE_KEY}.lens`;  // the key of the browser storage keeps its first name
const RECIPE_PREFERENCES = { main: "recipeMain", secondary: "recipeSecondary", flowMain: "recipeFlowMain", flowSecondary: "recipeFlowSecondary" };
// What a new tab starts with (Settings › View options, *A new tab starts with*): the default view (``defaultView``,
// ``defaultStart``), or the view options of the last tab changed (kept by ``saveViewPreferences``). A tab restored when
// the page opens (``restored``) keeps only part of its view (its cut-off and grouping): the rest is the last tab's.
const fromLastTab = (restored) => restored || loadSetting("newTab", "default") === "last";
const preferredView = (restored) => (fromLastTab(restored) ? oneGrouping(withOrganize({
  ...Object.fromEntries(Object.entries(DEFAULT_VIEW).map(([key, fallback]) => [key, loadOption(key, fallback)])),
  recipe: Object.fromEntries(Object.entries(RECIPE_PREFERENCES).map(([part, key]) => [part, loadPreference(key, DEFAULT_RECIPE[part])])),
}, { splitByType: loadPreference("splitByType", "0") === "1", ...(loadPreference("organize", "") ? { organize: true } : {}) })) : defaultView());
// Its display and cut-off; the last tab's display, if so (its cut-off is not kept)
const preferredStart = (restored) => (fromLastTab(restored) ? { ...defaultStart(), display: loadPreference("display", defaultStart().display) } : defaultStart());
// The names are not a preference of the tabs any more (they are the name display, an app setting): ``naming`` and the recipe
// preferences are only read once, to start the picks (namingOf)
function saveViewPreferences({ view, display, orientation }) {
  for (const key of Object.keys(DEFAULT_VIEW)) if (key !== "naming") saveOption(key, view[key] ?? DEFAULT_VIEW[key]);
  savePreference("display", display);
  savePreference("orientation", orientation);
}
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const methodNamed = (info, name) => info.methods.findIndex((m) => m.name.join("|") === (name || []).join("|"));
const familyOf = (info, k) => info.methods.flatMap((m, i) => (familyKey(m) === familyKey(info.methods[k]) ? [i] : []));

// The defaults of the picks (the name display; Settings › Methods, Rules): what a database opened with no picks yet starts with,
// and *Default settings*. The impact models are kept by name ({ main, shown }), for every database: those this one has;
// none, its default model and the models of its impact method.
const defaultNameFormat = () => ({ ...DEFAULT_NAME_FORMAT, ...loadSetting("modelNames", {}) });
function defaultNaming() {
  const saved = loadSetting("naming", null);
  return saved && typeof saved === "object" ? { recipe: { ...DEFAULT_RECIPE, ...saved } } : null;
}
// Names are the app's settings (the name display), the same for every database. A database saved before kept its own:
// the first one opened since gives them to the settings, once
function migrateNames(stored) {
  if (loadPreference("namesMigrated", "")) return;
  savePreference("namesMigrated", "1");
  if (loadSetting("naming", null) == null) {
    const { recipe } = namingOf(stored?.naming);
    if (!sameRecipe(recipe, DEFAULT_RECIPE)) saveSetting("naming", recipe);
  }
  const format = { ...DEFAULT_NAME_FORMAT, ...(stored?.nameFormat || {}) };
  if (loadSetting("modelNames", null) == null && !sameJson(format, DEFAULT_NAME_FORMAT)) saveSetting("modelNames", format);
}
function defaultModels(info) {
  const saved = loadSetting("methods", null);
  const shown = [...new Set((saved?.shown || []).map((n) => methodNamed(info, n)).filter((i) => i >= 0))];
  let method = saved?.main ? methodNamed(info, saved.main) : -1;
  if (method < 0) method = shown.length ? shown[0] : info.default_method;
  return { method, chartMethods: shown.length ? [...new Set([method, ...shown])].sort((a, b) => a - b) : familyOf(info, method) };
}
function defaultPicks(info) {
  const { name, rules } = defaultRuleSet();
  return { ...defaultModels(info), set: name, rules, nameFormat: defaultNameFormat(), naming: defaultNaming() || { recipe: { ...DEFAULT_RECIPE } } };
}

// Before a project was opened whole, each of its databases had picks of its own (kept under "<project>-<database>"):
// a project with none yet takes theirs, their rule sets together
function formerPicks() {
  let found = null;
  try {
    for (let i = 0; PROJECT && i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key.startsWith(`${STORAGE_KEY}-`) || !key.endsWith(".lens")) continue;
      const picks = JSON.parse(localStorage.getItem(key));
      found = found ? { ...found, sets: { ...picks.sets, ...found.sets } } : picks;
    }
  } catch { /* none that reads */ }
  return found;
}
// The picks of the workspace: what was kept, else that of ``seed`` (the first tab of a workspace saved before the
// picks), else the defaults of Settings (``defaultPicks``)
function initPicks(info, seed) {
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(PICKS_KEY) || "null"); } catch { /* none */ }
  stored ||= formerPicks();
  migrateNames(stored);
  const sameLayout = seed?.layout === info.layout;
  const seeded = (name, k) => { const i = name ? methodNamed(info, name) : -1; return i >= 0 ? i : sameLayout && k < info.methods.length ? k : -1; };
  const first = stored || seed ? null : defaultModels(info);
  let method = stored ? methodNamed(info, stored.method) : seed ? seeded(seed.methodName, seed.method) : first.method;
  if (method < 0) method = info.default_method;
  const chart = stored ? (stored.chartMethods || []).map((n) => methodNamed(info, n))
    : seed?.chartMethods ? seed.chartMethods.map((k, n) => seeded(seed.chartMethodNames?.[n], k)) : first?.chartMethods ?? null;
  const seeded_rules = (seed?.rules || []).filter((r) => r.scope === "*");
  const ruleSet = defaultRuleSet();
  const kept = stored?.sets && Object.keys(stored.sets).length ? stored.sets : seeded_rules.length ? { Default: seeded_rules } : { [ruleSet.name]: ruleSet.rules };
  const sets = Object.fromEntries(Object.entries(kept).map(([name, rules]) => [name, rules.map(currentRule)]));
  return {
    method, chartMethods: chart ? chart.filter((k) => k >= 0) : familyOf(info, method), sets, set: stored?.set in sets ? stored.set : Object.keys(sets)[0],
    attribution: stored?.attribution === "direct" ? "direct" : "first_match",  // of the impacts to the rules: the Rules contribution and Compare
    nameFormat: defaultNameFormat(),  // the names are the app's settings (the name display)
    naming: defaultNaming() || { recipe: { ...DEFAULT_RECIPE } },
    palettes: stored?.palettes && typeof stored.palettes === "object" ? stored.palettes : {},  // the user's own: name -> colours
    palette: stored?.palette in RULE_PALETTES || stored?.palette in (stored?.palettes || {}) ? stored.palette : "auto",
    // colours picked for rules, by rule name (or field, for a group-by rule); before, a preference of the tabs' views
    ruleColors: stored?.ruleColors || loadOption("ruleColors", {}),
  };
}
function savePicks(info, picks) {
  try {
    localStorage.setItem(PICKS_KEY, JSON.stringify({ method: info.methods[picks.method]?.name,
      chartMethods: picks.chartMethods.map((k) => info.methods[k]?.name).filter(Boolean), sets: picks.sets, set: picks.set,
      attribution: picks.attribution, palette: picks.palette, palettes: picks.palettes, ruleColors: picks.ruleColors }));
  } catch { /* storage unavailable */ }
}

// A method as the Brightway name (family, category, indicator…) shown in parts: the category as the main text, the indicator
// and what follows in grey, as the products of the processes
const methodParts = (m) => { const p = methodPath(m); return { family: familyKey(m), main: p.rest[1] ?? p.family, qual: p.indicator }; };
// ``Methods`` summary: the main model, and how many more are shown together
const methodSummary = (info, method, chartMethods) => {
  const m = info.methods[method];
  const more = chartMethods.filter((k) => k !== method).length;
  const p = methodPath(m);
  return `${p.family} · ${p.rest.slice(1).join(" | ") || p.family}${more ? ` (+${more})` : ""}`;
};

// The cycle mark of the impact models of the Methods panel (docs/glossary.md, *Mark*): not shown → ✓ shown together →
// ★ the main model → not shown. The main model is always ticked; unticking it makes the first other ticked model the main
// one, so it needs another ticked. The tick of an impact method's header ticks or unticks its models but the main one,
// which stays ticked. ``makeMain(i)``: a double-click (Enter) on a model.
function modelCycle({ main, setMain, selected, setSelected }) {
  const ticked = new Set(selected);
  const others = selected.filter((i) => i !== main);
  const stateOf = (i) => (i === main ? "main" : ticked.has(i) ? "ticked" : "off");
  const makeMain = (i) => { if (i === main) return; setMain(i); setSelected([...new Set([...selected, main, i])]); };
  const step = (i) => {
    const state = stateOf(i);
    if (state === "off") setSelected([...selected, i]);
    else if (state === "ticked") makeMain(i);
    else if (others.length) {
      setMain([...others].sort((a, b) => a - b)[0]);
      setSelected(others);
    }
  };
  const setAll = (indices, on) => setSelected(on ? [...new Set([...selected, ...indices])] : selected.filter((i) => i === main || !indices.includes(i)));
  const TITLES = {
    off: "Not shown: click to show it together with the others",
    ticked: "Shown together with the others: click to make it the main model",
    main: others.length ? "The main model (single indicator, tree, charts, comparison): click to untick it"
      : "The main model (single indicator, tree, charts, comparison): tick another model to untick this one",
  };
  const mark = { kind: "cycle", state: (r) => stateOf(r.key), step: (r) => step(r.key), setAll: (rows, on) => setAll(rows.map((r) => r.key), on),
    title: (r) => TITLES[stateOf(r.key)], label: (r) => `${methodLabel(r.model)}: ${{ off: "not shown", ticked: "shown together", main: "the main model" }[stateOf(r.key)]}` };
  return { mark, makeMain };
}

// The Methods panel of the left sidebar: a search of the impact models (words and filters, as the other panels'), then
// their list (the cycle: ✓ shown together, ★ the main model). A click selects a model; a right-click (Space) opens its
// floating window, ``onModel(i, x, y)``; a double-click (Enter) opens it in a new tab, ``onModelTab(i)``. *Names*: their
// name display; *Add impact methods…*: their dialog (``onAdd``). ``note``: what a change here applies to.
function MethodMenu({ info, method, setMethod, chartMethods, setChartMethods, note, onAdd, onModel, onModelTab }) {
  const [text, setText] = useState("");
  const [filters, setFilters] = useState(modelQuery);
  const [filterOn, toggleFilter] = useFilterShown("methods");
  const predicate = useMemo(() => (filterOn ? toPredicate(filters) : null), [filters, filterOn]);
  const source = useMemo(() => modelSource(info.methods), [info]);
  const searching = Boolean(text.trim() || predicate);
  const rows = useMemo(() => findModels(info.methods, text, predicate).map((i) => ({ key: i, model: info.methods[i] })), [info, text, predicate]);
  const { mark } = modelCycle({ main: method, setMain: setMethod, selected: chartMethods, setSelected: setChartMethods });
  const open = onModel && ((r, e) => { const [x, y] = pointOf(e); onModel(r.key, x, y); });
  const names = html`<${NameDisplay} kind="model" info=${info} />`;
  return html`
    <div class="sidebar-menu">
      ${note && html`<p class="note">${note}</p>`}
      <${PanelSearch} text=${text} setText=${setText} label="Search impact models" placeholder="Search impact models: name, unit…"
        title="Words of an impact model's name or unit. Enter opens the first one in a new tab"
        onKeyDown=${(e) => { if (e.key === "Enter" && searching && rows[0]) onModelTab?.(rows[0].key); else if (e.key === "Escape") setText(""); }}
        query=${filters} setQuery=${setFilters} empty=${modelQuery} fields=${MODEL_SEARCH.fields} schema=${MODEL_SEARCH.schema} source=${source}
        heading="Impact models" names=${names} filterOn=${filterOn} toggleFilter=${toggleFilter}
        extra=${html`<${Popover} text="Click a model's box in turn (or x): ✓ shown together, in the multi indicator charts and the matrix; ★ the main model, for the single indicator, the tree and the charts (the one before stays ticked); again to untick it (the first other ticked model becomes the main one). A double-click (or Enter) opens a model in a new tab; a right-click (or Space) opens its floating window. The box of an impact method ticks or unticks all its models." label="Legend of the impact models" />`} />
      <${ImpactModelList} rows=${rows} mark=${mark} rowClass=${(r) => (r.key === method ? "current" : "")} filter=${false} unfolded=${searching}
        columnsKey="modelPanelColumns" empty=${searching ? "No impact model matches." : "No impact model."}
        foldedAtFirst=${(family) => family !== familyKey(info.methods[method])} onUse=${onModelTab && ((r) => onModelTab(r.key))} onOpen=${open}
        hint="Right-click or Space: its floating window · Double-click or Enter: open it in a new tab · Its box: shown together ✓, the main model ★" />
      ${onAdd && html`<p class="panel-action"><button onClick=${onAdd} aria-haspopup="dialog"
        title="Methods of the project and of the methods library that this project was not built with">Add impact methods…</button></p>`}
    </div>`;
}

// ---------------------------------------------------------------- the name display
// A flow of the example line under the recipe of the flows (its name shown by the recipe)
const SAMPLE_FLOW = { name: "Carbon dioxide, fossil", compartment: "air", subcompartment: "urban air close to ground", unit: "kilogram" };
// A process of the example of the header line
const SAMPLE_PROCESS = { name: "market for electricity, high voltage", reference_product: "electricity, high voltage", location: "CH",
  unit: "kilowatt hour", activity_type: "market activity" };
// The **name display** of one kind, ``kind``: "process", "flow" or "model" (docs/glossary.md): how it is named
// everywhere. An app setting, the same for every database (kept in the browser: ``defaultNaming``, ``defaultNameFormat``),
// which the project open follows at once. In the panel of the left sidebar that lists the kind (*Names* by its search):
// the recipe of the processes (Processes) or of the flows (Biosphere), the name format of the models (Methods)
function NameDisplay({ kind, info }) {
  const picks = useContext(PicksContext);
  // Every field the database open records (those of its flows read from its project too, if it has one): the tokens of
  // the header lines
  const origin = useContext(EditorContext)?.origin;
  const from = origin ? `?folder=${encodeURIComponent(origin.folder)}&project=${encodeURIComponent(origin.project)}` : "";
  const recorded = useGet(`/api/header-fields${from}`, kind !== "model" && !!info).data;
  if (kind === "model") {
    const format = { ...DEFAULT_NAME_FORMAT, ...picks.nameFormat };
    const change = (next) => { saveSetting("modelNames", sameJson(next, DEFAULT_NAME_FORMAT) ? null : next); picks.setNameFormat(next); };
    return html`
      <${ModelNameFormat} format=${format} setFormat=${change} />
      <button disabled=${sameJson(format, DEFAULT_NAME_FORMAT)} onClick=${() => change({ ...DEFAULT_NAME_FORMAT })}
        title="The names of the impact models as at a first start">Default names</button>`;
  }
  // the parts of the recipe of this kind: those of the flows start with "flow"
  const parts = Object.keys(DEFAULT_RECIPE).filter((k) => k.startsWith("flow") === (kind === "flow"));
  const recipe = { ...DEFAULT_RECIPE, ...(picks.naming?.recipe || {}) };
  const change = (next) => {
    const merged = { ...recipe, ...next };
    saveSetting("naming", Object.keys(DEFAULT_RECIPE).every((k) => merged[k] === DEFAULT_RECIPE[k]) ? null : merged);
    picks.setNaming({ recipe: merged });
  };
  const sample = kind === "flow" && flowTitleNames(SAMPLE_FLOW, { recipe });
  const header = kind === "flow" ? flowHeaderLine({ ...SAMPLE_FLOW, resource: false }, { recipe }) : processHeaderLine(SAMPLE_PROCESS, null, { recipe });
  return html`
    <${RecipeEditor} recipe=${recipe} setRecipe=${change} fields=${info?.query_fields} recorded=${recorded} kinds=${[kind]} />
    <p class="note">Header line: the line under the name in a window. Separate its parts with ·; an empty one is not shown.</p>
    ${sample && html`<p class="note">e.g. <span class="example-main">${sample.main}</span>${sample.qual && html` <span class="muted">${sample.qual}</span>`}</p>`}
    <p class="note">e.g. header line <span class="example-main">${header || "(none)"}</span></p>
    <button disabled=${parts.every((k) => recipe[k] === DEFAULT_RECIPE[k])} onClick=${() => change(Object.fromEntries(parts.map((k) => [k, DEFAULT_RECIPE[k]])))}
      title="These names as at a first start">Default names</button>`;
}

// The name format of the impact models (their name display): parts to show, or a
// format of tokens. ``sources``: the *Source* part is offered (a method of an ecoinvent release, or of the library)
function ModelNameFormat({ format, setFormat, sources = true }) {
  return html`
    <div class="view-group" role="group" aria-label="Name format">
      <span class="segmented">
        ${[["parts", "Parts", "Pick the parts"], ["custom", "Custom", "Your format"]].map(([k, label, hint]) => html`
          <button class=${format.mode === k ? "primary" : ""} title=${hint} onClick=${() => setFormat({ ...format, mode: k })}>${label}</button>`)}
      </span>
    </div>
    ${format.mode === "parts" ? html`
      <div class="row">
        ${[...(sources ? [["source", "Source", "ecoinvent-3.10.1: the release the method came with"]] : []),
          ["family", "Family", "EF v3.1"], ["category", "Category", "Climate change"], ["indicator", "Indicator", "GWP100"], ["unit", "Unit", "kg CO₂ eq"]].map(([k, label, hint]) => html`
          <label title=${hint}><input type="checkbox" checked=${format[k]} onChange=${(e) => setFormat({ ...format, [k]: e.target.checked })} /> ${label}</label>`)}
      </div>` : html`
      <div class="row">
        <input class="recipe-input" value=${format.recipe} onInput=${(e) => setFormat({ ...format, recipe: e.target.value })} aria-label="Format of the method names" />
      </div>
      <div class="row tokens">
        ${METHOD_TOKENS.map((t) => html`<button class="token" onClick=${() => setFormat({ ...format, recipe: `${format.recipe} {${t}}`.trim() })}>{${t}}</button>`)}
        <button onClick=${() => setFormat({ ...format, recipe: DEFAULT_NAME_FORMAT.recipe })} title="The default format">Default</button>
      </div>`}`;
}

// The *Add impact methods* dialog (*Methods* panel): more impact methods for the open database, from its Brightway
// project: their factors are read and only their impacts computed (the model is not built again). It stays mounted
// while closed, so that an addition running is followed. ``onAdded``: the server's model has them, the page reads its
// info again.
function AddMethodsDialog({ info, origin, onAdded, open, onClose }) {
  const [listing, setListing] = useState(null);
  const [error, setError] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  const [job, setJob] = useState(null);
  const [biosphere, setBiosphere] = useState(null);
  const [mapping, setMapping] = useState({ files: [], chosen: null });  // the mapping files; chosen null: the project's
  const [stamp, setStamp] = useState(0);  // Settings closed: the library and the mapping files may have changed
  useEffect(() => {
    const again = () => setStamp((n) => n + 1);
    window.addEventListener("library-changed", again);
    return () => window.removeEventListener("library-changed", again);
  }, []);
  useEffect(() => {
    if (!open) return;
    const q = new URLSearchParams({ folder: origin.folder, project: origin.project, ...(mapping.chosen ? { mappings: mapping.chosen.join(",") } : {}) });
    serverRequest(`/api/brightway/methods?${q}`).then((r) => {
      setBiosphere(r.biosphere);
      setMapping((m) => ({ files: r.mapping_files, chosen: m.chosen, used: r.mappings }));
      setListing([...r.methods, ...(r.library || [])].filter((m) => methodNamed(info, m.name) < 0));
    }).catch((e) => setError(e.message));
  }, [open, info, mapping.chosen?.join(","), stamp]);
  const used = mapping.chosen ?? mapping.used ?? [];
  useEffect(() => {
    if (job?.status !== "running" || !job.id) return;
    const timer = setTimeout(() => serverRequest(`/api/jobs/${job.id}`).then((j) => {
      setJob(j);
      if (j.status === "done") { setChosen(new Set()); onAdded(); }
    }).catch((e) => setJob({ status: "failed", error: e.message })), 700);
    return () => clearTimeout(timer);
  }, [job]);
  const names = (listing || []).filter((m) => chosen.has(methodKey(m.name))).map((m) => m.name);
  const running = job?.status === "running";
  const add = () => {
    setJob({ status: "running", message: "Starting…" });
    serverRequest("/api/methods/add", { key: PROJECT, methods: names, mappings: used }).then(setJob).catch((e) => setJob({ status: "failed", error: e.message }));
  };
  if (!open) return null;
  const footer = listing?.length ? html`
    <${LibraryCoverage} methods=${listing} chosen=${chosen} biosphere=${biosphere} />
    <div class="row">
      <button class="primary" disabled=${!names.length || running} onClick=${add}>
        ${running ? "Adding…" : `Add ${names.length || ""} ${names.length === 1 ? "method" : "methods"}`}</button>
      ${running && html`<span class="spinner" aria-hidden="true"></span><span class="muted small">${job.message}</span>`}
      ${job?.status === "done" && html`<span class="muted small">${job.message}</span>`}
    </div>` : null;
  return html`
    <${Modal} title="Add impact methods" className="add-methods-dialog" onClose=${onClose} footer=${footer}>
    <p class="muted small">The methods of the project ${origin.project} and of the methods library (Settings › Methods library) that this project was not built with. Only their impacts are computed (the model is not built again): seconds, plus a few for each method on a large database. They are added for all the databases of the project.</p>
    ${error && html`<div class="error">${error}</div>`}
    ${!listing ? !error && html`<${EmptyState} busy>Reading the impact methods of the project…<//>`
      : !listing.length ? html`<p class="muted small">The project has all the impact methods of ${origin.project} and of the methods library.</p>` : html`
        <${ImpactModelList} methods=${listing} chosen=${chosen} setChosen=${setChosen} />
        ${listing.some((m) => m.library) && html`<div class="row"><${MappingMenu} files=${mapping.files} chosen=${used}
          setChosen=${(ids) => setMapping((m) => ({ ...m, chosen: ids }))}
          onManage=${() => { savePreference("libraryPanel", "mappings"); SETTINGS.open?.("library"); }} /></div>`}`}
    ${job?.status === "failed" && html`<div class="error">${job.error}</div>`}
    <//>`;
}
