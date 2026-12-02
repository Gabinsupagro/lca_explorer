// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The left sidebar (glossary 1.1): `LeftSidebar` (its vertical panel bar, its search icon and its foot), `PanelsFollow`. Its *Processes* panel is processes.js's, its *Biosphere* panel biosphere.js's, its *Changes* panel edit.js's.
import { useContext } from "preact/hooks";
import { html } from "./html.js";
import { EditorContext } from "./state.js";
import { CompareIcon, SearchIcon, SettingsIcon } from "./icons.js";
import { EmptyState } from "./overlays.js";
import { PANEL_TIPS, PanelBar } from "./controls.js";
import { MethodMenu } from "./picks.js";
import { ProjectSelector } from "./projects.js";
import { ChangesPanel } from "./edit.js";
import { ProcessesPanel } from "./processes.js";
import { BiospherePanel } from "./biosphere.js";

export {
  LeftSidebar, PanelsFollow
};

// Over the Rules panel while it shows the rules of another tree than that of the window in focus: with a flow, model or
// compare window in focus, those of the process tab last in focus (``title``: its title, null for a tab with no process
// yet), or, with no process tab open (``title`` undefined), what it is for
function PanelsFollow({ title }) {
  if (title === undefined) return html`
    <${EmptyState}>
      <p>This panel follows a process tab: the rules of its tree. A flow, model or compare window has none.</p>
      <p>Open a process in a tab (the search, Ctrl/⌘ + K, or the dock icon of a floating process window) to see them here.</p>
    <//>`;
  const name = title ? `${title.name}${title.location ? ` (${title.location})` : ""}` : "an empty tab";
  return html`<${EmptyState} inline title="A flow, model or compare window is in focus: this panel is that of a process tab">
    Showing <strong>${name}</strong>, the last process in focus<//>`;
}

// The left sidebar: *Processes* (those of the project), *Biosphere* (the elementary flows),
// *Methods* (the impact models), *Rules* (the rule sets and the rules), and *Changes*, what is staged in the project (its
// icon counts them). Its panel bar stands vertically at its left edge, as VS Code's activity bar: a click on an icon
// shows that panel beside it, a click on the icon of the panel shown hides the panel (``open``, ``setOpen``: the sidebar
// is then the column alone). The search icon above them opens the search of the page (``onSearch``), the compare icon
// under them a new comparison (``onCompare``). Its **foot**, at the
// bottom (as Obsidian's vault switcher), holds the database selector and the Settings icon; while the panel is hidden it
// is icons in the column. The rules shown are those of one tree, which its own component puts in its slot
// (``groups-<tab id>``): ``focusedTab``: the tree whose rules are shown, ``follow``:
// the line that says so when it is not that of the window in focus. ``processes``, ``biosphere``: what their panels are
// given (``ProcessesPanel``, ``BiospherePanel``). ``onModel`` / ``onModelTab``: an impact model in a floating window /
// a tab; ``onManage(what)``: the manage dialog of "processes", "flows" or "methods" (null: no project to change). ``loaded``: what the server has open (ProjectSelector),
// ``onSettings``: opens the Settings dialog.
const SIDEBAR_PANELS = [["processes", "Processes", "processes"], ["biosphere", "Biosphere", "biosphere"], ["methods", "Methods", "methods"], ["groups", "Rules", "rule"], ["changes", "Changes", "changes"]];
function LeftSidebar({ info, picks, tab, setTab, open = true, setOpen, tabs, focusedTab, follow, processes, biosphere, onSearch,
  onManage, onModel, onModelTab, loaded, onSettings, onProjects, onCompare }) {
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
        <div class="sidebar-column" style=${{ display: tab === "processes" ? "" : "none" }}>
          <${ProcessesPanel} info=${info} shown=${open && tab === "processes"} ...${processes} onManage=${onManage && (() => onManage("processes"))} />
        </div>
        <div class="sidebar-column" style=${{ display: tab === "biosphere" ? "" : "none" }}>
          <${BiospherePanel} info=${info} shown=${open && tab === "biosphere"} ...${biosphere} onManage=${onManage && (() => onManage("flows"))} />
        </div>
        <div class="sidebar-column methods-panel" style=${{ display: tab === "methods" ? "" : "none" }}>
          ${methods && html`<${MethodMenu} info=${info} method=${picks.method} setMethod=${picks.setMethod} chartMethods=${picks.chartMethods} setChartMethods=${picks.setChartMethods}
            onManage=${onManage && (() => onManage("methods"))} onModel=${onModel} onModelTab=${onModelTab} />`}
        </div>
        <div class="panel" style=${{ display: tab === "changes" ? "" : "none" }}><${ChangesPanel} /></div>
        <div class="groups-panel" style=${{ display: tab === "groups" ? "" : "none" }}>
          ${follow}
          ${tabs.map((id) => html`<div key=${id} id=${`groups-${id}`} class="groups-slot" style=${{ display: id === focusedTab ? "" : "none" }}></div>`)}
        </div>
      </div>
    </div>
    <div class="sidebar-foot">
      <${ProjectSelector} loaded=${loaded} compact=${!open} onProjects=${onProjects} />
      <button class="sidebar-settings" onClick=${onSettings} aria-label="Settings" title="Settings"><${SettingsIcon} /></button>
    </div>`;
}
