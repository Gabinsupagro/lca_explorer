// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Windows (glossary 1.2, U4, U11): `Window`, `FloatingWindow`, `DockedWindow`, `ToolWindow`, `WindowHeader`, window keys, docking and undocking, window history, the focus field.
import { Fragment, h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { methodTitle } from "./names.js";
import { CompareIcon, DockIcon, PencilIcon } from "./icons.js";
import { MenuButton } from "./menus.js";
import { newId, tabTitleNames } from "./workspace.js";

export {
  FloatingWindow, FocusField, showUndock, ToolWindow, undockedRect, undockPoint, undockStyle, useWindowStack, Window,
  windowKeys
};

// What the status bar says of the focused window, the object of the focused window, from its title:
// a process (``index``), a flow (``flow``), a model (``model``, the index of its method) or a compare window
// (``compare``, named after its process). Processes and flows are
// named as the tab is, by the *Name display* (``tabTitleNames``), the grey part in brackets
function focusLabel(info, title) {
  if (!title) return null;
  if (title.compare) {
    const { qual } = tabTitleNames(title);
    return `Compare · ${qual || (title.what ? `no ${title.what === "flow" ? "flow" : "impact model"}` : "no process")}`;
  }
  if (title.model !== undefined) {
    const method = info.methods[title.model];
    return method ? `Model · ${methodTitle(method)}` : null;
  }
  const { main, qual } = tabTitleNames(title);
  return `${title.flow !== undefined ? "Flow" : "Process"} · ${main}${qual ? ` (${qual})` : ""}`;
}

// The focused window in the status bar: plain text, what the tab in focus shows. A field of the bar: its kind as the
// field's label (Process, Flow, Model), then its name
function FocusField({ info, title }) {
  const label = focusLabel(info, title);
  if (!label) return null;
  const [kind, ...name] = label.split(" · ");
  return html`<span class="status-field focus-field" title=${label}><span class="status-label">${kind}</span><span class="status-text">${name.join(" · ")}</span></span>`;
}

// The keys of a floating window that has the focus: Esc closes it; Backspace (or ←) goes back to the previous object
// when a link inside it was followed. Nothing else closes it but its ×: several stay open.
function useWindowKeys(box, onClose, onBack) {
  const back = useRef(onBack), close = useRef(onClose);
  back.current = onBack;
  close.current = onClose;
  useEffect(() => {
    const onKey = (e) => {
      if (!box.current?.matches(":focus-within")) return;
      if (e.key === "Escape") close.current();
      else if (e.key === "Backspace" && back.current && !e.target.closest?.("input, textarea, select, [contenteditable]")) {
        e.preventDefault();
        back.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
const BackButton = ({ onBack }) => onBack && html`
  <button class="back" onClick=${onBack} title="Back" aria-label="Back">←</button>`;

// The compare icon of a process window, beside its pencil (``compare``: { run, title }): its compare window
const CompareButton = ({ compare }) => compare && html`
  <button class="compare-btn" onClick=${compare.run} aria-label="Compare" title=${compare.title}><${CompareIcon} /></button>`;

// The dock icon of a floating window that can dock: it becomes a tab of the pane in focus
const DockButton = ({ onDock }) => onDock && html`
  <button class="dock-btn" onClick=${() => onDock(null)} aria-label="Dock into a tab"
    title="Dock into a tab (or drag the window by its header to a tab bar or the edge of a pane)"><${DockIcon} /></button>`;

// The pencil of a window that can be edited (``edit``: { on, toggle, disabled?, title }): its edit mode
const EditButton = ({ edit }) => edit && html`
  <button class=${`edit-btn ${edit.on ? "active" : ""}`} onClick=${edit.toggle} disabled=${edit.disabled} aria-pressed=${!!edit.on}
    aria-label=${edit.on ? "Stop editing" : "Edit"} title=${edit.title}><${PencilIcon} /></button>`;

// ---------------------------------------------------------------- windows
// One window for every kind (docs/glossary.md): an **object window** (process, flow, impact model, exchange) or a **tool
// window** (view options, members). A window is **floating** (``FloatingWindow``: over the page, dragged by its header,
// resized by its edges and corners, closed) or **docked** (``DockedWindow``: in a
// pane, as a tab; object windows only). Both draw the same **window header** (``WindowHeader``) above their content and
// take the same props (``Window`` picks one by ``docked``), so a process, flow or impact model window is one component
// floating or docked. Dropped on a pane's tab bar, or on the edge of a pane, a floating window that can (``onDock``)
// opens as a tab there, or in a new pane on that side.
const WINDOW_MIN = { width: 300, height: 140 };
const DOCK_EDGE = 56;  // px from the edge of a pane where a dragged window docks
const RESIZE_EDGES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
let windowZ = 30;  // raised on each click, so that the window last used is on top

// The place a floating window (``windowBox``, its element) dropped at (x, y) would dock at: { pane, zone, left, top,
// width, height } (the last four: the part of the screen it would take, for the hint), or null
function dockAt(x, y, windowBox) {
  const under = document.elementsFromPoint(x, y).find((el) => !windowBox.contains(el));
  const tabs = under?.closest(".pane-tabs");
  const body = under?.closest(".pane-body");
  const r = (tabs || body)?.getBoundingClientRect();
  if (tabs) return { pane: tabs.dataset.pane, zone: "center", left: r.left, top: r.top, width: r.width, height: r.height };
  if (!body) return null;
  const zone = x - r.left < DOCK_EDGE ? "left" : r.right - x < DOCK_EDGE ? "right"
    : y - r.top < DOCK_EDGE ? "top" : r.bottom - y < DOCK_EDGE ? "bottom" : null;
  if (!zone) return null;
  const across = zone === "left" || zone === "right";
  return { pane: body.dataset.pane, zone,
    left: zone === "right" ? r.left + r.width / 2 : r.left, top: zone === "bottom" ? r.top + r.height / 2 : r.top,
    width: across ? r.width / 2 : r.width, height: across ? r.height : r.height / 2 };
}

// The reverse: a tab dropped where it would not dock again (see ``PaneView``) is undocked, a floating window of this
// size whose header is under the pointer, as if it were held by it (``grip``: the pointer's place in the window)
const UNDOCKED = { width: 640, height: 460, grip: { x: 48, y: 14 } };
const TITLE_BAR = 36;  // the height of the title bar (style.css): no window goes over it
// The rect of a tab undocked at (x, y), inside the page
function undockedRect(x, y) {
  const width = Math.min(UNDOCKED.width, window.innerWidth - 24), height = Math.min(UNDOCKED.height, window.innerHeight - 24);
  return { left: Math.max(12, Math.min(x - UNDOCKED.grip.x, window.innerWidth - width - 12)),
           top: Math.max(TITLE_BAR, Math.min(y - UNDOCKED.grip.y, window.innerHeight - height - 12)), width, height };
}
// Where the dragged tab is: its hint (``.window-undock``, drawn by ``App``) follows the pointer without drawing the page again
let undockPoint = { x: 0, y: 0 };
const undockStyle = (r) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
function showUndock(x, y) {
  undockPoint = { x, y };
  const hint = document.querySelector(".window-undock");
  if (hint) Object.assign(hint.style, undockStyle(undockedRect(x, y)));
}

// The tooltip of a text of a header: itself, when it is plain text
const plainText = (text) => (typeof text === "string" ? text : undefined);

// The window header, the same on every window, floating or docked: its title lines (``head``: { mark: the kind mark
// (``ProcessIcon``, ``FlowIcon``, ``ModelIcon``), name, nameClass?, tip?: the name in full (of a name that is not plain
// text), chips?: after the name, subtitle: the **header line**, extra?: a line under them }; a long name or header line
// is cut after a few lines (``.clamped``), whole in its tooltip, and the icons keep their place) and its icons, each where it applies: ← (the window history,
// ``onBack``), compare (``compare``), the pencil (``edit``), ⋯ (``menu``: [{ label, run, title, disabled }], not drawn
// when empty), dock (``onDock``), × (``onClose``). A docked window has neither dock nor ×: that of its tab closes it.
function WindowHeader({ head, compare, edit, menu = [], onBack, onDock, onClose, title }) {
  return html`
    <div class="window-header" title=${title}>
      <div class="window-title-lines">
        <div class=${`window-name ${head.nameClass || ""}`}>${head.mark}<span class="window-name-text clamped"
          title=${head.tip ?? plainText(head.name)}><span>${head.name}</span></span>${head.chips}</div>
        ${head.subtitle && html`<div class="window-subtitle muted clamped" title=${plainText(head.subtitle)}>${head.subtitle}</div>`}
        ${head.extra}
      </div>
      <span class="window-header-icons">
        <${BackButton} onBack=${onBack} />
        <${CompareButton} compare=${compare} />
        <${EditButton} edit=${edit} />
        ${menu.length > 0 && html`<${MenuButton} items=${menu} />`}
        <${DockButton} onDock=${onDock} />
        ${onClose && html`<button onClick=${onClose} aria-label="Close" title="Close (Esc)">×</button>`}
      </span>
    </div>`;
}

// The props of every window, floating or docked: ``label`` (its kind, for screen readers), ``className`` (its kind's
// class: ``process-window``, ``flow-window``, ``model-window``, ``compare-window``, ``exchange-window``,
// ``members-window``, ``view-options-window``: its colour), ``head`` (see ``WindowHeader``), ``compare``, ``edit``, ``menu``, ``onKeyDown`` (``windowKeys``), the
// content as children. A floating window has more: ``target`` ({ x, y }: where it opens), ``win``: { rect, restored,
// onRect, raised } (kept by its tab, so that a window keeps its place and size when a link inside it opens another kind
// of window; ``raised``: counts the times it was asked for again, each bringing it to the front), ``width``, ``onClose``, ``onBack``, ``onDock(place)``: given when the window can dock (object windows).
function FloatingWindow({ target, win, label, className = "", head, compare, edit, width = 560, menu = [], onClose, onBack, onDock, onKeyDown, children }) {
  const box = useRef(null);
  useWindowKeys(box, onClose, onBack);
  // A window that opens takes the keyboard (arrows, Space, c: see windowKeys) and rises above the others; one kept
  // with the workspace, drawn with the page (``win.restored``), does not
  useEffect(() => {
    if (win.restored || !box.current) return;
    box.current.style.zIndex = ++windowZ;
    box.current.focus({ preventScroll: true });
  }, []);
  // Asked for again (the compare icon of a window whose compare window is open): to the front, with the keyboard
  const raised = useRef(win.raised);
  useEffect(() => {
    if (raised.current === win.raised || !box.current) return;
    raised.current = win.raised;
    box.current.style.zIndex = ++windowZ;
    box.current.focus({ preventScroll: true });
  }, [win.raised]);
  const [live, setLive] = useState(null);  // the geometry while it is dragged or resized
  const [dock, setDock] = useState(null);  // where it would dock, while it is dragged over a pane
  const w = Math.min(width, window.innerWidth - 24);
  const rect = live || win.rect || {
    left: Math.max(12, Math.min(target.x + 8, window.innerWidth - w - 12)),
    top: Math.max(12, Math.min(target.y + 8, window.innerHeight - 320)), width: w, height: null,
  };
  const left = Math.max(80 - rect.width, Math.min(rect.left, window.innerWidth - 80));
  const top = Math.max(TITLE_BAR, Math.min(rect.top, window.innerHeight - 40));  // its header stays on the page

  // mode: "move" (by the header) or the edges being dragged ("e", "nw", …)
  function begin(e, mode) {
    e.preventDefault();
    // (the press takes no focus by itself: the window takes it, so that Esc closes it)
    if (!box.current.contains(document.activeElement)) box.current.focus({ preventScroll: true });
    const at = box.current.getBoundingClientRect();
    const from = { x: e.clientX, y: e.clientY, left: at.left, top: at.top, width: at.width, height: at.height };
    let last = null;
    const move = (ev) => {
      const dx = ev.clientX - from.x, dy = ev.clientY - from.y;
      const next = { left: from.left, top: from.top, width: from.width, height: rect.height };
      if (mode === "move") {
        next.left += dx;
        next.top += dy;
      } else {
        if (mode.includes("e")) next.width = Math.max(WINDOW_MIN.width, from.width + dx);
        if (mode.includes("w")) { next.width = Math.max(WINDOW_MIN.width, from.width - dx); next.left = from.left + from.width - next.width; }
        if (mode.includes("s")) next.height = Math.max(WINDOW_MIN.height, from.height + dy);
        if (mode.includes("n")) {
          next.height = Math.max(WINDOW_MIN.height, Math.min(from.height - dy, from.top + from.height - TITLE_BAR));
          next.top = from.top + from.height - next.height;
        }
      }
      last = next;
      setLive(next);
      if (mode === "move" && onDock) setDock(dockAt(ev.clientX, ev.clientY, box.current));
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const place = last && mode === "move" && onDock ? dockAt(ev.clientX, ev.clientY, box.current) : null;
      setLive(null);
      setDock(null);
      if (place) onDock(place);
      else if (last) win.onRect(last);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return html`
    <${Fragment}>
      <div class=${`window floating-window ${className} ${live ? "moving" : ""}`} ref=${box} role="dialog" aria-label=${label}
           tabindex="-1" onKeyDown=${onKeyDown}
           style=${{ left: `${left}px`, top: `${top}px`, width: `${rect.width}px`, height: rect.height ? `${rect.height}px` : undefined,
             maxHeight: `max(160px, calc(100vh - ${top + 12}px))` }}
           onPointerDownCapture=${() => { box.current.style.zIndex = ++windowZ; win.onFocus?.(); }}
           onPointerDown=${(e) => e.button === 0 && e.target.closest(".window-header") && !e.target.closest("button, a, input, select, textarea") && begin(e, "move")}>
        <${WindowHeader} head=${head} compare=${compare} edit=${edit} menu=${menu} onBack=${onBack} onDock=${onDock} onClose=${onClose} title="Drag to move" />
        ${children}
        ${RESIZE_EDGES.map((edge) => html`<div key=${edge} class=${`window-resize ${edge}`} onPointerDown=${(e) => e.button === 0 && begin(e, edge)}></div>`)}
      </div>
      ${dock && html`<div class="window-dock" style=${{ left: `${dock.left}px`, top: `${dock.top}px`, width: `${dock.width}px`, height: `${dock.height}px` }}>
        <span>${dock.zone === "center" ? "Open as a tab here" : "Open in a new pane here"}</span></div>`}
    <//>`;
}

// A docked window: the same header and content as a floating one, filling its pane (a tab). It takes the keyboard
// when clicked (``onKeyDown``: ``windowKeys``); its frame while it is the focused window is the pane's (``PaneView``).
// The props of a floating window that a docked one has no use for (``target``, ``win``, ``onClose``, ``onBack``,
// ``onDock``, ``width``) are ignored.
function DockedWindow({ label, className = "", head, compare, edit, menu = [], onBack, onKeyDown, children }) {
  return html`
    <div class=${`window docked-window ${className}`} role="region" aria-label=${label} tabindex="-1" onKeyDown=${onKeyDown}>
      <${WindowHeader} head=${head} compare=${compare} edit=${edit} menu=${menu} onBack=${onBack} />
      ${children}
    </div>`;
}

// A window, floating or ``docked``: what an object window draws itself in, so that it is one component in both forms
function Window({ docked, ...props }) {
  return docked ? h(DockedWindow, props) : h(FloatingWindow, props);
}

// Keys inside a window that has the focus (the main view's keys do not reach it): ←/→ switch
// panel, ↑/↓ move between the rows of the panel (``[data-nav]``, focusable; each row handles
// its own Space, c, Enter and ←/→ — see ``ProcessRow`` — and ←/→ reach here only when a row
// does not use them), or scroll a panel without rows; ↑ on the first row goes back to the
// panels' tabs (``toTabs``: a docked window, its active tab; else the window itself); Space or c with no row closes it.
function windowKeys({ tabs, shown, setTab, body, onClose, exchange, toTabs }) {
  return (e) => {
    const box = e.currentTarget;
    const inTab = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter";  // for the explorer's selected process
    if (((e.ctrlKey || e.metaKey || e.altKey) && !inTab) || e.target.closest("input, textarea, select, [contenteditable]")) return;
    // A button clicked last (a panel) would also react to Space
    if (e.target !== box && e.target.matches("button")) box.focus();
    const used = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const down = e.key === "ArrowDown";
      const rows = [...box.querySelectorAll(".info-body [data-nav]")];
      used();
      if (!rows.length) { body.current?.scrollBy(0, down ? 48 : -48); return; }
      const at = rows.indexOf(document.activeElement);
      if (at === 0 && !down) { if (toTabs) toTabs(); else box.focus({ preventScroll: true }); body.current?.scrollTo(0, 0); return; }
      const next = rows[at < 0 ? (down ? 0 : rows.length - 1) : at + (down ? 1 : -1)];
      next?.focus({ preventScroll: true });
      next?.scrollIntoView({ block: "nearest" });
    } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && tabs.length > 1) {
      used();
      const next = tabs[tabs.findIndex((t) => t.id === shown) + (e.key === "ArrowRight" ? 1 : -1)];
      if (next) { box.focus(); setTab(next.id); }
    } else if (e.key === " " || (exchange && e.key === "i")) {
      used();
      onClose();
    }
  };
}

// A tool window (view options, members): a floating window of settings or of a part of a row, not of an object, so it
// does not dock. Its content scrolls between ``tools`` (a line of buttons above it) and ``footer`` (its actions).
function ToolWindow({ target, win, label, className = "", head, tools, footer, onClose, onBack, width = 620, children }) {
  return html`
    <${FloatingWindow} target=${target} win=${win} label=${label} className=${`tool-window ${className}`} width=${width} onClose=${onClose} onBack=${onBack} head=${head}>
      ${tools && html`<div class="window-toolbar">${tools}</div>`}
      <div class="info-body">${children}</div>
      ${footer && html`<div class="info-actions">${footer}</div>`}
    <//>`;
}

// The windows of a tab (process or flow): { key, target, history, rect }. Each stays open until it is closed (×, Esc).
// ``history``: the targets visited by following links inside the window (back button / Backspace). ``rect``: where it
// was dragged or resized to (null: at the click).
function useWindowStack() {
  const [floating, setFloating] = useState([]);
  const update = (key, change) => setFloating((ps) => ps.map((p) => (p.key === key ? { ...p, ...change(p) } : p)));
  const open = (target) => setFloating((ps) => [...ps, { key: newId("i"), target, history: [], rect: null }]);
  const close = (key) => setFloating((ps) => ps.filter((p) => p.key !== key));
  const follow = (key, next) => update(key, (p) => ({ history: [...p.history, p.target], target: { ...next, x: p.target.x, y: p.target.y } }));
  const back = (p) => (p.history.length ? () => update(p.key, (q) => ({ target: q.history[q.history.length - 1], history: q.history.slice(0, -1) })) : null);
  const win = (p) => ({ rect: p.rect, onRect: (rect) => update(p.key, () => ({ rect })) });
  // Only the windows ``live(p)`` (the others are closed)
  const keep = (live) => setFloating((ps) => (ps.every(live) ? ps : ps.filter(live)));
  return { floating, update, open, close, follow, back, win, keep };
}
