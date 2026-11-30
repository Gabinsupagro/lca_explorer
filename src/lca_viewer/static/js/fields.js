// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The fields a database records, whatever they are, nested as stored: `FieldRows` (rows of a table), `TextTree` (texts under headings), `AddField`.
import { Fragment } from "preact";
import { useState } from "preact/hooks";
import { html } from "./html.js";
import { Field } from "./edit.js";
import { Chevron } from "./icons.js";
import { Markdown, MarkdownField } from "./markdown.js";
import { SuggestField } from "./suggest.js";

export {
  AddField, fieldLabel, FieldRows, isText, TextTree
};

// Nothing here knows the fields of a database: a field is shown by its stored name, as a row, or as a text when it is
// long, with what it holds nested under it.
const fieldLabel = (key) => String(key).replace(/_/g, " ");
const LONG = 100;  // characters from which a text is read as one, not as a value
const FOLDED = 8;  // parts from which a nested field starts folded
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isScalar = (v) => v === null || typeof v !== "object";
const isLong = (v) => typeof v === "string" && (v.includes("\n") || v.length > LONG);
// Only texts, however nested
const onlyTexts = (v) => typeof v === "string" || (isObject(v) && Object.values(v).every(onlyTexts));
// A text to read: long or of several lines, alone or among texts nested by name
const isText = (v) => isLong(v) || (isObject(v) && onlyTexts(v) && Object.values(v).some(isText));
// (name, value) pairs, as classifications are
const isPairs = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === "string" && isScalar(x[1]));
const isList = (v) => Array.isArray(v) && v.every(isScalar);
// An amount with its unit and comment, as properties are: one row
const isQuantity = (v) => isObject(v) && "amount" in v && Object.entries(v).every(([k, x]) => ["amount", "unit", "comment"].includes(k) && isScalar(x));
const shown = (v) => (v === null || v === undefined || v === "" ? "–" : typeof v === "number" && !Number.isInteger(v) ? String(Number(v.toPrecision(6))) : String(v));
const differs = (a, b) => JSON.stringify(a ?? "") !== JSON.stringify(b ?? "");

// A list of values typed in one line, separated by ;
function ListField({ value, onValue, label }) {
  const split = (text) => text.split(";").map((s) => s.trim()).filter(Boolean);
  const [typed, setTyped] = useState(null);
  const same = typed !== null && !differs(split(typed), value.map(String));
  return html`<${Field} value=${same ? typed : value.join("; ")} label=${label} placeholder="separated by ;"
    onValue=${(text) => { setTyped(text); onValue(split(text)); }} />`;
}

// The rows of one field: ``value`` (``was``: what the project holds), ``set(value)`` while ``editing``; ``suggested``:
// the values the project uses of it (of its pairs: by their name)
function Row({ label, value, was, editing, set, suggested, depth, added }) {
  const [open, setOpen] = useState(null);
  const mark = editing && was !== undefined && differs(value, was) ? "changed" : editing && added ? "added" : "";
  const head = (extra) => html`<th style=${depth ? { paddingLeft: `${depth * 14}px` } : null}>${extra ?? fieldLabel(label)}</th>`;
  const input = (v, onValue, name, items) => (items?.length && !isLong(v)
    ? html`<${SuggestField} value=${v ?? ""} label=${name} onValue=${onValue} items=${items.map(([text]) => ({ text }))} />`
    : html`<${Field} multiline=${isLong(v)} value=${v ?? ""} label=${name} onValue=${onValue} />`);
  if (isScalar(value)) {
    return html`<tr class=${mark}>${head()}<td>${editing ? input(value, set, String(label), suggested?.values) : shown(value)}</td></tr>`;
  }
  if (isQuantity(value)) {
    const part = (key, v) => set({ ...value, [key]: v });
    return html`<tr class=${mark}>${head()}<td>${!editing
      ? html`${shown(value.amount)} ${value.unit ?? ""} ${value.comment && html`<span class="muted">· ${value.comment}</span>`}`
      : html`<span class="property-fields">
          <${Field} className="short" value=${value.amount ?? ""} label=${String(label)} onValue=${(v) => part("amount", v)} />
          <${Field} className="short" value=${value.unit ?? ""} label=${`Unit of ${label}`} placeholder="unit" onValue=${(v) => part("unit", v)} />
          <${Field} value=${value.comment ?? ""} label=${`Comment on ${label}`} placeholder="comment" onValue=${(v) => part("comment", v)} /></span>`}</td></tr>`;
  }
  const pairs = isPairs(value);
  if (!pairs && isList(value)) {
    return html`<tr class=${mark}>${head()}<td>${editing ? html`<${ListField} value=${value} label=${String(label)} onValue=${set} />` : value.map(shown).join("; ") || "–"}</td></tr>`;
  }
  // nested: a row for the field, its parts under it
  const parts = Array.isArray(value) ? value.map((v, i) => [i, v]) : Object.entries(value);
  const unfolded = open ?? parts.length <= FOLDED;
  const setPart = (key, v) => set(Array.isArray(value) ? value.map((x, i) => (i === key ? v : x)) : { ...value, [key]: v });
  return html`<${Fragment}>
    <tr class=${`nest ${unfolded ? "" : mark}`}>${head(html`<button type="button" class="nest-fold" aria-expanded=${unfolded} onClick=${() => setOpen(!unfolded)}>
        ${fieldLabel(label)} <${Chevron} open=${unfolded} /></button>`)}
      <td>${!unfolded ? html`<span class="muted">${parts.length}</span>`
        : editing && pairs ? html`<button type="button" class="link" onClick=${() => set([...value, ["", ""]])}>+ ${fieldLabel(label)}</button>` : ""}</td></tr>
    ${unfolded && parts.map(([key, v]) => {
      if (!pairs) {
        return html`<${Row} key=${key} label=${Array.isArray(value) ? `${key + 1}` : key} value=${v} was=${isObject(was) || Array.isArray(was) ? was[key] : undefined}
          editing=${editing} set=${(next) => setPart(key, next)} depth=${depth + 1} added=${added} />`;
      }
      const [name, of] = v;
      const fresh = !Array.isArray(was) || key >= was.length;  // added here: its name is typed too
      return html`<tr key=${key} class=${editing && Array.isArray(was) && differs(v, was[key]) ? "changed" : ""}>
        <th style=${{ paddingLeft: `${(depth + 1) * 14}px` }}>${editing && fresh
          ? input(name, (next) => setPart(key, [next, of]), `Name in ${label}`, Object.keys(suggested?.pairs || {}).map((n) => [n])) : name}</th>
        <td>${editing ? input(of, (next) => setPart(key, [name, next]), name || String(label), suggested?.pairs?.[name]) : shown(of)}</td></tr>`;
    })}
  <//>`;
}
// The rows of the fields ``entries`` ([name, value]) in a table. ``was``: the fields the project holds; ``set(name,
// value)`` while ``editing``; ``values``: the project's (``useProjectValues``), suggested
function FieldRows({ entries, was, editing, set, values }) {
  return entries.map(([key, value]) => html`<${Row} key=${key} label=${key} value=${value} was=${was?.[key]} added=${!!was && !(key in was)}
    editing=${editing} set=${(next) => set(key, next)} depth=${0}
    suggested=${{ values: values?.values?.[key], pairs: values?.pairs?.[key] }} />`);
}

// A text under its name, rendered as Markdown (typed in place while ``editing``); texts nested by name: headings
// inside headings. ``level``: how deep (0: no heading, the text of the section itself)
function TextTree({ label, value, was, editing, set, level = 1 }) {
  const mark = editing && was !== undefined && differs(value, was) && !isObject(value) ? "changed" : "";
  return html`<div class=${`text-tree ${level > 1 ? "nested" : ""}`}>
    ${level > 0 && html`<h5>${fieldLabel(label)}</h5>`}
    ${isObject(value)
      ? Object.entries(value).map(([key, v]) => html`<${TextTree} key=${key} label=${key} value=${v} was=${isObject(was) ? was[key] : undefined}
          editing=${editing} set=${(next) => set({ ...value, [key]: next })} level=${level + 1} />`)
      : html`<div class=${mark}>${editing
          ? html`<${MarkdownField} value=${value === null || value === undefined ? "" : String(value)} label=${fieldLabel(label)} onValue=${set} />`
          : html`<${Markdown} text=${value} />`}</div>`}
  </div>`;
}

// One more field: its name typed (those the project uses suggested), then Add. ``taken``: names it cannot take
function AddField({ label, names, taken, onAdd }) {
  const [name, setName] = useState(null);
  const typed = (name || "").trim();
  const used = typed && taken.includes(typed.toLowerCase());
  const add = () => { if (typed && !used) { onAdd(typed); setName(null); } };
  if (name === null) return html`<button type="button" class="link add-field" onClick=${() => setName("")}>${label}</button>`;
  return html`<span class="add-field">
    <${SuggestField} value=${name} label="Name of the new field" placeholder="Name of the field" onValue=${setName} onEnter=${add}
      items=${(names || []).filter((n) => !taken.includes(n.toLowerCase())).map((text) => ({ text }))}
      inputRef=${(el) => { if (el && !el.dataset.started) { el.dataset.started = "1"; el.focus({ preventScroll: true }); } }} />
    <button type="button" disabled=${!typed || used} onClick=${add}>Add</button>
    <button type="button" class="link" onClick=${() => setName(null)}>cancel</button>
    ${used && html`<span class="muted small">There is already such a field.</span>`}</span>`;
}
