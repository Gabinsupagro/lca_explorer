// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Conditions on fields (the search's filters, rules, list filters): fields, operators, `QueryBuilder`, `newCondition`, `toPredicate`, `describePredicate`, a query as text (`parseQuery`, `writeQuery`), the field help.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { request } from "./api.js";
import { unit } from "./format.js";
import { pick } from "./rows.js";
import { BodyPortal } from "./overlays.js";

export {
  CLASSIFICATION, Condition, describePredicate, emptyQuery, fieldLabel, FLOW_FIELD_LABELS, newCondition, NUMBER_OPS, OPS, parseQuery,
  QueryBuilder, toPredicate, usesExchange, writeQuery
};

function describePredicate(p) {
  if (!p) return "";
  // a group inside a group keeps its brackets: "a or (b and c)"
  const inner = (q) => ((q.all || q.any)?.length > 1 ? `(${describePredicate(q)})` : describePredicate(q));
  if (p.all) return p.all.map(inner).join(" and ");
  if (p.any) return p.any.map(inner).join(" or ");
  if (p.not) return `not (${describePredicate(p.not)})`;
  if (p.products) return `${p.products.length} selected processes`;
  if (p.flows) return `${p.flows.length} selected flows`;
  const value = Array.isArray(p.value) ? p.value.join(", ") : p.value;
  if (NUMBER_FIELDS.has(p.field)) return `${p.field} ${(NUMBER_OPS.find(([op]) => op === p.op) || [, p.op])[1]} ${value}`;
  return `${p.field} ${p.op} "${value}"`;
}
// ---------------------------------------------------------------- a query as text
// What the builder cannot say (a group inside another, *not*) is typed: conditions ``field operator value`` combined with
// ``and``, ``or`` (``and`` binds first), ``not`` and brackets. The fields and operators are those of ``query.py``; a value
// in quotes takes any character (a quote is doubled, a backslash is itself: regular expressions are typed as they are);
// ``in`` takes a list: ``location in ("FR", "DE")``.
const SYMBOLS = { "<": "lt", "<=": "le", "≤": "le", ">": "gt", ">=": "ge", "≥": "ge", "=": "eq", "!=": "ne", "≠": "ne" };

// The predicate ``text`` says, on ``fields`` (and any classification): { predicate } (null: no text), or { error }
function parseQuery(text, fields) {
  const tokens = [];
  const pattern = /\s*(?:"((?:[^"]|"")*)"|(<=|>=|!=|[(),<>=≤≥≠])|([^\s"(),<>=!≤≥≠]+))/y;
  for (const end = text.trimEnd().length; pattern.lastIndex < end;) {
    const at = pattern.lastIndex;
    const m = pattern.exec(text);
    if (!m) {
      const rest = text.slice(at).trim();
      return { error: rest.startsWith('"') ? "A quote is not closed" : `Not understood: ${rest.slice(0, 20)}` };
    }
    tokens.push(m[1] !== undefined ? { text: m[1].replace(/""/g, '"'), quoted: true } : { text: m[2] || m[3] });
  }
  if (!tokens.length) return { predicate: null };
  let i = 0;
  const bare = () => (tokens[i] && !tokens[i].quoted ? tokens[i].text : null);
  const take = (word) => bare()?.toLowerCase() === word && ++i > 0;
  const fail = (expected) => { throw new Error(`Expected ${expected} ${i ? `after ${tokens[i - 1].text}` : "at the start"}`); };
  const value = () => {
    if (!tokens[i] || ["(", ")", ","].includes(bare())) fail("a value");
    return tokens[i++].text;
  };
  const chain = (word, key, item) => {
    const parts = [item()];
    while (take(word)) parts.push(item());
    return parts.length === 1 ? parts[0] : { [key]: parts };
  };
  const either = () => chain("or", "any", both);
  const both = () => chain("and", "all", single);
  const single = () => {
    if (take("not")) return { not: single() };
    if (take("(")) {
      const p = either();
      if (!take(")")) fail('")"');
      return p;
    }
    const field = value();
    if (!fields.includes(field) && !field.startsWith(CLASSIFICATION)) throw new Error(`Unknown field: ${field}`);
    const typed = bare()?.toLowerCase(), op = SYMBOLS[typed] || typed;
    const ops = opsOf(field).map(([o]) => o);
    if (!ops.includes(op)) fail(`an operator (${ops.join(", ")})`);
    i++;
    if (op === "in") {
      if (!take("(")) fail('"("');
      const list = [value()];
      while (take(",")) list.push(value());
      if (!take(")")) fail('")"');
      return { field, op, value: list };
    }
    const typedValue = value();
    if (!NUMBER_FIELDS.has(field)) return { field, op, value: typedValue };
    const number = Number(typedValue);
    if (!typedValue.trim() || Number.isNaN(number)) throw new Error(`${field}: ${typedValue} is not a number`);
    return { field, op, value: number };
  };
  try {
    const predicate = either();
    if (i < tokens.length) fail('"and" or "or"');
    return { predicate };
  } catch (e) {
    return { error: e.message };
  }
}

// A predicate as the text ``parseQuery`` reads, the parts of the whole on a line each; null where it has no text
// (selected rows, an empty group or list)
function writeQuery(predicate, joint = "\n") {
  const quoted = (v) => `"${String(v).replace(/"/g, '""')}"`;
  // a group of one is its only part
  const bared = (p) => ((p?.all || p?.any)?.length === 1 ? bared((p.all || p.any)[0]) : p);
  const p = bared(predicate);
  if (p?.field) {
    if (p.op === "in" && ![].concat(p.value).length) return null;
    const field = /^[\w.]+$/.test(p.field) ? p.field : quoted(p.field);
    const value = p.op === "in" ? `(${[].concat(p.value).map(quoted).join(", ")})` : NUMBER_FIELDS.has(p.field) ? String(p.value) : quoted(p.value);
    return `${field} ${p.op} ${value}`;
  }
  if (p?.not) {
    const text = writeQuery(p.not, " ");
    return text && `not (${text})`;
  }
  const parts = (p?.all || p?.any || []).map((q) => {
    const text = writeQuery(q, " ");
    return text && ((bared(q).all || bared(q).any) ? `(${text})` : text);
  });
  return parts.length && parts.every(Boolean) ? parts.join(`${joint}${p.all ? "and" : "or"} `) : null;
}

// ---------------------------------------------------------------- shared query builder
// Used both by the process search and by the grouping rules, so filters read the same everywhere.
const OPS = [["contains", "contains"], ["eq", "is"], ["ne", "is not"], ["in", "is one of"], ["startswith", "starts with"], ["regex", "matches regex"]];
// The operators of a number (the amount of an exchange)
const NUMBER_OPS = [["lt", "<"], ["le", "≤"], ["gt", ">"], ["ge", "≥"], ["eq", "="], ["ne", "≠"]];
const NUMBER_FIELDS = new Set(["exchange_amount"]);
const opsOf = (field) => (NUMBER_FIELDS.has(field) ? NUMBER_OPS : OPS);
// The fields of the exchange that brings a row in (rules of the tree only): its type (technosphere, avoided product, waste;
// resource, emission for a flow) and its amount, as recorded in the dataset of the process above, per unit of its product
const EXCHANGE_FIELDS = new Set(["exchange_type", "exchange_amount"]);
const usesExchange = (p) => !!p && (p.all || p.any ? (p.all || p.any).some(usesExchange) : p.not ? usesExchange(p.not) : EXCHANGE_FIELDS.has(p.field));
const FIELD_LABELS = {
  name: "activity name", reference_product: "product", location: "location", unit: "unit",
  activity_type: "activity type", isic: "ISIC class", isic_division: "ISIC division",
  cpc: "CPC class", cpc_section: "CPC section", database: "database",
  exchange_type: "exchange type", exchange_amount: "exchange amount",
};
// flow_type: "product" or "waste" (the sign of what the process produces), not a type of elementary flow
FIELD_LABELS.flow_type = "product / waste";
// used_by, characterised_by: of the flows of the *Biosphere* panel only
const FLOW_FIELD_LABELS = { name: "substance", compartment: "compartment", subcompartment: "subcompartment", unit: "unit", database: "biosphere database",
  used_by: "used by database", characterised_by: "characterised by",
  exchange_type: "exchange type", exchange_amount: "exchange amount" };
// A classification a database records besides ISIC and CPC is a field under its own name (``query.classification_field``)
const CLASSIFICATION = "classification.";
const fieldLabel = (f, flows) => (flows ? FLOW_FIELD_LABELS[f] : FIELD_LABELS[f])
  || (f.startsWith(CLASSIFICATION) ? f.slice(CLASSIFICATION.length) : f);
let conditionIds = 0;

// ``source``: where the values of the fields come from, when not the open model: ``{ options(field, text, limit) }``
// giving ``{ items: [{ value, name?, count }], named, total }`` (the edit-mode search reads its project)
function useValues(field, text, flows, source) {
  const [values, setValues] = useState([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      (source
        ? source.options(field, text, 100).then((r) => r.items.map((i) => i.value))
        : request(`/api/values/${field}?q=${encodeURIComponent(text)}&limit=100${flows ? "&target=flows" : ""}`)
      ).then(setValues).catch(() => setValues([]));
    }, 150);
    return () => clearTimeout(timer);
  }, [field, text, flows, source]);
  return values;
}

const SHORT_FIELDS = new Set(["unit", "activity_type", "flow_type", "database", "compartment", "exchange_type", "used_by", "characterised_by"]);
// ISIC and CPC classes are written "code:name" in the data, so a code is matched on the start of it
const CLASS_FIELDS = new Set(["isic", "cpc"]);

// What the fields of the conditions are (``schema``): the database's by default (``databaseSchema``: the search, the
// rules; their values from the server, or from ``source``), or the columns of a list (``listSchema``). { label(field),
// ops(field): [[op, label]], number(field), short(field): its values also show on hover, classes(field): ISIC and CPC
// codes (matched on their start), help(field): it has an (i), next(): the condition that "+ condition" adds,
// placeholder?(field, op) }
const databaseSchema = (flows) => ({
  label: (f) => fieldLabel(f, flows), ops: opsOf, number: (f) => NUMBER_FIELDS.has(f), short: (f) => SHORT_FIELDS.has(f),
  classes: (f) => CLASS_FIELDS.has(f), help: (f) => !NUMBER_FIELDS.has(f), next: () => newCondition(flows ? "compartment" : "location", "contains"),
});

function FieldHelp({ condition, flows, source, onPick, schema = databaseSchema(flows) }) {
  const { field } = condition;
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const [text, setText] = useState("");
  const [found, setFound] = useState(null);
  const [at, setAt] = useState(null);
  const button = useRef(null), leave = useRef(null), focusInput = useRef((el) => el && el.focus());
  const short = schema.short(field);
  const shown = pinned || (short && hover);
  useEffect(() => { setFound(null); setText(""); setPinned(false); setHover(false); }, [field]);
  useEffect(() => {
    if (!shown) return;
    const box = button.current.getBoundingClientRect();
    const width = Math.min(400, window.innerWidth - 16), top = box.bottom + 4;
    setAt({ left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)), top, width, maxHeight: Math.max(160, window.innerHeight - top - 12) });
  }, [shown]);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => {
      (source ? source.options(field, text, 300) : request(`/api/options/${field}?q=${encodeURIComponent(text)}&limit=300${flows ? "&target=flows" : ""}`))
        .then(setFound).catch(() => setFound({ items: [], total: 0, named: false }));
    }, found ? 150 : 0);
    return () => clearTimeout(timer);
  }, [shown, field, text, flows, source]);
  useEffect(() => {
    if (!pinned) return;
    const away = (e) => { if (!button.current?.parentElement.contains(e.target)) setPinned(false); };  // presses in the menu do not get here
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); setPinned(false); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [pinned]);
  const pick = (item) => {
    onPick(item);
    setPinned(false);
    setHover(false);
  };
  const items = found?.items || [];
  return html`
    <span class="help" onMouseEnter=${() => { clearTimeout(leave.current); setHover(true); }}
          onMouseLeave=${() => { clearTimeout(leave.current); leave.current = setTimeout(() => setHover(false), 200); }}>
      <button ref=${button} class=${`help-btn action ${pinned ? "on" : ""}`} aria-label=${`Values of ${schema.label(field)}`} aria-expanded=${shown}
        title=${schema.classes(field) || field === "location" || field.endsWith("division") || field.endsWith("section") ? "Codes and what they stand for" : "The values of this field"}
        onClick=${() => setPinned(!pinned)}>?</button>
      ${shown && at && html`<${BodyPortal}>
        <div class="help-menu" role="dialog" aria-label=${`Values of ${schema.label(field)}`}
             onMouseEnter=${() => { clearTimeout(leave.current); setHover(true); }}
             onMouseLeave=${() => { clearTimeout(leave.current); leave.current = setTimeout(() => setHover(false), 200); }}
             style=${{ left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, maxHeight: `${at.maxHeight}px` }}>
          ${!short && html`<input ref=${focusInput.current} placeholder=${found?.named ? "Search a code or a name" : "Search"} value=${text} onInput=${(e) => setText(e.target.value)} aria-label="Search the values" />`}
          <div class="help-list">
            ${!found ? html`<div class="muted help-note">…</div>`
              : !items.length ? html`<div class="muted help-note">No value${text ? " matches" : ""}.</div>`
              : html`<table>${items.map((it) => html`
                  <tr key=${it.value} onClick=${() => pick(it)} title=${it.full || it.value}>
                    <td class="code">${it.value}</td>
                    ${found.named && html`<td class="what">${it.name}</td>`}
                    <td class="num muted">${it.count}</td>
                  </tr>`)}</table>`}
          </div>
          ${found && found.total > items.length && html`<div class="muted help-note">${items.length} of ${found.total}: search to narrow the list.</div>`}
        </div><//>`}
    </span>`;
}

function Condition({ condition, fields, flows, source, onChange, onRemove, schema = databaseSchema(flows) }) {
  const listId = useMemo(() => `values-${++conditionIds}`, []);
  // For "is one of", suggest values for the item being typed
  const typed = condition.op === "in" ? condition.value.split(",").pop().trim() : condition.value;
  const values = useValues(condition.field, typed, flows, source);
  // A value chosen in the (i): added to the list of "is one of"; for ISIC and CPC the code, matched on its start
  // (the data reads "0111:Growing of …"; "is not" has to be given the whole text)
  const pick = (item) => {
    const { field, op, value } = condition;
    if (schema.classes(field)) {
      if (op === "ne") onChange({ ...condition, value: item.full });
      else onChange({ ...condition, value: item.value, op: op === "contains" || op === "regex" ? op : "startswith" });
    } else if (op === "in") {
      const list = value.split(",").map((v) => v.trim()).filter(Boolean);
      onChange({ ...condition, value: (list.includes(item.value) ? list : [...list, item.value]).join(", ") });
    } else onChange({ ...condition, value: item.value });
  };
  return html`
    <div class="row condition">
      <select value=${condition.field} aria-label="Field" onChange=${(e) => {
        const field = e.target.value, ops = schema.ops(field);
        onChange({ ...condition, field, op: ops.some(([op]) => op === condition.op) ? condition.op : ops[0][0] });
      }}>
        ${(fields.includes(condition.field) ? fields : [...fields, condition.field])  // a saved one this database does not record
          .map((f) => html`<option value=${f}>${schema.label(f)}</option>`)}
      </select>
      <select value=${condition.op} onChange=${(e) => onChange({ ...condition, op: e.target.value })} aria-label="Operator">
        ${schema.ops(condition.field).map(([op, label]) => html`<option value=${op}>${label}</option>`)}
      </select>
      <input value=${condition.value} list=${listId} placeholder=${schema.placeholder?.(condition.field, condition.op)
               ?? (condition.op === "in" ? "a, b, c" : schema.number(condition.field) ? "number" : "value")}
             inputmode=${schema.number(condition.field) ? "decimal" : undefined}
             onInput=${(e) => onChange({ ...condition, value: e.target.value })} aria-label="Value" />
      <datalist id=${listId}>
        ${values.map((v) => html`<option value=${condition.op === "in" ? condition.value.replace(/[^,]*$/, (condition.value.includes(",") ? " " : "") + v) : v} />`)}
      </datalist>
      ${schema.help(condition.field) && html`<${FieldHelp} condition=${condition} flows=${flows} source=${source} schema=${schema} onPick=${pick} />`}
      <button onClick=${onRemove} aria-label="Remove condition">×</button>
    </div>`;
}

function QueryBuilder({ query, setQuery, fields, flows, source, schema = databaseSchema(flows) }) {
  const { conditions, combinator } = query;
  const update = (patch) => setQuery({ ...query, ...patch });
  return html`
    <div class="query-builder">
      ${conditions.length > 1 && html`
        <div class="row">Match
          <select value=${combinator} onChange=${(e) => update({ combinator: e.target.value })} aria-label="Combine conditions">
            <option value="all">all conditions</option><option value="any">any condition</option>
          </select></div>`}
      ${conditions.map((c, i) => html`
        <${Condition} key=${c.id} condition=${c} fields=${fields} flows=${flows} source=${source} schema=${schema}
          onChange=${(next) => update({ conditions: conditions.map((x, j) => (j === i ? next : x)) })}
          onRemove=${() => update({ conditions: conditions.filter((_, j) => j !== i) })} />`)}
      <div class="row"><button type="button" onClick=${() => update({ conditions: [...conditions, schema.next()] })}>+ condition</button></div>
    </div>`;
}

const newCondition = (field = "name", op = "contains", value = "") => ({ id: ++conditionIds, field, op, value });
const emptyQuery = (field, op) => ({ combinator: "all", conditions: [newCondition(field, op)] });

function toPredicate({ conditions, combinator }) {
  const parts = conditions.filter((c) => c.value.trim()).map((c) => ({
    field: c.field, op: c.op,
    value: c.op === "in" ? c.value.split(",").map((v) => v.trim()).filter(Boolean)
      : NUMBER_FIELDS.has(c.field) ? Number(c.value.trim().replace(",", ".")) : c.value.trim(),
  })).filter((p) => !(NUMBER_FIELDS.has(p.field) && Number.isNaN(p.value)));
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  return { [combinator]: parts };
}
