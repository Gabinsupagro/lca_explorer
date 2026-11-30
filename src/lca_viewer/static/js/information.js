// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The *Information* panel of a process window (glossary 1.3): `ProcessInformation`, read, or edited in place.
import { useState } from "preact/hooks";
import { html } from "./html.js";
import { ACTIVITY_TYPE_HELP, unit, unitWithQuantity } from "./format.js";
import { EditState, Field } from "./edit.js";
import { AddField, FieldRows, isText, TextTree } from "./fields.js";
import { Popover } from "./overlays.js";
import { LocationField, UnitField, useProjectValues } from "./suggest.js";

export {
  ProcessInformation
};

// What Brightway holds of a node and of an exchange, shown in places of their own: no field can be added by these names
const NODE_CORE = ["name", "location", "unit", "reference product", "production amount", "type", "database", "code", "id", "comment", "exchanges"];
const EXCHANGE_CORE = ["id", "input", "output", "type", "amount", "comment", "functional", "unit", "name", "uncertainty type", "loc",
  "scale", "shape", "minimum", "maximum", "negative", "scale without pedigree", "pedigree", "formula"];
const differs = (a, b) => JSON.stringify(a ?? "") !== JSON.stringify(b ?? "");
const empty = (v) => v === null || v === undefined || v === "" || (typeof v === "object" && !Object.keys(v).length);
// The other fields of a built production exchange (the allocation percentage the app keeps is not one)
function otherFields(exchange) {
  return Object.entries(exchange || {}).filter(([k]) => !EXCHANGE_CORE.includes(k))
    .map(([k, v]) => (k === "properties" ? [k, Object.fromEntries(Object.entries(v).filter(([n]) => n !== "manual_allocation"))] : [k, v]))
    .filter(([, v]) => !empty(v));
}

// What a process is (``info``), and what its database records of it (``details``: its comment and fields, whatever
// they are, nested as stored): short fields as rows under their own names, long texts under the *Description*, rendered
// as Markdown. ``edit``: its dataset as it is edited (``useWorking``), in a window in edit mode: the same rows and
// texts, typed in place, with the units, locations and values the project uses suggested, and one more field of any
// name. With ``edit.readOnly``, the dataset as staged, read (a dataset window). ``production``: the reference product
// exchange of the built database.
function ProcessInformation({ info, details: d, edit, production }) {
  const [added, setAdded] = useState({});  // the fields added here: name -> "row" | "text"
  const values = useProjectValues();
  const editing = !!edit && !edit.readOnly && !edit.locked && !edit.deleted;
  const form = edit?.form, p = form?.process;
  const was = edit?.base?.process;
  const single = form?.products.length === 1 ? form.products[0] : null;  // co-products: each below, and in Exchanges
  const mainProduct = edit?.base?.products[0];
  const changed = (now, then) => (was && differs(now, then) ? "changed" : "");
  const set = (change) => edit.change((f) => Object.assign(f.process, change));
  const setProduct = (i, change) => edit.change((f) => Object.assign(f.products[i], change));
  const setField = (name, value) => edit.change((f) => { f.process.fields = { ...f.process.fields, [name]: value }; });
  const typed = (value, onValue, label) => html`<${Field} value=${value} label=${label} onValue=${onValue} />`;
  const row = (label, content, mark = "", title) => html`<tr class=${mark}><th>${label}</th><td title=${title}>${content}</td></tr>`;
  // ---- the fields the database records: long texts go with the description, the others are rows
  const { comment: recorded, ...built } = d;
  const fields = p ? p.fields || {} : built;
  const comment = p ? p.comment : recorded;
  const textual = (name) => (added[name] ? added[name] === "text" : isText(was?.fields?.[name] ?? fields[name]));
  const all = Object.entries(fields);
  const rows = all.filter(([name]) => !textual(name));
  const texts = all.filter(([name]) => textual(name));
  const nested = !!comment && typeof comment === "object";  // a description made of texts nested by name
  const add = (kind) => (name) => { setAdded((a) => ({ ...a, [name]: kind })); setField(name, ""); };
  const adder = (label, kind) => html`<${AddField} label=${label} names=${(values?.fields || []).map(([name]) => name)}
    taken=${[...NODE_CORE, ...Object.keys(fields)].map((n) => n.toLowerCase())} onAdd=${add(kind)} />`;
  // ---- what Brightway holds of every process
  const product = single ? single.name : info.reference_product;
  const unitName = single ? single.unit : info.unit;
  const location = p ? p.location : info.location;
  const placeName = (location === info.location && info.location_name) || (values?.locations || []).find(([code]) => code === location)?.[2];
  // ---- the production exchange(s): the comment and the other fields of each product
  const held = (x) => edit.base?.products.find((b) => b.code && b.code === x.code);
  const exchanges = !form ? [] : form.products.map((x, i) => ({ x, i, base: held(x) }))
    .filter(({ x }) => Object.keys(x.fields || {}).length > 0 || (single && !!x.comment));
  const exchangeSection = (title, body) => html`
    <section><h4>Reference product exchange${title}</h4><table class="kv">${body}</table></section>`;
  const editedExchange = ({ x, i, base }) => exchangeSection(single ? "" : html` <span class="muted">${x.name}</span>`, html`
    ${(editing || x.comment) && row("Comment", editing ? html`<${Field} multiline value=${x.comment} label="Comment on the reference product" onValue=${(v) => setProduct(i, { comment: v })} />`
      : x.comment, changed(x.comment, base?.comment))}
    <${FieldRows} entries=${Object.entries(x.fields || {})} was=${base?.fields} editing=${editing}
      set=${(name, value) => edit.change((f) => { f.products[i].fields = { ...f.products[i].fields, [name]: value }; })} />`);
  const builtFields = otherFields(production);
  return html`
    <section>
      <table class="kv">
        ${row("Product", editing && single ? typed(single.name, (v) => setProduct(0, { name: v }), "Product") : product ?? "–", single ? changed(single.name, mainProduct?.name) : "")}
        ${row("Unit", editing && single ? html`<${UnitField} value=${single.unit} onValue=${(v) => setProduct(0, { unit: v })} />` : unitWithQuantity(unitName),
          single ? changed(single.unit, mainProduct?.unit) : "", "The unit of its reference product and what it measures")}
        ${row("Activity", editing ? typed(p.name, (v) => set({ name: v }), "Activity") : p ? p.name : info.name, changed(p?.name, was?.name))}
        ${row("Location", editing
          ? html`<span class="location-field"><${LocationField} value=${p.location} onValue=${(v) => set({ location: v })} />${placeName && html`<span class="muted">${placeName}</span>`}</span>`
          : location ? `${location}${placeName && placeName !== location ? ` · ${placeName}` : ""}` : "–", changed(p?.location, was?.location))}
        ${info.activity_type && html`<tr><th>Activity type <${Popover} label="How the activity type is inferred" text=${ACTIVITY_TYPE_HELP} /></th>
          <td title=${ACTIVITY_TYPE_HELP}>${info.activity_type} <span class="muted">(inferred from the name)</span></td></tr>`}
        ${info.multifunctional && row("Products", "Multifunctional: it has more than one product")}
        ${row("Database", info.database)}
        ${info.code && html`<tr><th>Code</th><td class="mono muted">${info.code}</td></tr>`}
      </table>
    </section>
    ${(editing || rows.length > 0) && html`
      <section class="recorded">
        <h4>Fields of the dataset</h4>
        <table class="kv"><${FieldRows} entries=${rows} was=${was?.fields} editing=${editing} set=${setField} values=${values} /></table>
        ${editing && adder("+ Field", "row")}
      </section>`}
    ${(editing || comment || texts.length > 0) && html`
      <section class="description">
        <h4>Description</h4>
        ${(editing || comment) && html`<${TextTree} label="Description" value=${comment || ""} was=${was?.comment} editing=${editing}
          set=${(v) => set({ comment: v })} level=${nested ? 1 : 0} />`}
        ${texts.map(([name, value]) => html`<${TextTree} key=${name} label=${name} value=${value} was=${was?.fields?.[name]} editing=${editing}
          set=${(v) => setField(name, v)} />`)}
        ${editing && adder("+ Text", "text")}
      </section>`}
    ${!edit && !comment && !all.length && html`
      <p class="muted">No description: the dataset has none, or the model is not opened from its Brightway project (open it from <i>Projects</i>).</p>`}
    ${form ? exchanges.map(editedExchange)
      : production && (production.comment || builtFields.length > 0) && exchangeSection("", html`
        ${production.comment && row("Comment", production.comment)}
        <${FieldRows} entries=${builtFields.map(([name, value]) => [name, name === "production volume" ? `${value} ${unit(production.unit ?? info.unit)} per year` : value])} />`)}
    ${edit && !edit.readOnly && html`<${EditState} working=${edit} />`}`;
}
