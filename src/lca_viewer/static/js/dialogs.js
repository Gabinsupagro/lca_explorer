// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The *Shortcuts* and *Settings* dialogs (`SHORTCUTS`).
import { html } from "./html.js";
import { COLOR_MODES, colorFor, colorHex } from "./colors.js";
import { FLOW_TYPES } from "./rows.js";
import { Modal, Popover } from "./overlays.js";
import { PaletteSwitch, ruleKey } from "./rules.js";

export {
  SettingsDialog, ShortcutsDialog
};

// Keys of the lists and windows, for the Shortcuts dialog of the top bar: [keys, what they do]
const SHORTCUTS = [
  ["Anywhere", [
    ["Ctrl/⌘ + K", "Search a process in the top bar: Enter shows it in the tab, Ctrl/⌘ + Enter opens it in a new tab"],
    ["v", "View mode; when already in View mode, the view options strip of the tab in focus, at the top of Explore (as its sliders icon in the Tabs panel)"],
    ["e", "Edit mode (a Brightway-built database); when already in Edit mode, open the form of the selected process, as below"],
    ["c", "Compare mode"],
    ["s", "Search a process in the top bar (as Ctrl/⌘ + K)"],
    ["Ctrl/⌘ + ←  →", "Hide or show the left sidebar (tabs, methods, rules) / in Edit mode, the right sidebar"],
  ]],
  ["Lists and trees (the one clicked last)", [
    ["↓ ↑", "Select the row below / above"],
    ["Shift + ↓ ↑", "Extend the selection over siblings (what Group and Merge act on)"],
    ["→", "Expand the row; if already expanded, go to its first child"],
    ["←", "Collapse the row; if already collapsed, go to its parent"],
    ["Tree view, root on top", "← → go across the processes (siblings), ↓ expands (then goes to the first child), ↑ collapses (then goes to the parent)"],
    ["Space", "Open (or close) the window of the process or flow (also a right-click)"],
    ["i", "Open (or close) the window of its exchange (info): comment and uncertainty"],
    ["Enter", "Show the process in the tab; a flow opens in a flow tab (also a double-click)"],
    ["e", "In Edit mode: open the form of the process, to change it"],
    ["t / w", "A new tab like this one / close this tab"],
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
    ["Esc", "Close the floating window (a pinned one only while the pointer is on it)"],
  ]],
  ["Mouse, on a row of a process, flow or model", [
    ["Click", "Select the row"],
    ["Right-click", "Its window (as Space)"],
    ["Double-click", "Use it in the tab (as Enter)"],
    ["Ctrl/⌘ + double-click", "Open it in a new tab (as Ctrl/⌘ + Enter)"],
    ["Right-click a method", "In the Methods panel: its window (as the list icon at its right)"],
  ]],
  ["Search fields", [
    ["↓ ↑  Enter", "Move through the results, choose one"],
    ["Ctrl/⌘ + Enter", "Choose the result in a new tab (also Ctrl/⌘-click)"],
    ["Esc", "Close the results"],
  ]],
];

function ShortcutsDialog({ onClose }) {
  return html`
    <${Modal} title="Keyboard shortcuts" className="shortcuts-dialog" onClose=${onClose}>
      ${SHORTCUTS.map(([title, keys]) => html`
        <section key=${title}>
          <h3>${title}</h3>
          <table class="shortcuts">
            ${keys.map(([k, what]) => html`<tr key=${k + what}><td class="keys">${k}</td><td>${what}</td></tr>`)}
          </table>
        </section>`)}
      <p class="muted small">Keys do nothing while you type in a field.</p>
    <//>`;
}

// The settings of the workspace, from the status bar (and Colours… under Color by): the colours of every Color by mode, the
// same in every tab, chart and comparison. One palette for all (Automatic: a hue from each rule's or value's name, and the
// exchange types' own colours); a colour picked wins over it.
const VALUE_PREFIXES = ["location", "activity_type", "compartment"];
function SettingsDialog({ picks, onClose }) {
  const picked = picks.ruleColors || {};
  const keys = [...new Set(picks.rules.filter((r) => !(r.target === "flows" && r.by)).map(ruleKey))];
  const values = Object.keys(picked).filter((k) => VALUE_PREFIXES.some((p) => k.startsWith(`${p}:`))).sort();
  const swatch = (key, name, title) => html`
    <li key=${key} title=${title}>
      <input type="color" class="swatch" value=${colorHex(colorFor(key))} onInput=${(e) => picks.pickColor(key, e.target.value)}
        aria-label=${`Colour of ${name}`} />
      <span>${name}</span>
      ${picked[key] && html`<button class="link" onClick=${() => picks.pickColor(key, null)} title="Back to the palette's colour">reset</button>`}
    </li>`;
  return html`
    <${Modal} title="Settings" className="settings-dialog" onClose=${onClose}>
      <section>
        <h3>Colours <${Popover} text="Rows, bars and groups take these colours with Color by in the view options: by rules, by type, or by location, activity type or compartment. The palette serves every mode; a colour picked (here, or on the swatches under Color by) wins over it; choosing a palette clears them." label="About the colours" /></h3>
        <${PaletteSwitch} palette=${picks.palette} setPalette=${picks.setPalette} palettes=${picks.palettes} addPalette=${picks.addPalette}
          customized=${Object.keys(picked).length > 0} />
        <h4>Rules</h4>
        <ul class="rule-colours">${keys.map((key) => swatch(key, key))}</ul>
        ${keys.length === 0 && html`<p class="muted small">The rule set in use has no rules yet.</p>`}
        <h4>Types</h4>
        <ul class="rule-colours">${Object.entries(FLOW_TYPES).map(([type, t]) => swatch(`type:${type}`, t.label, t.hint))}</ul>
        <h4>Locations, activity types, compartments</h4>
        <ul class="rule-colours">${values.map((key) => {
          const [mode, ...rest] = key.split(":");
          return swatch(key, `${rest.join(":")} (${COLOR_MODES[mode].toLowerCase()})`);
        })}</ul>
        <p class="muted small">${values.length ? "Others follow the palette." : "From the palette; click a swatch under Color by to pick one."}</p>
      </section>
    <//>`;
}
