// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Fields that suggest the values a project already uses, new ones typed as well: `SuggestField`, `UnitField`, `LocationField`, `useProjectValues`.
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { serverRequest } from "./api.js";
import { quantityOf, unit } from "./format.js";
import { BodyPortal } from "./overlays.js";
import { EditorContext } from "./state.js";

export {
  LocationField, SuggestField, UnitField, useProjectValues
};

// ---------------------------------------------------------------- the values of the project
const answers = new Map();  // "folder\nproject\napplied" -> the promise of its values
// The units, locations and values of the fields of the project open (``/api/brightway/values``); null
// until they are read (a field then takes any text, with no suggestion but the common units)
function useProjectValues() {
  const ctx = useContext(EditorContext);
  const key = ctx?.origin ? `${ctx.origin.folder}\n${ctx.origin.project}\n${ctx.applied}` : null;
  const [found, setFound] = useState({});
  useEffect(() => {
    if (!key) return;
    let live = true;
    if (!answers.has(key)) {
      const asked = serverRequest(`/api/brightway/values?folder=${encodeURIComponent(ctx.origin.folder)}&project=${encodeURIComponent(ctx.origin.project)}`);
      asked.catch(() => answers.delete(key));
      answers.set(key, asked);
    }
    answers.get(key).then((values) => live && setFound({ key, values })).catch(() => {});
    return () => { live = false; };
  }, [key]);
  return found.key === key ? found.values : null;
}

// ---------------------------------------------------------------- a field with suggestions
const SHOWN = 100;
// A text typed in place, with the values to choose from under it: all of them when it takes the focus, then those
// holding what is typed (↑/↓, Enter; Esc closes them). Any other text can be typed. ``value``: the text shown;
// ``items``: [{ text, hint?, group? }] in the order shown, those of a ``group`` together under its name.
function SuggestField({ value, items, onValue, label, className = "", placeholder, inputRef, onEnter }) {
  const [at, setAt] = useState(null);  // where the list is open (the rectangle of the field)
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);
  const list = useRef(null);
  const words = typed ? String(value ?? "").toLowerCase().split(/\s+/).filter(Boolean) : [];
  const matching = (items || []).filter((i) => words.every((w) => `${i.text} ${i.hint || ""}`.toLowerCase().includes(w)));
  // those starting with what is typed first (a location by its code), unless they are listed by groups
  const starts = (i) => i.text.toLowerCase().startsWith(words.join(" "));
  const found = (words.length && !matching[0]?.group ? [...matching.filter(starts), ...matching.filter((i) => !starts(i))] : matching).slice(0, SHOWN);
  const open = !!at && found.length > 0;
  const show = (el) => setAt(el.getBoundingClientRect());
  const close = () => { setAt(null); setTyped(false); setActive(-1); };
  const choose = (item) => { onValue(item.text); close(); };
  useEffect(() => {
    if (!open) return;
    const move = (e) => { if (!e.target.closest?.(".suggest-list")) close(); };  // the field moved away from its list
    window.addEventListener("scroll", move, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", move, true); window.removeEventListener("resize", close); };
  }, [open]);
  function keys(e) {
    e.stopPropagation();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) { show(e.target); return; }
      const next = Math.max(0, Math.min(found.length - 1, active + (e.key === "ArrowDown" ? 1 : -1)));
      setActive(next);
      list.current?.querySelector(`[data-at="${next}"]`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && open && found[active]) { e.preventDefault(); choose(found[active]); }
    else if (e.key === "Enter" && onEnter) { e.preventDefault(); close(); onEnter(); }
    else if (e.key === "Escape") { if (open) close(); else e.target.blur(); }
  }
  const below = at && window.innerHeight - at.bottom;
  const up = at && below < 220 && at.top > below;
  const width = at && Math.min(Math.max(at.width, 240), window.innerWidth - 16);
  return html`<input class=${`field ${className} ${open ? "suggest-open" : ""}`} ref=${inputRef} value=${value ?? ""} aria-label=${label}
      placeholder=${placeholder} role="combobox" aria-expanded=${open} autocomplete="off"
      onFocus=${(e) => { e.target.select(); show(e.target); }} onBlur=${close}
      onInput=${(e) => { setTyped(true); setActive(-1); show(e.target); onValue(e.target.value); }}
      onClick=${(e) => { e.stopPropagation(); if (!at) show(e.target); }} onDblClick=${(e) => e.stopPropagation()}
      onMouseDown=${(e) => e.stopPropagation()} onContextMenu=${(e) => e.stopPropagation()} onKeyDown=${keys} />
    ${open && html`<${BodyPortal}>
      <div class="suggest-list" ref=${list} role="listbox" aria-label=${`Suggestions: ${label}`}
        style=${{ left: `${Math.max(8, Math.min(at.left, window.innerWidth - width - 8))}px`, width: `${width}px`,
          ...(up ? { bottom: `${window.innerHeight - at.top + 2}px`, maxHeight: `${Math.min(320, at.top - 12)}px` }
            : { top: `${at.bottom + 2}px`, maxHeight: `${Math.min(320, below - 12)}px` }) }}
        onMouseDown=${(e) => e.preventDefault()}>
        ${found.map((item, i) => html`
          ${item.group && item.group !== found[i - 1]?.group && html`<div class="suggest-group">${item.group}</div>`}
          <div key=${`${item.group || ""}/${item.text}`} data-at=${i} role="option" aria-selected=${i === active} class=${`suggest-item ${i === active ? "active" : ""}`}
            onMouseEnter=${() => setActive(i)} onClick=${() => choose(item)}><b>${item.text}</b>${item.hint && html` <span class="muted">${item.hint}</span>`}</div>`)}
      </div>
    <//>`}`;
}

// ---------------------------------------------------------------- units
const COMMON_UNITS = ["kilogram", "cubic meter", "litre", "megajoule", "kilowatt hour", "square meter", "hectare",
  "square meter-year", "meter", "kilometer", "hour", "ton kilometer", "person kilometer", "kilogram day", "unit"];
const DIMENSIONS = ["Mass", "Volume", "Energy", "Area", "Land occupation", "Length", "Time", "Transport", "Items"];
// The units to choose from, by what they measure: [{ name: as stored, text: its short form, group }]. Those of the
// project first in each group (the most used first), then the common ones it does not use.
function unitChoices(values) {
  const seen = new Set();
  const all = [...(values?.units || []).map(([name]) => name), ...COMMON_UNITS].filter((name) => {
    const key = String(unit(name)).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const choices = all.map((name) => ({ name, text: String(unit(name)), group: quantityOf(name) || "Other" }));
  const rank = (g) => (g === "Other" ? 99 : DIMENSIONS.includes(g) ? DIMENSIONS.indexOf(g) : 50);
  return choices.sort((a, b) => rank(a.group) - rank(b.group) || a.group.localeCompare(b.group));
}
// A unit typed in place, by its short form (kg), the choices grouped by what they measure. ``value``: the unit as it
// is stored (kilogram); ``onValue``: the stored name of the one typed, or the text itself for a new one
function UnitField({ value, onValue, label = "Unit", className = "" }) {
  const values = useProjectValues();
  const choices = unitChoices(values);
  const stored = (text) => (choices.find((c) => c.text === text) || choices.find((c) => c.name.toLowerCase() === text.toLowerCase()))?.name ?? text;
  const items = choices.map((c) => ({ text: c.text, hint: c.name !== c.text ? c.name : "", group: c.group }));
  return html`<${SuggestField} value=${unit(value) ?? ""} items=${items} label=${label} className=${className} onValue=${(text) => onValue(stored(text))} />`;
}

// ---------------------------------------------------------------- locations
// A location typed in place: the codes the project uses, each with its name
function LocationField({ value, onValue, label = "Location", className = "", placeholder }) {
  const values = useProjectValues();
  const items = (values?.locations || []).map(([code, , name]) => ({ text: code, hint: name && name !== code ? name : "" }));
  return html`<${SuggestField} value=${value} items=${items} label=${label} className=${className} placeholder=${placeholder} onValue=${onValue} />`;
}
