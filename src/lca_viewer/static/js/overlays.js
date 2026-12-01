// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Overlays and feedback (glossary 1.5): portals, popovers, tips, notices, status, empty state, dialogs (`Modal`, `DialogHeader`, the dialog stack).
import { Fragment, h, render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";

export {
  BodyPortal, EmptyState, Modal, Notice, PagePortal, Popover, Portal, Status, useTip
};

// The (i) of a filter condition: what its field can hold. Locations come with the country or region (to find the
// code of a country), ISIC and CPC with the names of their codes, the others with their values and how many
// activities have each. A short list (unit, activity type, …) also shows when the pointer rests on the button;
// a click keeps any list open, with a box to search it, and a click on a row fills the value in.
// Children drawn in a box of the page itself (not clipped or moved by a transformed parent such as the search
// panel). Mouse presses in it stay in it, so that the panels closing on a press elsewhere keep their place.
function BodyPortal({ children }) {
  const host = useRef(null);
  if (!host.current) {
    host.current = document.createElement("div");
    host.current.addEventListener("mousedown", (e) => e.stopPropagation());
  }
  useEffect(() => {
    document.body.appendChild(host.current);
    return () => { render(null, host.current); host.current.remove(); };
  }, []);
  useEffect(() => { render(children, host.current); });
  return null;
}

// A window with an explanation when the pointer rests on an element, drawn on the page (not clipped by the panel it is in):
// ``const [props, window] = useTip(text)``, the props go on the element, the window next to it
// ``aligned``: the window starts where the header of the (i) starts, under it (not where the (i) is)
const TIP_HEADERS = "h3, h4, h5, legend, .fold-head, .view-group, .details-head, .info-title, label, .row";
function useTip(text, aligned = true) {
  const [box, setBox] = useState(null);
  const leave = useRef(null);
  const props = {
    onMouseEnter: (e) => {
      clearTimeout(leave.current);
      const own = e.currentTarget.getBoundingClientRect();
      const header = aligned ? e.currentTarget.closest(TIP_HEADERS) : null;
      setBox(header ? { left: header.getBoundingClientRect().left, bottom: own.bottom } : own);
    },
    onMouseLeave: () => { leave.current = setTimeout(() => setBox(null), 80); },
  };
  const width = Math.min(360, window.innerWidth - 16);
  const popover = box && html`<${BodyPortal}>
    <div class="tip" role="tooltip" style=${{ left: `${Math.max(8, Math.min(box.left, window.innerWidth - width - 8))}px`, top: `${box.bottom + 6}px`, width: `${width}px` }}>${text}</div>
  <//>`;
  return [props, popover];
}

// A small (i) with an explanation in a popover
function Popover({ text, label = "What this is" }) {
  const [tipProps, popover] = useTip(text);
  return html`<button class="help-btn" aria-label=${label} ...${tipProps}>i</button>${popover}`;
}

// ---------------------------------------------------------------- notices and states
// The empty state: what a list, a panel or the page says when it has nothing to show, or while it waits (``busy``: an
// animated mark before the text). ``inline``: a short grey line at the top of a panel, not a box in its middle.
function EmptyState({ busy = false, inline = false, title, children }) {
  return html`<div class=${`empty ${inline ? "inline" : ""} ${busy ? "busy" : ""}`} role=${busy ? "status" : "note"} title=${title}>
    ${busy && html`<span class="spinner" aria-hidden="true"></span>`}${children}</div>`;
}
// A notice: a message, with an action (``action`` and ``onAction``: Undo), that goes away by itself (after ``timeout``
// ms, paused while the pointer is on it) or with its ×. ``place``: "page" (at the bottom of the page: a tab or a pane
// closed) or "tree" (above the tree: a cut-off change, Reset view). A new message starts its time again.
const NOTICE_TIME = 12000;
function Notice({ message, action, onAction, onDismiss, place = "page", timeout = NOTICE_TIME }) {
  const timer = useRef(null);
  const start = () => { clearTimeout(timer.current); timer.current = setTimeout(onDismiss, timeout); };
  useEffect(() => { start(); return () => clearTimeout(timer.current); }, [message]);
  return html`
    <div class=${`notice at-${place}`} role="status" onMouseEnter=${() => clearTimeout(timer.current)} onMouseLeave=${start}>
      <span class="notice-text">${message}</span>
      ${action && html`<button class="notice-action" onClick=${() => { clearTimeout(timer.current); onAction(); }}>${action}</button>`}
      <button class="notice-close" onClick=${onDismiss} aria-label="Dismiss" title="Dismiss">×</button>
    </div>`;
}
// A status of the status bar: something under way (``kind`` "busy": an animated mark) or that failed ("failed"); the
// details in its tooltip
function Status({ kind = "busy", title, children }) {
  return html`<span class=${`status ${kind}`} role="status" title=${title}>${kind === "busy" && html`<span class="spinner" aria-hidden="true"></span>`}${children}</span>`;
}
// ---------------------------------------------------------------- portal
// Renders children into a DOM element elsewhere in the page (a tab's slot in the Rules panel, ``groups-<tab id>``), as a
// separate Preact root that keeps its state across re-renders
function Portal({ slot, children }) {
  useEffect(() => {
    const el = document.getElementById(slot);
    if (el) render(h(Fragment, null, children), el);
  });
  useEffect(() => () => {
    const el = document.getElementById(slot);
    if (el) render(null, el);
  }, [slot]);
  return null;
}
// ---------------------------------------------------------------- view options (a window per process tab)
// Children drawn in a box of the page itself, as BodyPortal, but presses in it reach the page: the menus inside (Save ▾,
// By…) close on a press elsewhere in it. The window of a tab's view options shows even while its tab is hidden.
function PagePortal({ children }) {
  const host = useRef(null);
  if (!host.current) host.current = document.createElement("div");
  useEffect(() => {
    document.body.appendChild(host.current);
    return () => { render(null, host.current); host.current.remove(); };
  }, []);
  useEffect(() => { render(children, host.current); });
  return null;
}
// ---------------------------------------------------------------- dialogs
// The dialogs open, the last on top: Esc closes the top one only (Storage over Projects)
const dialogStack = [];
// The dialog header: its title, then ×
function DialogHeader({ title, onClose }) {
  return html`
    <div class="dialog-header">
      <div class="dialog-title">${title}</div>
      ${onClose && html`<button class="dialog-close" onClick=${onClose} aria-label="Close" title="Close (Esc)">×</button>`}
    </div>`;
}
// The one dialog: a window over the page that blocks it until it is closed (Esc, ×, a press beside it); the focus goes
// into it, and back where it was once it closes. ``footer``: a strip under its body, always in sight (the process
// form's buttons). ``escapes(e)``: whether an Esc pressed in it closes it (not while a field inside uses Esc).
// ``page``: drawn as the page itself, with no backdrop and no × (the welcome page shows the Projects dialog's content).
function Modal({ title, className = "", onClose, footer, escapes, page = false, children }) {
  const box = useRef(null);
  const latest = useRef({});
  latest.current = { onClose, escapes };
  useEffect(() => {
    if (page) return;
    const token = {};
    dialogStack.push(token);
    const before = document.activeElement;
    if (!box.current.contains(document.activeElement)) box.current.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || dialogStack[dialogStack.length - 1] !== token) return;
      if (latest.current.escapes && !latest.current.escapes(e)) return;
      latest.current.onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      dialogStack.splice(dialogStack.indexOf(token), 1);
      if (before?.isConnected) before.focus?.({ preventScroll: true });
    };
  }, [page]);
  const dialog = html`
    <div class=${`dialog ${page ? "dialog-page" : ""} ${className}`} role=${page ? "region" : "dialog"} aria-modal=${page ? undefined : "true"}
      aria-label=${title} tabindex="-1" ref=${box}>
      <${DialogHeader} title=${title} onClose=${page ? null : onClose} />
      <div class="dialog-body">${children}</div>
      ${footer && html`<div class="dialog-footer">${footer}</div>`}
    </div>`;
  if (page) return dialog;
  return html`<div class="modal-backdrop" onMouseDown=${(e) => e.target === e.currentTarget && onClose()}>${dialog}</div>`;
}
