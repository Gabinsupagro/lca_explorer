// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The *Steps* panel of a tree (glossary: *Steps*): the breadcrumb of its changes, moved and removed there; and where the panel stands (right or bottom).
import { useEffect, useState } from "preact/hooks";
import { html } from "./html.js";
import { loadPreference, savePreference } from "./prefs.js";
import { ProcessIcon, ViewIcon } from "./icons.js";

export {
  setStepsPlace, StepsPanel, stepsPlace, useStepsPlace
};

// Where the panel stands, one choice for every tree (its toggle, or Settings › View options)
const stepsPlace = () => (loadPreference("stepsPlace", "right") === "bottom" ? "bottom" : "right");
function setStepsPlace(place) {
  savePreference("stepsPlace", place);
  window.dispatchEvent(new CustomEvent("lca:steps-place"));
}
function useStepsPlace() {
  const [place, setPlace] = useState(stepsPlace);
  useEffect(() => {
    const changed = () => setPlace(stepsPlace());
    window.addEventListener("lca:steps-place", changed);
    return () => window.removeEventListener("lca:steps-place", changed);
  }, []);
  return place;
}

// ``crumbs``: the process the tree started from, then each change of the tree: { label, detail, icon, target, ahead,
// movable }, ``target`` the count of changes after it; ``at``: the target of the tree shown; ``onGo(crumb)``: back or
// forward to it (the changes undone are ahead, greyed, until the next one). ``onMove(from, to)``: the crumb ``from`` put
// before the crumb ``to`` (both indexes of ``crumbs``; ``to`` past the end: last), ``onRemove(crumb)``. ``open``,
// ``setOpen``: the steps with their names, or folded to a column (a row, at the bottom) of their icons, which goes back,
// moves and removes as well
function StepsPanel({ crumbs, at, onGo, onMove, onRemove, open, setOpen }) {
  const place = useStepsPlace();
  const [dragging, setDragging] = useState(null);
  const [dropAt, setDropAt] = useState(null);
  const across = place === "bottom";  // side by side
  // the changes that can be moved are the last ones done: after the process, before those undone
  const first = crumbs.findIndex((c) => c.movable);
  const end = first < 0 ? 0 : first + crumbs.slice(first).filter((c) => c.movable).length;
  const move = (from, to) => { if (to !== from && to !== from + 1 && to >= first && to <= end) onMove(from, to); };
  const over = (e, i) => {
    if (dragging === null || !crumbs[i].movable) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const before = across ? e.clientX < box.left + box.width / 2 : e.clientY < box.top + box.height / 2;
    setDropAt(before ? i : i + 1);
  };
  const stop = () => { setDragging(null); setDropAt(null); };
  const drop = (e) => {
    e.preventDefault();
    if (dragging !== null && dropAt !== null) move(dragging, dropAt);
    stop();
  };
  // the tree has keys of its own: those typed here stay here
  const keysHere = (e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); };
  // what drags a step and moves it with Alt + arrows: its grip, or its icon while folded
  const mover = (c, i) => c.movable && {
    draggable: "true",
    onDragStart: (e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c.label); setDragging(i); },
    onDragEnd: stop,
    onKeyDown: (e) => {
      if (e.key === "Delete" && !open) { e.preventDefault(); onRemove(c); return; }
      const back = e.key === "ArrowUp" || (across && e.key === "ArrowLeft");
      const on = e.key === "ArrowDown" || (across && e.key === "ArrowRight");
      if (!e.altKey || !(back || on)) return;
      e.preventDefault();
      move(i, back ? i - 1 : i + 2);
    },
  };
  const icon = (c) => (c.target === 0 ? html`<${ProcessIcon} size=${13} />` : html`<${ViewIcon} name=${c.icon} />`);
  const hint = (c) => `${c.detail}${c.target === at ? "" : c.ahead ? " (undone: click to redo)" : " (click to go back to it)"}`;
  const go = (c) => c.target !== at && onGo(c);
  const remove = (c) => c.movable && html`<button class="icon-btn step-remove" aria-label=${`Remove ${c.label}`}
    title=${`Remove: ${c.label}`} onClick=${() => onRemove(c)}>×</button>`;
  const item = (c, i) => html`
    <li key=${c.target} class=${["step", c.target === at && "current", c.ahead && "ahead", dragging === i && "dragging",
        dropAt === i && "drop-before", dropAt === i + 1 && i === end - 1 && "drop-after"].filter(Boolean).join(" ")}
      onDragOver=${(e) => over(e, i)} onDrop=${drop}>
      ${open ? html`
        ${c.movable ? html`<button class="grip" ...${mover(c, i)} aria-label=${`Move ${c.label}`}
          title="Drag, or Alt + ↑ ↓: the steps apply from top to bottom">⠿</button>` : html`<span class="grip"></span>`}
        <button class="step-name" aria-current=${c.target === at ? "step" : undefined} title=${hint(c)} onClick=${() => go(c)}>
          <span class="step-icon">${icon(c)}</span><span class="step-label">${c.label}</span></button>`
      : html`
        <button class="step-name step-icon" ...${mover(c, i) || {}} aria-current=${c.target === at ? "step" : undefined}
          aria-label=${c.label} title=${c.label}
          onClick=${() => go(c)}>${icon(c)}</button>`}
      ${remove(c)}
    </li>`;
  return html`
    <aside class=${`steps-panel ${place}${open ? "" : " folded"}`} aria-label="Steps of the tree" onKeyDown=${keysHere}>
      <div class="steps-head">
        ${open && html`
          <span class="steps-title">Steps</span>
          <span class="spacer"></span>
          <button class="icon-btn" onClick=${() => setStepsPlace(place === "right" ? "bottom" : "right")}
            aria-label=${place === "right" ? "Move the steps to the bottom" : "Move the steps to the right"}
            title=${place === "right" ? "Move to the bottom" : "Move to the right"}>${place === "right" ? "⤓" : "⇥"}</button>`}
        <button class="icon-btn" onClick=${() => setOpen(!open)} aria-expanded=${open}
          aria-label=${open ? "Fold the steps to their icons" : "Show the names of the steps"}
          title=${open ? "Fold to icons" : "Steps: show their names"}>${open ? (across ? "▾" : "»") : across ? "▴" : "«"}</button>
      </div>
      <ol class="steps-list">${crumbs.map(item)}</ol>
    </aside>`;
}
