// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The *Settings* dialog: the app's settings by section (view options, methods, methods library, rules, colours,
// shortcuts, about), `SHORTCUTS`.
import { useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { SOURCE_URL } from "./api.js";
import { clearDefaults, hasDefaults, loadSetting, saveSetting } from "./prefs.js";
import { DEFAULT_NAME_FORMAT, DEFAULT_RECIPE, familyKey } from "./names.js";
import { COLOR_MODES, colorFor, colorHex, colorModeLabel } from "./colors.js";
import {
  COLUMNS, CUTOFF_MODES, DEFAULT_RULE_LABELS, defaultStart, defaultView, DISPLAYS, FLOW_TYPES, flowGrouping, groupingOf, ORGANIZE,
  ORGANIZE_FLOWS, ORGANIZE_FLOWS_HINTS, ORGANIZE_HINTS, organizeLabel, processGrouping, recordedFields
} from "./rows.js";
import { fieldLabel, FLOW_FIELD_LABELS } from "./query.js";
import { SourceIcon } from "./icons.js";
import { Modal } from "./overlays.js";
import { MenuSelect } from "./menus.js";
import { Fold, NumberInput } from "./controls.js";
import { ImpactModelList, methodNamed, modelCycle, NameDisplay } from "./picks.js";
import { chooseColumns, columnShown, NO_CHOICE, readColumnChoice, saveColumnChoice } from "./list.js";
import { defaultRuleSet, PaletteSwitch, PRESETS, ruleKey } from "./rules.js";
import { MethodsLibrary } from "./methods-library.js";
import { setStepsPlace, useStepsPlace } from "./steps-panel.js";

export {
  SettingsDialog, SHORTCUTS
};

// Keys of the lists and windows, for Settings › Shortcuts: [keys, what they do]
const SHORTCUTS = [
  ["Anywhere", [
    ["Ctrl/⌘ + K", "Search processes, elementary flows and impact models (also the search field of the title bar): Enter or a click opens the result in a new tab, a right-click in a floating window"],
    ["v", "The view options strip of the tree in focus: that of the tab, at the top of Explore"],
    ["e", "Edit mode of the window in focus, on or off (its pencil; a Brightway-built database); on a process row of a tree, as below"],
    ["c", "The compare window of the process, flow or impact model window in focus (as the compare icon of its header): opened, or shown if open"],
    ["s", "Search (as Ctrl/⌘ + K)"],
    ["Ctrl/⌘ + ←", "Hide or show the left sidebar's panel (Processes, Biosphere, methods, rules, changes)"],
  ]],
  ["Lists and trees (the one clicked last)", [
    ["↓ ↑", "Select the row below / above"],
    ["Shift + ↓ ↑", "Extend the selection over siblings (what Group and Merge act on)"],
    ["→", "Expand the row; if already expanded, go to its first child"],
    ["←", "Collapse the row; if already collapsed, go to its parent"],
    ["Tree view, root on top", "← → go across the processes (siblings), ↓ expands (then goes to the first child), ↑ collapses (then goes to the parent)"],
    ["Space", "Open (or close) the window of the process or flow (also a right-click)"],
    ["i", "Open (or close) its exchange under the row: comment and uncertainty (Esc closes it)"],
    ["Enter", "Show the process in the tab; a flow opens in a flow tab (also a double-click)"],
    ["e", "Open the window of the selected process in edit mode, on its exchanges (the tab's own process: its edit mode on or off)"],
    ["t / w", "A new tab like this one, and the search to fill it / close this tab"],
    ["Ctrl/⌘ + Enter", "Open the process in a new tab (also Ctrl/⌘ + double-click)"],
    ["r", "Rename the row in this view (the database is not changed)"],
    ["g", "Group the selected rows, or ungroup a group"],
    ["m", "Merge the selected rows, or unmerge a merged row"],
    ["o", "Move the selection to others (inside an expanded others row: pin it out); × on one of several selected rows does the same"],
    ["Ctrl/⌘ + Z", "Undo the last change to the tree"],
    ["Esc", "Clear the selection"],
  ]],
  ["Floating windows", [
    ["← →", "Switch panel"],
    ["↓", "Enter the panel; then ↓ ↑ move between its rows, ↑ on the first goes back to the panels"],
    ["→ ←", "On a row of a list: expand, collapse (or go to the first child, the parent)"],
    ["→ ←  Space", "Lists with sections (Exchanges: products, inputs, emissions…): the headers are rows too, → ← unfold and fold their section (→ on an unfolded one: its first row), Space or Enter toggles; ← on a row goes to its header"],
    ["Space  i  Enter  Ctrl/⌘ + Enter", "On a row of a list: as in the main list; Enter uses a process, flow or model in the tab where the tab can show it (a flow in a flow tab, a model in a model tab), else in a new tab"],
    ["Backspace", "Back to the previous object of the window"],
    ["Ctrl/⌘ + Enter", "A flow, impact model or compare window, no row selected: dock it into a tab (as the dock icon of its header)"],
    ["Esc", "Close the floating window in focus"],
  ]],
  ["Mouse, on a row of a process, flow or model", [
    ["Click", "Select the row"],
    ["Right-click", "Its window (as Space)"],
    ["Double-click", "Use it in the tab (as Enter)"],
    ["Ctrl/⌘ + double-click", "Open it in a new tab (as Ctrl/⌘ + Enter)"],
    ["Left sidebar", "In the lists of Processes, Biosphere and Methods: a click selects; a right-click (Space) opens the floating window; a double-click (Enter) opens it in a new tab (an empty tab shown takes it)"],
  ]],
  ["Search (Ctrl/⌘ + K)", [
    ["↓ ↑  Enter", "Move through the results, open one in a new tab"],
    ["Right-click", "Open the result in a floating window"],
    ["Esc", "Close the search"],
  ]],
  ["Search fields", [
    ["↓ ↑  Enter", "Move through the results, choose one"],
    ["Ctrl/⌘ + Enter", "Choose the result in a new tab (also Ctrl/⌘-click)"],
    ["Esc", "Close the results"],
  ]],
];

// ---------------------------------------------------------------- the dialog
// The sections of Settings: [key, label]. ``SettingsDialog`` opens at ``section`` (a key; else the first): the Colours…
// links open "colours".
const SECTIONS = [["view", "View options"], ["names", "Name display"], ["methods", "Methods"], ["library", "Methods library"],
  ["rules", "Rules"], ["colours", "Colours"], ["shortcuts", "Shortcuts"], ["about", "About"]];
// The settings each section keeps (prefs.js ``loadSetting``): its *Default settings* clears them. ``names``: the name
// display, set here and from the panels of the left sidebar
const SECTION_SETTINGS = { view: ["view", "newTab", "exchangeSections"], names: ["naming", "modelNames"], methods: ["methods"], rules: ["rules"] };
// The lists whose columns *View options* chooses: the ``columnsKey`` of each (list.js) and its columns after the name,
// as the list declares them (``hidden``: not shown at first; tests/test_view_settings_static.py keeps the two alike)
const SETTINGS_LISTS = [
  { key: "exchangeColumns", name: "Exchanges panel", hint: "The exchanges of a process, after their name.", columns: [
    { key: "place", label: "Location / compartment" }, { key: "amount", label: "Amount" }, { key: "unit", label: "Unit" },
    { key: "comment", label: "Comment" }, { key: "uncertainty", label: "Uncertainty", hidden: true },
    { key: "pedigree", label: "Pedigree", hidden: true }, { key: "formula", label: "Formula", hidden: true }] },
  { key: "usedByColumns", name: "Used by", hint: "The processes using a product (or treated by a treatment).", columns: [
    { key: "per_unit", label: "Per unit" }, { key: "unit", label: "Unit" }, { key: "flow", label: "In chain" },
    { key: "chain_unit", label: "Unit in chain" }, { key: "share", label: "Share" }] },
  { key: "alternativesColumns", name: "Alternatives", hint: "The processes making the same product.", columns: [
    { key: "per_unit", label: "Impact" }, { key: "unit", label: "Unit" }, { key: "relative", label: "vs. current" }] },
  { key: "coverageColumns", name: "Uncharacterised flows", hint: "Impacts: the flows the main model has no factor for.", columns: [
    { key: "amount", label: "Amount" }, { key: "unit", label: "Unit" }, { key: "emitters", label: "Processes" },
    { key: "methods", label: "Models" }, { key: "reference", label: "Reference" }] },
];
const listChanged = (list, choice) => list.columns.some((c) => columnShown(choice, c) !== !c.hidden);
const LICENCE_URL = "https://www.gnu.org/licenses/agpl-3.0.html";

// A setting kept in the browser: its value (null: its default) and a setter that takes a value or a function of the
// last one (several in one gesture follow each other)
function useSetting(name) {
  const value = useRef(undefined);
  if (value.current === undefined) value.current = loadSetting(name, null);
  const [, redraw] = useState(0);
  const set = (next) => {
    value.current = typeof next === "function" ? next(value.current) : next;
    saveSetting(name, value.current);
    redraw((n) => n + 1);
  };
  return [value.current, set];
}

// One setting: its name, one muted line of what it does, its control
function Setting({ name, hint, children }) {
  return html`
    <div class="setting">
      <div class="setting-text"><div class="setting-name">${name}</div>${hint && html`<p class="setting-hint">${hint}</p>`}</div>
      ${children && html`<div class="setting-control">${children}</div>`}
    </div>`;
}
// The head of a section: its title, what it applies to, and its *Default settings* (``onReset``; none: nothing to reset)
function SectionHead({ title, note, onReset, changed = true }) {
  return html`
    <div class="settings-head">
      <h3>${title}</h3>
      ${onReset && html`<button disabled=${!changed} onClick=${onReset}
        title=${changed ? "Back to the settings of a first start, for this section" : "These are the settings of a first start"}>Default settings</button>`}
    </div>
    ${note && html`<p class="setting-hint settings-note">${note}</p>`}`;
}
// Buttons of choices: [value, label, title]
function Choices({ value, options, onChange, label }) {
  return html`
    <span class="segmented" role="group" aria-label=${label}>
      ${options.map(([k, text, title]) => html`<button key=${k} class=${value === k ? "primary" : ""} aria-pressed=${value === k} title=${title}
        onClick=${() => onChange(k)}>${text}</button>`)}
    </span>`;
}
const Switch = ({ on, onChange, label, title }) => html`
  <label class="setting-switch" title=${title}><input type="checkbox" checked=${on} onChange=${(e) => onChange(e.target.checked)} /> ${label}</label>`;

// The app's settings: a list of sections at the left, the settings of the one chosen at the right. ``section``: the one
// it opens at (true or none: the first). ``info``, ``picks``: of the database open (none: the sections that need one
// say so).
function SettingsDialog({ info, picks, section, onClose }) {
  const [at, setAt] = useState(() => (SECTIONS.some(([k]) => k === section) ? section : SECTIONS[0][0]));
  const settings = {
    view: useSetting("view"), newTab: useSetting("newTab"), exchangeSections: useSetting("exchangeSections"),
    naming: useSetting("naming"), modelNames: useSetting("modelNames"),
    methods: useSetting("methods"), rules: useSetting("rules"),
  };
  // The columns of the lists are theirs (list.js keeps them, one choice per list): shown and chosen here too
  const [listColumns, setListColumns] = useState(() => Object.fromEntries(SETTINGS_LISTS.map((l) => [l.key, readColumnChoice(l.key)])));
  const chooseList = (key, choice) => { saveColumnChoice(key, choice); setListColumns((all) => ({ ...all, [key]: choice })); };
  const stepsAt = useStepsPlace();
  const listsChanged = SETTINGS_LISTS.some((l) => listChanged(l, listColumns[l.key]));
  const resetSection = (key) => {
    if (key === "view") { SETTINGS_LISTS.forEach((l) => chooseList(l.key, NO_CHOICE)); setStepsPlace("right"); }
    (SECTION_SETTINGS[key] || []).forEach((name) => settings[name][1](null));
    if (key === "colours" && picks) picks.setPalette("auto");
    if (key === "names" && picks) { picks.setNaming({ recipe: { ...DEFAULT_RECIPE } }); picks.setNameFormat({ ...DEFAULT_NAME_FORMAT }); }
  };
  // (the name display is saved by its own editors: read again)
  const changed = (key) => (SECTION_SETTINGS[key] || []).some((name) => (key === "names" ? loadSetting(name, null) : settings[name][0]) != null)
    || (key === "view" && (listsChanged || stepsAt !== "right"))
    || (key === "colours" && !!picks && (picks.palette !== "auto" || Object.keys(picks.ruleColors || {}).length > 0));
  const kept = SECTIONS.map(([key]) => key);
  const anyChanged = kept.some(changed);
  const resetAll = () => {
    if (!window.confirm("Back to the settings of a first start, in every section, and the name display? The colours of the project open go back to the automatic palette. "
      + "The defaults saved for the lists (their filters, sorts and cut-offs, Default ▾) go back to the app's own, and the columns of the lists of View options to those of a first start.")) return;
    kept.forEach(resetSection);
    clearDefaults();
  };
  const pages = { view: ViewSettings, names: NameSettings, methods: MethodSettings, library: LibrarySettings, rules: RuleSettings,
    colours: ColourSettings, shortcuts: ShortcutSettings, about: AboutSettings };
  const Page = pages[at];
  const footer = html`
    <div class="row settings-foot">
      <span class="setting-hint">${at === "library" ? "The methods library and its mapping files are kept by the app (data/methods, data/mappings)."
        : "Kept in this browser, for every database."}</span>
      <button disabled=${!anyChanged && !hasDefaults()} onClick=${resetAll} title="Every section back to the settings of a first start, and the saved defaults of the lists">Default settings (all)</button>
    </div>`;
  return html`
    <${Modal} title="Settings" className=${`settings-dialog ${at === "library" ? "wide" : ""}`} onClose=${onClose} footer=${footer}>
      <div class="settings-layout">
        <nav class="settings-nav" aria-label="Sections of the settings">
          ${SECTIONS.map(([key, label]) => html`
            <button key=${key} class=${key === at ? "current" : ""} aria-current=${key === at ? "page" : undefined}
              onClick=${() => setAt(key)}>${label}</button>`)}
        </nav>
        <div class="settings-page" key=${at}>
          <${Page} info=${info} picks=${picks} settings=${settings} listColumns=${listColumns} chooseList=${chooseList} stepsAt=${stepsAt} onReset=${() => resetSection(at)} changed=${changed(at)} />
        </div>
      </div>
    <//>`;
}

// ---------------------------------------------------------------- Name display
// A subsection per panel of the left sidebar that names what it lists, with the editor its *Name display…* opens
function NameSettings({ info, picks, onReset, changed }) {
  const head = html`<${SectionHead} title="Name display" note="How things are named everywhere, in every database. Each is also behind Name display… in its panel of the left sidebar."
    onReset=${onReset} changed=${changed} />`;
  if (!info || !picks) return html`${head}<p class="note">Open a project to set the name display.</p>`;
  return html`
    ${head}
    ${[["Processes", "process"], ["Biosphere", "flow"], ["Methods", "model"]].map(([panel, kind]) => html`
      <section key=${kind} class="settings-names">
        <h4>${panel}</h4>
        <div class="name-display"><${NameDisplay} kind=${kind} info=${info} /></div>
      </section>`)}`;
}

// ---------------------------------------------------------------- View options
// The default view of a new process tab (rows.js ``defaultView``, ``defaultStart``), and what the lists show
// (``SETTINGS_LISTS``)
function ViewSettings({ info, settings, listColumns, chooseList, stepsAt, onReset, changed }) {
  const [, setSaved] = settings.view;
  const [newTab, setNewTab] = settings.newTab;
  const [exchangeSections, setExchangeSections] = settings.exchangeSections;
  const view = { ...defaultView(), ...defaultStart() };
  const set = (patch) => setSaved((s) => ({ ...(s || {}), ...patch }));
  const grouping = groupingOf(view);
  const none = { value: "none", label: "None" };
  const colorMode = view.groupColors ? view.colorBy || "group" : "none";
  const setColumn = (id, on) => set({ columns: COLUMNS.map((c) => c.id).filter((x) => (x === id ? on : view.columns.includes(x))) });
  const columnSwitches = (columns) => columns.map((c) => html`<${Switch} key=${c.id} label=${c.label} title=${c.hint}
    on=${view.columns.includes(c.id)} onChange=${(on) => setColumn(c.id, on)} />`);
  // The switches of the columns of a list (``SETTINGS_LISTS``)
  const listSwitches = (list) => {
    const choice = listColumns[list.key];
    const shown = list.columns.filter((c) => columnShown(choice, c)).map((c) => c.key);
    const turn = (key, on) => chooseList(list.key, chooseColumns(choice, list.columns, list.columns.map((c) => c.key)
      .filter((k) => (k === key ? on : shown.includes(k)))));
    return html`<span class="setting-row">${list.columns.map((c) => html`<${Switch} key=${c.key} label=${c.label}
      on=${shown.includes(c.key)} onChange=${(on) => turn(c.key, on)} />`)}</span>`;
  };
  return html`
    <${SectionHead} title="View options" note="The view a new process tab starts with (a tab opened from another starts with that one's). Each tab changes its own in its view options."
      onReset=${onReset} changed=${changed} />
    <${Setting} name="A new tab starts with" hint="The default view below, or the display and columns of the tab changed last. It never takes another tab's steps.">
      <${Choices} label="A new tab starts with" value=${newTab === "last" ? "last" : "default"} onChange=${(k) => setNewTab(k === "last" ? "last" : null)}
        options=${[["default", "Default view", "The view options below"], ["last", "Last tab's", "The view options of the tab changed last"]]} />
    <//>
    <${Fold} id="settings.view.explore" title="Explore">
      <${Setting} name="Display" hint="How the tree shows: a list, boxes and arrows, or bands as wide as their impact.">
        <${Choices} label="Display" value=${view.display} onChange=${(display) => set({ display })} options=${DISPLAYS} />
      <//>
      <${Setting} name="Cut-off" hint="The smallest rows go to others, with those without impact; 0 shows every row.">
        <span class="setting-row">
          <${NumberInput} value=${view.cutoff} min=${0} step="any" onValue=${(cutoff) => set({ cutoff: Math.max(0, cutoff) })} aria-label="Cut-off" class="cutoff-input" />
          <${MenuSelect} label="Cut-off by" value=${view.cutoffBasis} onChange=${(cutoffBasis) => set({ cutoffBasis })}
            options=${Object.entries(CUTOFF_MODES).map(([k, m]) => ({ value: k, label: `${m.unit} ${m.label}`, title: m.hint }))} />
        </span>
      <//>
      <${Setting} name="Section by" hint="Headings in the list, nothing grouped: one choice for the rows below a process, one for the direct emissions.">
        <span class="setting-row">
          <${MenuSelect} label="Section the processes by" value=${view.organize || "none"} onChange=${(organize) => set({ organize })}
            options=${[none, ...[...new Set([...Object.keys(ORGANIZE).filter((k) => k !== "activity_type" || !info
              || info.group_by_fields.includes(k)), ...recordedFields(info?.group_by_fields)])]
              .map((k) => ({ value: k, label: organizeLabel(k), title: ORGANIZE_HINTS[k] }))]} />
          <${MenuSelect} label="Section the flows by" value=${view.organizeFlows || "none"} onChange=${(organizeFlows) => set({ organizeFlows })}
            options=${[{ ...none, label: "Flows: none" }, ...Object.entries(ORGANIZE_FLOWS).map(([k, label]) => ({ value: k, label: `Flows: ${label.toLowerCase()}`, title: ORGANIZE_FLOWS_HINTS[k] }))]} />
        </span>
      <//>
      <${Setting} name="Group by" hint="One row for the rows that share a rule, a product or a field: one grouping of the processes, one of the flows.">
        <span class="setting-row">
          <${Switch} label="Rules" on=${view.groupByRules !== false} onChange=${(groupByRules) => set({ groupByRules })} />
          <${MenuSelect} label="Group the processes by" value=${grouping.processes || "none"} onChange=${(k) => set(processGrouping(k === "none" ? null : k))}
            options=${[none, { value: "product", label: "Product", title: "Suppliers of one product" },
              ...(info?.group_by_fields || []).map((f) => ({ value: f, label: fieldLabel(f, false) }))]} />
          <${MenuSelect} label="Group the flows by" value=${grouping.flows || "none"} onChange=${(k) => set(flowGrouping(k === "none" ? null : k))}
            options=${[{ ...none, label: "Flows: none" }, ...["name", "compartment", "subcompartment"].map((f) => ({ value: f, label: `Flows: ${FLOW_FIELD_LABELS[f]}` }))]} />
        </span>
      <//>
      <${Setting} name="Steps panel" hint="Where the steps of a tree stand, in every tab (also: the arrow at the head of the panel).">
        <${Choices} label="Steps panel" value=${stepsAt} onChange=${setStepsPlace} options=${[["right", "Right", "Beside the tree"], ["bottom", "Bottom", "Below the tree"]]} />
      <//>
      <${Setting} name="Color by" hint="Rows, bars and groups coloured by their rule, their exchange type or a field (their colours: Colours).">
        <${MenuSelect} label="Color by" value=${colorMode} onChange=${(k) => set(k === "none" ? { groupColors: false } : { groupColors: true, colorBy: k })}
          options=${[none, ...[...new Set([...Object.keys(COLOR_MODES).filter((k) => k !== "activity_type" || !info
            || info.group_by_fields.includes(k)), ...recordedFields(info?.group_by_fields)])]
            .map((k) => ({ value: k, label: colorModeLabel(k) }))]} />
      <//>
      <${Setting} name="Rows" hint="The flows of a process below one direct emissions row; hide the others rows; show a process made of only one process as that process.">
        <span class="setting-row">
          <${Switch} label="Group flows" on=${view.groupFlows !== false} onChange=${(groupFlows) => set({ groupFlows })} />
          <${Switch} label="Hide others" on=${!!view.hideOthers} onChange=${(hideOthers) => set({ hideOthers })} />
          <${Switch} label="Collapse singletons" on=${!!view.collapseSingletons} onChange=${(collapseSingletons) => set({ collapseSingletons })} />
        </span>
      <//>
    <//>
    <${Fold} id="settings.view.columns" title="Columns">
      <p class="setting-hint settings-note">What each shows after its first column. A tab's tree takes these when it is new; a list's are the same choice as its own columns menu (a right-click on its headers).</p>
      <${Setting} name="Tree" hint="The List display of Explore. A tab changes its own: Columns ▾ under Display, or a right-click on the headers.">
        <span class="setting-columns">
          <span class="setting-row">${columnSwitches(COLUMNS.filter((c) => !c.exchange))}</span>
          <span class="setting-row"><span class="muted">Exchange data</span> ${columnSwitches(COLUMNS.filter((c) => c.exchange))}</span>
        </span>
      <//>
      ${SETTINGS_LISTS.map((list) => html`<${Setting} key=${list.key} name=${list.name} hint=${list.hint}>${listSwitches(list)}<//>`)}
    <//>
    <${Fold} id="settings.view.exchanges" title="Exchanges panel">
      <${Setting} name="Sections" hint="The sections of a process's Exchanges: the technosphere and the elementary flows, nested, or the sections of the process form.">
        <${Choices} label="Sections" value=${exchangeSections === "form" ? "form" : "nested"} onChange=${(k) => setExchangeSections(k === "form" ? "form" : null)}
          options=${[["nested", "Technosphere and elementary", "Products, inputs, waste and avoided products; resources and emissions by compartment"],
            ["form", "As the process form", "The sections of the process form: products, inputs, emissions, waste, avoided products"]]} />
      <//>
    <//>`;
}

// Between the defaults and the database open: take its picks as the defaults, or give it the defaults now
function PicksButtons({ take, apply, what }) {
  return html`
    <div class="row settings-actions">
      <button onClick=${take} title=${`The ${what} of the project open become the defaults`}>Take from this project</button>
      <button onClick=${apply} title=${`The project open takes these ${what} now`}>Apply to this project</button>
    </div>`;
}

// ---------------------------------------------------------------- Methods
// The impact models a project opened with no picks yet starts with, by name ({ main, shown }): the cycle of the Methods
// panel (✓ shown together, ★ the main model) on the models of the database open; those of other databases are kept
function MethodSettings({ info, picks, settings, onReset, changed }) {
  const [saved, setSaved] = settings.methods;
  const rows = useMemo(() => (info ? info.methods.map((model, i) => ({ key: i, model })) : []), [info]);
  // The impact methods unfolded at first: those of the models chosen when the section opens
  const [unfolded] = useState(() => new Set((saved?.shown || []).map((n) => (info ? methodNamed(info, n) : -1)).filter((i) => i >= 0)
    .map((i) => familyKey(info.methods[i]))));
  if (!info) return html`<${SectionHead} title="Methods" note="Open a project to choose among its impact models." />`;
  const elsewhere = (s) => (s?.shown || []).filter((n) => methodNamed(info, n) < 0);
  const shown = [...new Set((saved?.shown || []).map((n) => methodNamed(info, n)).filter((i) => i >= 0))];
  const named = saved?.main ? methodNamed(info, saved.main) : -1;
  const main = named >= 0 ? named : shown.length ? shown[0] : -1;
  const chosen = main >= 0 ? [...new Set([main, ...shown])] : shown;
  const { mark, makeMain } = modelCycle({
    main, selected: chosen,
    setMain: (i) => setSaved((s) => ({ ...(s || {}), main: info.methods[i].name })),
    setSelected: (list) => setSaved((s) => ({ ...(s || {}), shown: [...elsewhere(s), ...[...list].sort((a, b) => a - b).map((i) => info.methods[i].name)] })),
  });
  const kept = elsewhere(saved).length;
  return html`
    <${SectionHead} title="Methods" note="The impact models a project opened with no picks yet starts with, found by name. None chosen: its default model and the models of its impact method."
      onReset=${onReset} changed=${changed} />
    <${Setting} name="Impact models" hint=${`Click a model's box in turn: ✓ shown together, ★ the main model. ${chosen.length ? `${chosen.length} chosen in this project` : "None chosen"}${kept ? `, ${kept} of other projects kept` : ""}.`} />
    <${ImpactModelList} rows=${rows} mark=${mark} className="settings-models" onUse=${(r) => makeMain(r.key)}
      foldedAtFirst=${(family) => !unfolded.has(family)} hint="Double-click or Enter: make it the main model" />
    ${picks && html`<${PicksButtons} what="impact models"
      take=${() => setSaved({ main: info.methods[picks.method].name, shown: [...elsewhere(saved), ...picks.chartMethods.map((k) => info.methods[k].name)] })}
      apply=${() => { if (main >= 0) { picks.setMethod(main); picks.setChartMethods(chosen); } }} />`}`;
}

// ---------------------------------------------------------------- Methods library
// The app's own impact models and mapping files, and those of the projects (methods-library.js): kept by the server, so
// no *Default settings* here
function LibrarySettings() {
  return html`
    <${SectionHead} title="Methods library" note="Impact models kept by the app with curated names, those of the Brightway projects, how much each maps to a database, and the mapping files that help." />
    <${MethodsLibrary} />`;
}

// ---------------------------------------------------------------- Rules
// The rule set a database opened with no picks yet starts with (rules.js ``defaultRuleSet``): its name, and presets or
// the rules of a set copied here
function RuleSettings({ picks, settings, onReset, changed }) {
  const [saved, setSaved] = settings.rules;
  const current = defaultRuleSet();
  const copied = Array.isArray(saved?.rules);
  const presets = copied ? null : saved?.presets || DEFAULT_RULE_LABELS;
  const set = (patch) => setSaved({ name: current.name, ...(copied ? { rules: saved.rules, from: saved.from } : { presets }), ...patch });
  const togglePreset = (label, on) => set({ presets: PRESETS.map((q) => q.label).filter((l) => (l === label ? on : presets.includes(l))) });
  return html`
    <${SectionHead} title="Rules" note="The rule set a project opened with no picks yet starts with. The Rules panel changes the rule sets of the project open."
      onReset=${onReset} changed=${changed} />
    <${Setting} name="Name" hint="The name of this rule set.">
      <input class="setting-input" value=${current.name} onChange=${(e) => set({ name: e.target.value.trim() || "Default" })} aria-label="Name of the default rule set" />
    <//>
    ${copied ? html`
      <${Setting} name="Rules" hint=${`The ${current.rules.length} rules of the rule set ${saved.from || current.name}, copied here.`}>
        <button onClick=${() => setSaved({ name: current.name, presets: DEFAULT_RULE_LABELS })} title="Presets in place of these rules">Presets instead</button>
      <//>
      <ul class="settings-presets">${current.rules.map((r, i) => html`<li key=${i}>${r.name || ruleKey(r)}</li>`)}</ul>` : html`
      <${Setting} name="Presets" hint="The rules it starts with: each puts the processes it matches in a group." />
      <ul class="settings-presets">
        ${PRESETS.map((q) => html`<li key=${q.label}><${Switch} label=${q.label} on=${presets.includes(q.label)} onChange=${(on) => togglePreset(q.label, on)} /></li>`)}
      </ul>`}
    ${picks && html`<${PicksButtons} what="rules"
      take=${() => setSaved({ name: picks.defaultSet, rules: picks.rules.filter((r) => r.scope === "*"), from: picks.defaultSet })}
      apply=${() => { picks.loadSet(current.name, current.rules); picks.useByDefault(); }} />`}`;
}

// ---------------------------------------------------------------- Colours
// The colours of every Color by mode, the same in every tab, chart and comparison, kept with the picks of the database
// open. One palette for all (Automatic: a hue from each rule's or value's name, and the exchange types' own colours); a
// colour picked wins over it.
const VALUE_PREFIXES = ["location:", "activity_type:", "compartment:", "isic_division:", "cpc_section:", "classification."];
function ColourSettings({ picks, onReset, changed }) {
  if (!picks) return html`<${SectionHead} title="Colours" note="Open a project to choose its colours." />`;
  const picked = picks.ruleColors || {};
  const keys = [...new Set(picks.rules.filter((r) => !(r.target === "flows" && r.by)).map(ruleKey))];
  const values = Object.keys(picked).filter((k) => VALUE_PREFIXES.some((p) => k.startsWith(p))).sort();
  const swatch = (key, name, title) => html`
    <li key=${key} title=${title}>
      <input type="color" class="swatch" value=${colorHex(colorFor(key))} onInput=${(e) => picks.pickColor(key, e.target.value)}
        aria-label=${`Colour of ${name}`} />
      <span>${name}</span>
      ${picked[key] && html`<button class="link" onClick=${() => picks.pickColor(key, null)} title="Back to the palette's colour">reset</button>`}
    </li>`;
  return html`
    <${SectionHead} title="Colours" note="The colours of Color by, in every tab, chart and comparison of the project open. A colour picked (here, or on the swatches under Color by) wins over the palette; choosing a palette clears them."
      onReset=${onReset} changed=${changed} />
    <${Setting} name="Palette" hint="The colours of the rules and of the values; Automatic: a hue from each name.">
      <${PaletteSwitch} palette=${picks.palette} setPalette=${picks.setPalette} palettes=${picks.palettes} addPalette=${picks.addPalette}
        customized=${Object.keys(picked).length > 0} />
    <//>
    <h4>Rules</h4>
    <ul class="rule-colours">${keys.map((key) => swatch(key, key))}</ul>
    ${keys.length === 0 && html`<p class="setting-hint">The rule set in use has no rules yet.</p>`}
    <h4>Types</h4>
    <ul class="rule-colours">${Object.entries(FLOW_TYPES).map(([type, t]) => swatch(`type:${type}`, t.label, t.hint))}</ul>
    <h4>Locations, compartments and other fields</h4>
    <ul class="rule-colours">${values.map((key) => {
      const [mode, ...rest] = key.split(":");
      return swatch(key, `${rest.join(":")} (${colorModeLabel(mode).toLowerCase()})`);
    })}</ul>
    <p class="setting-hint">${values.length ? "Others follow the palette." : "From the palette; click a swatch under Color by to pick one."}</p>`;
}

// ---------------------------------------------------------------- Shortcuts, About
// The keys, read only (they cannot be changed yet)
function ShortcutSettings() {
  return html`
    <${SectionHead} title="Shortcuts" note="Keys do nothing while you type in a field." />
    ${SHORTCUTS.map(([title, keys]) => html`
      <section key=${title}>
        <h4>${title}</h4>
        <table class="shortcuts">
          ${keys.map(([k, what]) => html`<tr key=${k + what}><td class="keys">${k}</td><td>${what}</td></tr>`)}
        </table>
      </section>`)}`;
}
// The app: its name, version (``info.version``, from the server), licence and source code
function AboutSettings({ info }) {
  return html`
    <${SectionHead} title="About" />
    <p class="settings-app">LCA Explorer${info?.version && html` <span class="muted">version ${info.version}</span>`}</p>
    <p class="setting-hint">Process exploration and contribution analysis for life cycle assessment results.</p>
    <${Setting} name="Licence" hint="Free software: you may use, study, share and change it.">
      <a href=${LICENCE_URL} target="_blank" rel="noopener noreferrer">GNU AGPL 3.0 or later</a>
    <//>
    <${Setting} name="Source code" hint="The code, the documentation, the changes of each version, and where to report a problem.">
      <a class="settings-source" href=${SOURCE_URL} target="_blank" rel="noopener noreferrer"><${SourceIcon} /> ${SOURCE_URL.replace("https://", "")}</a>
    <//>`;
}
