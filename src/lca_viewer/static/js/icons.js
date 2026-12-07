// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Icons (SVG components) and the panel icons.
import { html } from "./html.js";
import { FLOW_TYPES } from "./rows.js";

export {
  ArrowIcon, BiosphereIcon, Chevron, CompareIcon, DiskIcon, DockIcon, DownloadIcon, EyeIcon, FilterIcon, FlowIcon, GearIcon, HistoryIcon, KeyboardIcon,
  LockIcon, ModelIcon, PaletteIcon, ProjectIcon, PanelIcon, PencilIcon, PlusIcon, ProcessIcon, RefreshIcon, ResetIcon, SearchIcon, SettingsIcon,
  SourceIcon, StorageIcon, ViewIcon
};

// Back, or ``forward`` (the title bar)
function ArrowIcon({ forward }) {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d=${forward ? "M3 8h10M9 4l4 4-4 4" : "M13 8H3M7 4 3 8l4 4"} />
    </svg>`;
}
// The closed tabs (the title bar): a clock turning back
function HistoryIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2.5 8a5.5 5.5 0 1 0 1.8-4.1" /><path d="M2.5 2.5v3h3M8 5v3.2l2.2 1.4" />
    </svg>`;
}
// A biosphere database (*Projects*): a leaf, in the colour of flows
function BiosphereIcon() {
  return html`
    <svg class="biosphere-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M13.5 2.5C7.4 2.5 3.4 5.2 3.4 9.4c0 2.1 1.5 3.7 3.7 3.7 4.2 0 6.4-4 6.4-10.6zM2.5 14c1.6-3.6 4-5.8 6.8-7.2" />
    </svg>`;
}
// The filter box of a list, shown or hidden (*Projects*): a funnel
function FilterIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2.5 3h11l-4.3 5.2v4.6l-2.4 1.4v-6z" />
    </svg>`;
}

// The edit mode of a window (its header)
function PencilIcon() {
  return html`
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2.8 13.2l.7-3 7.4-7.4a1.6 1.6 0 0 1 2.3 2.3l-7.4 7.4zM9.8 3.9l2.3 2.3" />
    </svg>`;
}
// The compare window (the header of a process window, the left sidebar's new comparison, its tab): a pair of scales
function CompareIcon() {
  return html`
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 2.5v11M5 13.5h6M3 4.5h10M3 4.8 1.3 9.3h3.4zM13 4.8l-1.7 4.5h3.4z" />
    </svg>`;
}
// Dock a floating window into a tab: an arrow into a window with a tab
function DockIcon() {
  return html`
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2.5 13.5v-11h5v3h6v8zM8 7v4.5M6 9.7l2 2 2-2" />
    </svg>`;
}
// The icon of the keyboard shortcuts in the status bar
function PaletteIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 1.8a6.2 6.2 0 1 0 0 12.4c.9 0 1.4-.6 1.4-1.3 0-.9-.8-1.2-.8-2s.6-1.3 1.5-1.3h1.6a2.5 2.5 0 0 0 2.5-2.5C14.2 4.1 11.4 1.8 8 1.8Z" />
      <path d="M4.6 7.4h.01M6.4 4.6h.01M9.6 4.4h.01" stroke-width="2" />
    </svg>`;
}
// The Settings dialog (a cog: the foot of the left sidebar)
function SettingsIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round">
      <path d="M6.9 1.6h2.2l.4 1.9 1.2.7 1.8-.7 1.1 1.9-1.4 1.3v1.4l1.4 1.3-1.1 1.9-1.8-.7-1.2.7-.4 1.9H6.9l-.4-1.9-1.2-.7-1.8.7-1.1-1.9 1.4-1.3V6.7L2.4 5.4l1.1-1.9 1.8.7 1.2-.7z" />
      <circle cx="8" cy="8" r="2.1" />
    </svg>`;
}
// A database (a cylinder: the database selector of the left sidebar's foot, while the panel is hidden)
function ProjectIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round">
      <path d="M1.8 3.4h4.1l1.5 1.8h6.8v7.4H1.8z" />
    </svg>`;
}
function KeyboardIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
      <rect x="1.65" y="3.65" width="12.7" height="8.7" rx="1.6" /><path d="M4.5 6.5h.01M7 6.5h.01M9.5 6.5h.01M12 6.5h.01M4.5 9.5h7" />
    </svg>`;
}

// The source code of the app (status bar): a code glyph
function SourceIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5.2 4.4 1.8 8l3.4 3.6M10.8 4.4 14.2 8l-3.4 3.6M9.2 2.8 6.8 13.2" />
    </svg>`;
}
// The project caches and Brightway projects on disk (Projects dialog): a database cylinder
function StorageIcon() {
  return html`
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
      <ellipse cx="8" cy="3.6" rx="5.4" ry="1.9" /><path d="M2.6 3.6v8.8c0 1 2.4 1.9 5.4 1.9s5.4-.9 5.4-1.9V3.6M2.6 8c0 1 2.4 1.9 5.4 1.9s5.4-.9 5.4-1.9" />
    </svg>`;
}
// ---------------------------------------------------------------- save / load menu
function ResetIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2.5 8a5.5 5.5 0 1 0 1.8-4.1" /><path d="M2.5 2.5v3h3" />
    </svg>`;
}
// A padlock, closed or ``open``
function LockIcon({ open }) {
  return html`
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="7" width="10" height="7" rx="1.5" /><path d=${open ? "M5.5 7V5a2.5 2.5 0 0 1 4.9-.7" : "M5.5 7V5a2.5 2.5 0 0 1 5 0v2"} />
    </svg>`;
}
function PlusIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
      <path d="M8 3v10M3 8h10" />
    </svg>`;
}
function RefreshIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M13.5 8a5.5 5.5 0 1 1-1.8-4.1" /><path d="M13.5 2.5v3h-3" />
    </svg>`;
}
function DownloadIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 2v8M4.8 7.2 8 10.4l3.2-3.2" /><path d="M2.5 11.5v2h11v-2" />
    </svg>`;
}
function DiskIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">
      <path d="M2.5 2.5h9l2 2v9h-11z" /><path d="M5 2.5v3.5h5V2.5" /><path d="M5 13.5v-4h6v4" />
    </svg>`;
}

// The ⋯ menu at the top right of a window: ``items``: [{ label, run, title, disabled }]
// The icon of an options menu (three dots)
function GearIcon() {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <circle cx="3" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="13" cy="8" r="1.4" />
    </svg>`;
}
// ---------------------------------------------------------------- processes
// The icon of a process (a works: a unit process), in the colour of processes (--kind-process; --edit while it is
// edited): its tab and the header of its window, as the drop of flows and the mark of impact models
function ProcessIcon({ size = 12 }) {
  return html`<svg class="process-icon" width=${size} height=${size} viewBox="0 0 12 12" aria-label="Process" role="img">
    <title>Process</title>
    <path d="M1 11V4.5l3.3 2.2V4.5l3.3 2.2V1h2.8L11 11z" fill="currentColor" />
  </svg>`;
}

// ---------------------------------------------------------------- flows
// Words (see docs/ui.md): a **flow** is the elementary flow itself, a node of the biosphere (no quantity: its factors,
// who emits it); an **exchange** is a flow in one dataset (an amount per unit of the process, comment, uncertainty);
// an **inventory flow** is a flow in a product system (B·s): a flow seen with a scope, the chip of the flow's panels.
// A flow target: { flow, flows?: several flows of one substance (compartment chips), labels?, activities?: the
// processes whose exchange it is, exchange?: i (the exchange only), tab?: the panel to open on, scope?: { index, name,
// location, amount }: the process (functional unit) of the tab it was opened from }

// The icon of a flow (a drop), in the colour of flows (--kind-flow: one colour for every flow, docs/ui.md); its type,
// resource (from nature) or emission (to nature), in its tooltip
function FlowIcon({ resource, size = 12 }) {
  const t = FLOW_TYPES[resource ? "resource" : "emission"];
  return html`<svg class="flow-icon" width=${size} height=${size} viewBox="0 0 12 12" aria-label=${t.label} role="img" >
    <title>${`Flow (${t.label.toLowerCase()})`}</title>
    <path d="M6 1 C6 1 2 5.6 2 7.8 A4 4 0 0 0 10 7.8 C10 5.6 6 1 6 1 Z" fill="currentColor" />
  </svg>`;
}
// ---------------------------------------------------------------- impact model window (EF roadmap, phase 4)
// Words: an LCIA **method** (EF v3.1) groups **models**, its impact categories (climate change…); in the code a model is
// a ``method`` (an index of ``info.methods``) and its window ``ModelWindow``.
// The icon of a model seen from its flows (a ranked list): its window, and the button that opens it
function ModelIcon() {
  return html`<svg class="category-icon" width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
    <rect x="1" y="2" width="14" height="2.4" rx="1" /><rect x="1" y="6.8" width="10" height="2.4" rx="1" /><rect x="1" y="11.6" width="5.5" height="2.4" rx="1" /></svg>`;
}

// An eye, crossed out while the rule is switched off
function EyeIcon({ off }) {
  return html`
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true">
      <path d="M1.5 8s2.3-4.5 6.5-4.5S14.5 8 14.5 8 12.2 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="1.9" />
      ${off && html`<path d="M2.5 13.5l11-11" />`}
    </svg>`;
}
// The chevron after the title of a section's header: down while open, right while folded (drawn by the CSS)
function Chevron({ open }) {
  return html`<span class=${`chevron ${open ? "open" : ""}`} aria-hidden="true"></span>`;
}
// ---------------------------------------------------------------- panel bars
// The icons of the panels, which a panel bar shows in place of their names when it is too narrow for them (16 × 16
// paths, drawn with the current colour)
const CIRCLE = (x, y, r) => `M${x + r} ${y}a${r} ${r} 0 1 1 ${-2 * r} 0a${r} ${r} 0 1 1 ${2 * r} 0`;
const DROP = "M8 2.2c2.4 2.9 4 5.1 4 7.1a4 4 0 0 1-8 0c0-2 1.6-4.2 4-7.1z";
const PANEL_ICONS = {
  explore: "M2.5 2.5h4v3h-4zM9.5 7h4v3h-4zM9.5 11.5h4v2.5h-4zM4.5 5.5v7h5M4.5 8.5h5",
  exchanges: "M2.5 5h10M10 2.5 12.5 5 10 7.5M13.5 11h-10M6 8.5 3.5 11 6 13.5",
  impacts: "M2.5 13.5h11M4.5 13V8M7.5 13V3.5M10.5 13V9.5M13.5 13V6.5",
  users: "M8 13.5V5.5M5 8.5l3-3 3 3M3 2.5h10",
  alternatives: "M2.5 5.5h10l-2.5-2.5M13.5 10.5h-10l2.5 2.5",
  information: `${CIRCLE(8, 8, 5.8)}M8 7.2v4M8 4.9v.2`,
  factors: "M3 3.5h10M3 8h7M3 12.5h4",
  emitters: "M2.5 13.5V7.5l3.5 2v-2l3.5 2V3h3.5v10.5z",
  same: `${CIRCLE(5.8, 9, 3.3)}${CIRCLE(10.2, 7, 3.3)}`,
  multi: "M3 13.5V2.5h3.5v11zM9.5 13.5V2.5H13v11zM3 6.5h3.5M3 10h3.5M9.5 5h3.5M9.5 9h3.5",
  process: "M2.5 3.5h11M2.5 8h7.5M2.5 12.5h4",
  flow: DROP,
  uncharacterised: `${DROP}M2.5 13.5l11-11`,
  rule: "M2.5 3h11l-4.3 5.2v4.6l-2.4 1.4v-6z",
  // a works (the processes), a leaf (the biosphere)
  processes: "M2.5 13.5V7.5l3.5 2v-2l3.5 2V3h3.5v10.5z",
  biosphere: "M13.5 2.5C7.4 2.5 3.4 5.2 3.4 9.4c0 2.1 1.5 3.7 3.7 3.7 4.2 0 6.4-4 6.4-10.6zM2.5 14c1.6-3.6 4-5.8 6.8-7.2",
  methods: "M2.5 12a5.5 5.5 0 0 1 11 0M8 12l2.8-3.8",
  changes: "M8 2.5v6M5 5.5h6M5 12.5h6",
  cascade: "M2.5 13.5V4h2.5v9.5zM6.2 4h2.5v3.5H6.2zM9.9 7.5h2.5v2.5H9.9zM2.5 13.5h11",
  matrix: "M2.5 2.5h11v11h-11zM2.5 6.2h11M2.5 9.8h11M6.2 2.5v11M9.8 2.5v11",
};
function PanelIcon({ name }) {
  return html`<svg class="panel-icon" width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d=${PANEL_ICONS[name] || PANEL_ICONS.information} /></svg>`;
}
// The search of the page (the top of the left sidebar's column of icons)
function SearchIcon({ size = 18 }) {
  return html`
    <svg width=${size} height=${size} viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
      <circle cx="6.8" cy="6.8" r="4.3" /><path d="M10 10l3.8 3.8" />
    </svg>`;
}
// The icons of the view options strip: one per section (``display``'s is that of the display shown: list, graph, sankey);
// and those of the steps (the *Steps* panel)
const VIEW_ICONS = {
  list: "M2.5 3.5h11M4.5 6.5h9M6.5 9.5h7M4.5 12.5h9",
  graph: "M6 2.5h4v3H6zM2.5 10.5h4v3h-4zM9.5 10.5h4v3h-4zM8 5.5V8M4.5 10.5V8h7v2.5",
  sankey: "M2.5 3h2c4.5 0 4.5 3 9 3M2.5 6.5h2c4.5 0 4.5 1.5 9 1.5M2.5 10h2c4.5 0 4.5 3 9 3M2.5 3v7",
  cutoff: `${CIRCLE(4.5, 4.5, 1.8)}${CIRCLE(4.5, 11.5, 1.8)}M6 5.6l7.5 6.4M6 10.4l7.5-6.4`,
  organize: "M2.5 3h5M4.5 5.5h9M2.5 9h5M4.5 11.5h9",
  group: "M4.5 2.5H3v11h1.5M6.5 4.5h7M6.5 8h7M6.5 11.5h7",
  color: "M8 1.8a6.2 6.2 0 1 0 0 12.4c.9 0 1.4-.6 1.4-1.3 0-.9-.8-1.2-.8-2s.6-1.3 1.5-1.3h1.6a2.5 2.5 0 0 0 2.5-2.5C14.2 4.1 11.4 1.8 8 1.8ZM4.6 7.4h.01M6.4 4.6h.01M9.6 4.4h.01",
  rows: "M2.5 3.5h11M2.5 7h11M2.5 10.5h5M10 10l3.5 3.5M13.5 10 10 13.5",
  values: "M6.5 2.5 5 13.5M11 2.5 9.5 13.5M3 6h10.5M2.5 10h10.5",
  // the steps of what is made on rows
  merge: "M2.5 3.5h2c3 0 3 4.5 6 4.5h3M2.5 12.5h2c3 0 3-4.5 6-4.5M11 5.5 13.5 8 11 10.5",
  others: "M2.5 3.5h11M2.5 7h11M3.5 11.5h.01M8 11.5h.01M12.5 11.5h.01",
  pin: "M5.5 2.5h5M6.5 2.5v4L4.5 9.5h7L9.5 6.5v-4M8 9.5v4",
  rename: "M2.8 13.2l.7-3 7.4-7.4a1.6 1.6 0 0 1 2.3 2.3l-7.4 7.4zM9.8 3.9l2.3 2.3",
  replaced: "M2.5 5.5h10l-2.5-2.5M13.5 10.5h-10l2.5 2.5",
  reset: "M2.5 8a5.5 5.5 0 1 0 1.8-4.1M2.5 2.5v3h3",
};
function ViewIcon({ name }) {
  return html`<svg class="view-icon" width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d=${VIEW_ICONS[name] || VIEW_ICONS.list} /></svg>`;
}
