// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The title bar (glossary 1.1): `TitleBar` (the app's name, back and forward, closed tabs, the search field) and the focus history behind back and forward (`windowOf`, `visitTrail`, `trailStep`).
import { html } from "./html.js";
import { ArrowIcon, HistoryIcon, SearchIcon } from "./icons.js";
import { MenuButton } from "./menus.js";

export {
  TitleBar, trailStep, visitTrail, windowOf
};

// ---------------------------------------------------------------- focus history
// The windows that had the focus, in the order they had it: ``{ list, at }``, ``list`` their entries (a tab's id, which a
// floating window with a state of its own keeps when docked or undocked; the key of an exchange or dataset window) and
// ``at`` the entry of the window in focus. ``windowOf`` names the open window an entry is in, or null: closed ones are
// dropped, and what a floating window showed before a link was followed in it stays that window (its own ← goes back
// in it).
const TRAIL_MAX = 50;

// The window an entry is in: the key of a floating window, the id of a tab (``tabs``: all of them), null once closed
function windowOf(entry, floating, tabs) {
  const float = floating.find((w) => w.key === entry || w.id === entry || w.back.some((b) => b.id === entry));
  return float ? float.key : tabs.includes(entry) ? entry : null;
}

// ``trail`` once ``focused`` (an entry, or null) has the focus: a window other than that of the current entry is added
// after it, dropping those that were ahead (as a browser does). The same object when nothing changes
function visitTrail(trail, focused, openIn) {
  const list = [];
  let at = -1, lost = false;  // lost: the current entry's window was closed
  trail.list.forEach((entry, i) => {
    const win = openIn(entry);
    if (win !== null && !(list.length && openIn(list[list.length - 1]) === win)) list.push(entry);
    if (i === trail.at) lost = win === null;
    if (i <= trail.at) at = list.length - 1;
  });
  const win = focused === null ? null : openIn(focused);
  if (win !== null) {
    if (at >= 0 && openIn(list[at]) === win) list[at] = focused;
    else if ((lost || at < 0) && list[at + 1] !== undefined && openIn(list[at + 1]) === win) list[++at] = focused;
    else { list.splice(at + 1, list.length, focused); at = list.length - 1; }
  }
  const cut = Math.max(0, list.length - TRAIL_MAX);
  const next = { list: list.slice(cut), at: Math.max(-1, at - cut) };
  const same = next.at === trail.at && next.list.length === trail.list.length && next.list.every((e, i) => e === trail.list[i]);
  return same ? trail : next;
}

// Where back (``delta`` -1) or forward (1) goes: the index of the nearest entry that way in another open window, or null
function trailStep(trail, delta, openIn) {
  const here = trail.at >= 0 ? openIn(trail.list[trail.at]) : null;
  for (let i = trail.at + delta; i >= 0 && i < trail.list.length; i += delta) {
    const win = openIn(trail.list[i]);
    if (win !== null && win !== here) return i;
  }
  return null;
}

// ---------------------------------------------------------------- title bar
// The thin bar across the top of the page: the app's name at the left (its version in the tooltip, and in Settings ›
// About), and in the middle, as VS Code's command center, back and forward through the focus history, the closed tabs
// and the search field. With no project open (``nav`` not given), the name alone. ``nav``: { back, forward: the name of
// the window each goes to, or null; onBack, onForward; closed: the items of the closed tabs menu; onSearch }
function TitleBar({ version, nav }) {
  // A press on the bar takes the focus from nothing: the window in focus stays it, and the search gives it back
  return html`
    <header class="title-bar" onMouseDown=${(e) => e.preventDefault()}>
      <span class="app-name" title=${`LCA Explorer${version ? ` v${version}` : ""}`}>LCA Explorer</span>
      ${nav && html`<div class="title-center">
        <button class="title-back" disabled=${nav.back === null} onClick=${nav.onBack} aria-label="Back"
          title=${nav.back === null ? "Back: no earlier window" : `Back to ${nav.back}`}><${ArrowIcon} /></button>
        <button class="title-forward" disabled=${nav.forward === null} onClick=${nav.onForward} aria-label="Forward"
          title=${nav.forward === null ? "Forward: no later window" : `Forward to ${nav.forward}`}><${ArrowIcon} forward /></button>
        <${MenuButton} label=${html`<${HistoryIcon} />`} className="title-closed" menuLabel="Closed tabs"
          title="Closed tabs, the last first: bring one back" items=${nav.closed} />
        <button class="title-search" onClick=${nav.onSearch} aria-label="Search"
          title="Search processes, elementary flows and impact models (Ctrl/⌘ + K, or s)">
          <${SearchIcon} size=${13} /><span class="title-search-text">Search processes, flows, impact models</span>
          <span class="title-search-keys">Ctrl/⌘ + K</span></button>
      </div>`}
    </header>`;
}
