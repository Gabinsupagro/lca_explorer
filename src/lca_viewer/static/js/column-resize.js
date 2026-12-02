// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Resizing the columns of a table: drag the edge of a header, a double-click on it gives the widths back. The widths are
// the DOM's alone (no state), applied again after each render.
import { loadPreference, savePreference } from "./prefs.js";

export {
  resizable
};

const EDGE = 5;  // px each side of a border that take it
const MIN = 32;

// The header cells of a table with one header row and no cell over several columns; else none (not resized)
function headers(table) {
  const head = table.tHead;
  if (!head || head.rows.length !== 1) return [];
  const cells = [...head.rows[0].cells];
  return cells.some((c) => c.colSpan > 1) ? [] : cells;
}
// What a column is kept under: its ``data-col``, else its header's words (without a sort's arrow and rank)
const nameOf = (th) => th.dataset.col || th.textContent.replace(/[↓↑].*$/, "").replace(/ of .*$/, "").trim() || `#${th.cellIndex}`;
const fixed = (th) => th.classList.contains("mark-cell");  // the marks keep their width

// An inline style of ours, over the page's own, which ``restore`` gives back
function put(el, prop, value) {
  el.ours ||= {};
  const kept = el.ours[prop];
  if (!kept || el.style[prop] !== kept.set) el.ours[prop] = { was: el.style[prop] };
  el.style[prop] = value;
  el.ours[prop].set = el.style[prop];
}
function restore(el) {
  Object.entries(el.ours || {}).forEach(([prop, { was }]) => { el.style[prop] = was; });
  el.ours = null;
}

function apply(table) {
  const cells = headers(table);
  const widths = table.widths || {};
  const cols = [...table.querySelectorAll(":scope > colgroup > col")];
  const targets = cells.map((th) => cols[th.cellIndex] || th);
  if (!cells.some((th) => widths[nameOf(th)])) {
    [table, ...targets].forEach(restore);
    table.classList.remove("resized");
    return;
  }
  let total = 0;
  cells.forEach((th, i) => {
    const own = targets[i].ours?.width ? targets[i].ours.width.was : targets[i].style.width;
    const width = (!fixed(th) && widths[nameOf(th)]) || parseFloat(own) || (fixed(th) ? 26 : i === 0 ? 180 : 110);
    put(targets[i], "width", `${width}px`);
    total += width;
  });
  put(table, "tableLayout", "fixed");
  put(table, "width", `${total}px`);
  put(table, "minWidth", `${total}px`);
  put(table, "maxWidth", "none");
  table.classList.add("resized");
}

// The column whose right border is under the pointer
function edgeAt(table, e) {
  const cells = headers(table);
  for (let i = 0; i < cells.length; i++) {
    const box = cells[i].getBoundingClientRect();
    if (e.clientY < box.top || e.clientY > box.bottom || fixed(cells[i])) continue;
    if (Math.abs(e.clientX - box.right) <= EDGE) return cells[i];
  }
  return null;
}

function listen(table, keep) {
  const head = table.tHead;
  let dragging = false, dragged = false;
  head.addEventListener("pointermove", (e) => { if (!dragging) head.classList.toggle("col-edge", !!edgeAt(table, e)); });
  head.addEventListener("pointerleave", () => { if (!dragging) head.classList.remove("col-edge"); });
  head.addEventListener("pointerdown", (e) => {
    dragged = false;
    const th = e.button === 0 && edgeAt(table, e);
    if (!th) return;
    e.preventDefault(); e.stopPropagation();
    dragging = dragged = true;
    // every column at the width it has now, so that only the one dragged changes
    const widths = { ...(table.widths || {}) };
    headers(table).forEach((c) => { if (!fixed(c)) widths[nameOf(c)] = Math.round(c.getBoundingClientRect().width); });
    const name = nameOf(th), start = widths[name], from = e.clientX;
    const move = (m) => { table.widths = { ...widths, [name]: Math.max(MIN, Math.round(start + m.clientX - from)) }; apply(table); };
    const up = () => {
      dragging = false;
      head.classList.remove("col-edge");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      keep(table.widths);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, true);
  // the click that ends a drag does not sort; a double-click on an edge: the widths of the page again
  head.addEventListener("click", (e) => { if (dragged || edgeAt(table, e)) { e.stopPropagation(); dragged = false; } }, true);
  head.addEventListener("dblclick", (e) => {
    if (!edgeAt(table, e)) return;
    e.stopPropagation();
    table.widths = {};
    keep(table.widths);
    apply(table);
  }, true);
}

// The ``ref`` of a table whose columns can be resized: ``ref=${resizable(key)}``. ``key``: where the browser keeps the
// widths (none: kept while the table is drawn). A new function each render, so that Preact calls it after each.
function resizable(key) {
  const store = key && `widths.${key}`;
  const keep = (widths) => { if (store) savePreference(store, JSON.stringify(widths)); };
  return (table) => {
    if (!table?.tHead) return;
    if (table.listening !== table.tHead) {
      table.listening = table.tHead;
      listen(table, keep);
    }
    if (table.store !== store || !table.widths) {
      table.store = store;
      try { table.widths = (store && JSON.parse(loadPreference(store, "null"))) || {}; } catch { table.widths = {}; }
    }
    apply(table);
  };
}
