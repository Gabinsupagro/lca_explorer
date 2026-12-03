// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Menus (glossary U7): `MenuList`, `MenuButton`, `ContextMenu`, `MenuSelect`, `ExportMenu`.
import { h } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { cssVar } from "./colors.js";
import { DownloadIcon } from "./icons.js";

export {
  ContextMenu, ExportMenu, MenuButton, MenuSelect, useContextMenu
};

// The export menu of a chart or a list, one icon: the chart as a PNG (legend included) and the table as a CSV file.
// ``chart``: a ref to the chart drawn (``Chart``'s ``exportRef``), or a function that draws the image (its options to
// ``getDataURL``) and returns it, for a chart not on the page (the tree's); ``csv``: the function that saves the table
function ExportMenu({ chart, csv, name = "chart" }) {
  const image = (opts) => (typeof chart === "function" ? chart(opts) : chart?.current?.getDataURL(opts));
  const items = [
    ...(chart ? [{ key: "png", label: "Chart as PNG", title: "The chart as an image, with its legend", run: () => {
      const url = image({ type: "png", pixelRatio: 2, backgroundColor: cssVar("--panel") });
      if (!url) return;
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name}.png`;
      a.click();
    } }] : []),
    ...(csv ? [{ key: "csv", label: "Table as CSV", title: "The table as a file", run: csv }] : []),
  ];
  return html`<${MenuButton} label=${html`<${DownloadIcon} />`} className="icon-plain export-menu" title="Export" menuLabel="Export" items=${items} />`;
}
// ---------------------------------------------------------------- menus
// The one menu: a list of actions that opens from a button (``MenuButton``: ▾, ⋯) or at the pointer (``ContextMenu``: a
// right-click). Items: { label, run, title, hint, disabled, danger, checked, keep }, { separator: true }, { heading }.
// ``checked`` (true or false) draws a tick or none: a choice or a toggle; ``keep``: the menu stays open after it (toggles);
// ``hint``: a grey note at the right. ↑ ↓ Home End move through the items, Enter or Space runs one, Esc or a press
// elsewhere closes it (the focus goes back to where it was).
const MENU_EDGE = 8;  // px kept between a menu and the edge of the page
function MenuList({ items, anchor, align = "end", label, owner, onClose }) {
  const box = useRef(null);
  const back = useRef(document.activeElement);
  const [place, setPlace] = useState(null);
  const close = (refocus) => { onClose(); if (refocus) back.current?.focus?.({ preventScroll: true }); };
  // Under its anchor (a button: its right edge, the pointer: at it), above it when there is no room below, inside the page
  useLayoutEffect(() => {
    const { width: w, height: h } = box.current.getBoundingClientRect();
    const gap = anchor.bottom > anchor.top ? 4 : 0;
    let left = align === "end" ? anchor.right - w : anchor.left;
    if (left + w > window.innerWidth - MENU_EDGE) left = align === "end" ? window.innerWidth - MENU_EDGE - w : anchor.left - w;
    let top = anchor.bottom + gap;
    if (top + h > window.innerHeight - MENU_EDGE) top = anchor.top - gap - h >= MENU_EDGE ? anchor.top - gap - h : window.innerHeight - MENU_EDGE - h;
    setPlace({ left: Math.max(MENU_EDGE, left), top: Math.max(MENU_EDGE, top) });
  }, []);
  // The first item takes the focus once the menu shows (a hidden one cannot)
  useEffect(() => { if (place) box.current.querySelector("[role^=menuitem]:not(:disabled)")?.focus({ preventScroll: true }); }, [!!place]);
  // A press elsewhere closes it; Esc closes it wherever the focus is, and goes no further (not to the dialog or window under it)
  useEffect(() => {
    const away = (e) => !box.current?.contains(e.target) && !owner?.current?.contains(e.target) && close(false);
    const esc = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); } };
    document.addEventListener("mousedown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away, true); document.removeEventListener("keydown", esc, true); };
  }, []);
  const keys = (e) => {
    const all = [...box.current.querySelectorAll("[role^=menuitem]:not(:disabled)")];
    const at = all.indexOf(document.activeElement);
    const go = (i) => { e.preventDefault(); all[(i + all.length) % all.length]?.focus({ preventScroll: true }); };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at < 0 ? all.length - 1 : at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(all.length - 1);
    else if (e.key === "Tab") close(false);
    else return;
    e.stopPropagation();
  };
  const checks = items.some((it) => it.checked !== undefined);
  return html`
    <div class="menu" role="menu" aria-label=${label} ref=${box} onKeyDown=${keys} onMouseDown=${(e) => e.stopPropagation()}
      style=${place ? { left: `${place.left}px`, top: `${place.top}px` } : { left: 0, top: 0, visibility: "hidden" }}>
      ${items.map((it, i) => (it.separator ? html`<div key=${`s${i}`} class="menu-separator" role="separator"></div>`
        : it.heading ? html`<div key=${`h${i}`} class="menu-heading" role="presentation">${it.heading}</div>`
        : html`<button key=${it.key ?? (typeof it.label === "string" ? it.label : i)} role=${it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked=${it.checked === undefined ? undefined : String(!!it.checked)} class=${it.danger ? "danger" : ""} disabled=${it.disabled} title=${it.title}
            onClick=${() => { if (!it.keep) close(true); it.run(anchor); }}>
            ${checks && html`<span class="menu-check" aria-hidden="true">${it.checked ? "✓" : ""}</span>`}
            <span class="menu-label">${it.label}</span>${it.hint !== undefined && html`<span class="menu-hint">${it.hint}</span>`}
          </button>`))}
    </div>`;
}
// A button that opens a menu under it (↓ on the button opens it too). ``ariaLabel``: what a reader says of the button
// (its ``title`` by default)
function MenuButton({ items, label = "⋯", title = "Actions of this window", className = "menu-btn", disabled, ariaLabel, menuLabel }) {
  const [at, setAt] = useState(null);
  const box = useRef(null);
  const toggle = (e) => {
    if (at) { setAt(null); return; }
    const r = e.currentTarget.getBoundingClientRect();
    setAt({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  };
  return html`
    <span class="menu-button" ref=${box}>
      <button class=${className} disabled=${disabled} onClick=${toggle} aria-haspopup="menu" aria-label=${ariaLabel ?? title} aria-expanded=${!!at} title=${title}
        onKeyDown=${(e) => { if (e.key === "ArrowDown" && !at) { e.preventDefault(); e.stopPropagation(); toggle(e); } }}>${label}</button>
      ${at && html`<${MenuList} items=${typeof items === "function" ? items() : items} anchor=${at} label=${menuLabel ?? ariaLabel ?? title} owner=${box} onClose=${() => setAt(null)} />`}
    </span>`;
}
// The menu at the pointer (a right-click): ``at`` { x, y }; an item's ``run`` is given ``at``
function ContextMenu({ at, items, label = "Actions", onClose }) {
  return html`<${MenuList} items=${items} anchor=${{ left: at.x, right: at.x, top: at.y, bottom: at.y }} align="start" label=${label} onClose=${onClose} />`;
}
// A right-click menu: ``open(e, items)``, and the ``element`` to draw
function useContextMenu() {
  const [menu, setMenu] = useState(null);
  const open = (e, items) => { e.preventDefault(); e.stopPropagation?.(); setMenu({ x: e.clientX, y: e.clientY, items }); };
  const element = menu && html`<${ContextMenu} at=${menu} items=${menu.items.map((it) => ({ ...it, run: () => it.run(menu) }))} onClose=${() => setMenu(null)} />`;
  return { open, element };
}
// A menu that chooses one value (a native list stays only inside forms): its button shows the value chosen, the menu
// ticks it. ``options``: { value, label, title, hint, disabled }; ``extra``: items after them (a separator, "Add…")
function MenuSelect({ value, options, onChange, label, title, className = "", placeholder = "Choose…", extra = [], display }) {
  const current = options.find((o) => o.value === value);
  const shown = display ?? current?.label ?? placeholder;
  return html`<${MenuButton} className=${`menu-select ${className}`} title=${title ?? label} ariaLabel=${`${label}: ${typeof shown === "string" ? shown : current?.value ?? ""}`}
    menuLabel=${label} label=${html`<span class="menu-select-value">${shown}</span><span class="menu-caret" aria-hidden="true">▾</span>`}
    items=${[...options.map((o) => ({ key: o.value, label: o.label, title: o.title, hint: o.hint, checked: o.value === value,
      disabled: o.disabled, run: () => { if (o.value !== value) onChange(o.value); } })), ...extra]} />`;
}
