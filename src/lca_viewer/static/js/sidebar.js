// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The left sidebar (glossary 1.1): `LeftSidebar` (its vertical panel bar, its search icon and its foot), `PanelsFollow`. Its *Process explorer* is explorer.js's, its *Biosphere* panel biosphere.js's, its *Changes* panel edit.js's.
import { useContext } from "preact/hooks";
import { html } from "./html.js";
import { EditorContext, EXPLORER } from "./state.js";
import { CompareIcon, SearchIcon, SettingsIcon } from "./icons.js";
import { EmptyState } from "./overlays.js";
import { PANEL_TIPS, PanelBar } from "./controls.js";
import { MethodMenu } from "./picks.js";
import { ProjectSelector } from "./projects.js";
import { ChangesPanel } from "./edit.js";
import { ProcessExplorer } from "./explorer.js";
import { BiospherePanel } from "./biosphere.js";

export {
  LeftSidebar, PanelsFollow
};

// Over the Rules panel while it shows the rules of another tree than that of the window in focus: with a flow, model or
// compare window in focus, those of the process tab last in focus (``title``: its title, null for a tab with no process
// yet), or, with no process tab open (``title`` undefined), what it is for; after a press in the Process explorer
// (``explorer``), those of its tree
function PanelsFollow({ title, explorer = false }) {
  if (title === undefined) return html`
    <${EmptyState}>
      <p>This panel follows a process tab: the rules of its tree. A flow, model or compare window has none.</p>
      <p>Open a process in a tab (the search, Ctrl/⌘ + K, or the dock icon of a floating process window) to see them here.</p>
    <//>`;
  const name = title ? `${title.name}${title.location ? ` (${title.location})` : ""}` : "an empty tab";
  if (explorer) return html`<${EmptyState} inline title="The Process explorer was used last: this panel is that of its tree. Click a tab to go back to it">
    Showing the <strong>Process explorer</strong>: ${name}<//>`;
  return html`<${EmptyState} inline title="A flow, model or compare window is in focus: this panel is that of a process tab">
    Showing <strong>${name}</strong>, the last process in focus<//>`;
}

// The left sidebar: *Process explorer* (the tree of a process chosen there), *Biosphere* (the elementary flows),
// *Methods* (the impact models), *Rules* (the rule sets and the rules), and *Changes*, what is staged in the project (its
// icon counts them). Its panel bar stands vertically at its left edge, as VS Code's activity bar: a click on an icon
// shows that panel beside it, a click on the icon of the panel shown hides the panel (``open``, ``setOpen``: the sidebar
// is then the column alone). The search icon above them opens the search of the page (``onSearch``), the compare icon
// under them a new comparison (``onCompare``). Its **foot**, at the
// bottom (as Obsidian's vault switcher), holds the database selector and the Settings icon; while the panel is hidden it
// is icons in the column. The rules shown are those of one tree, which its own component puts in its slot
// (``groups-<tab id>``; the explorer's ``groups-explorer``): ``focusedTab``: the tree whose rules are shown, ``follow``:
// the line that says so when it is not that of the window in focus. ``explorer``, ``biosphere``: what their panels are
// given (``ProcessExplorer``, ``BiospherePanel``). ``loaded``: what the server has open (ProjectSelector),
// ``onSettings``: opens the Settings dialog.
const SIDEBAR_PANELS = [["explorer", "Process explorer", "explorer"], ["biosphere", "Biosphere", "biosphere"], ["methods", "Methods", "methods"], ["groups", "Rules", "rule"], ["changes", "Changes", "changes"]];
function LeftSidebar({ info, picks, tab, setTab, open = true, setOpen, tabs, focusedTab, follow, explorer, biosphere, onSearch,
  adder, onModel, onModelTab, loaded, onSettings, onProjects, onCompare }) {
  const methods = picks.method < info.methods.length;
  const editor = useContext(EditorContext);
  const choose = (id) => { if (id === tab && open) setOpen(false); else { setTab(id); setOpen(true); } };
  return html`
    <div class="sidebar-main">
      <${PanelBar} vertical shown=${open} className="sidebar-bar" label="Panels of the left sidebar" current=${tab} setCurrent=${choose}
        lead=${html`<button class="sidebar-search" onClick=${onSearch} aria-label="Search"
          title="Search processes, elementary flows and impact models (Ctrl/⌘ + K, or s)"><${SearchIcon} /></button>`}
        panels=${SIDEBAR_PANELS.map(([id, label, icon]) => ({ id, label, icon, count: id === "changes" && editor.staged?.length ? editor.staged.length : null,
          tip: `${PANEL_TIPS[id]} ${id === tab && open ? "Click: hide the panel" : "Click: show it"} (Ctrl/⌘ + ← hides or shows it).` }))}
        tools=${html`<button class="sidebar-compare" onClick=${onCompare} aria-label="New comparison"
          title="New comparison: a compare window with an empty comparison list"><${CompareIcon} /></button>`} />
      <div class="sidebar-panels" style=${{ display: open ? "" : "none" }}>
        <div class="sidebar-column" style=${{ display: tab === "explorer" ? "" : "none" }}>
          <${ProcessExplorer} info=${info} shown=${open && tab === "explorer"} ...${explorer} />
        </div>
        <div class="sidebar-column" style=${{ display: tab === "biosphere" ? "" : "none" }}>
          <${BiospherePanel} info=${info} shown=${open && tab === "biosphere"} ...${biosphere} />
        </div>
        <div class="sidebar-column methods-panel" style=${{ display: tab === "methods" ? "" : "none" }}>
          ${methods && html`<${MethodMenu} info=${info} method=${picks.method} setMethod=${picks.setMethod} chartMethods=${picks.chartMethods} setChartMethods=${picks.setChartMethods}
            adder=${adder} onModel=${onModel} onModelTab=${onModelTab} />`}
        </div>
        <div class="panel" style=${{ display: tab === "changes" ? "" : "none" }}><${ChangesPanel} /></div>
        <div class="groups-panel" style=${{ display: tab === "groups" ? "" : "none" }}>
          ${follow}
          ${[...tabs, EXPLORER].map((id) => html`<div key=${id} id=${`groups-${id}`} class="groups-slot" style=${{ display: id === focusedTab ? "" : "none" }}></div>`)}
        </div>
      </div>
    </div>
    <div class="sidebar-foot">
      <${ProjectSelector} loaded=${loaded} compact=${!open} onProjects=${onProjects} />
      <button class="sidebar-settings" onClick=${onSettings} aria-label="Settings" title="Settings"><${SettingsIcon} /></button>
    </div>`;
}
