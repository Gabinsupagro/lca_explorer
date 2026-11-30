// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Under a row of a dataset being edited: all the fields of its exchange (`ExchangeEditor`), the alternatives it can be swapped with (`Alternatives`).
import { useContext, useEffect, useState } from "preact/hooks";
import { html } from "./html.js";
import { serverRequest } from "./api.js";
import { unit } from "./format.js";
import { EditorContext } from "./state.js";
import { Field } from "./edit.js";
import { MenuSelect } from "./menus.js";
import { newCondition, emptyQuery, toPredicate } from "./query.js";
import { nodeLabel } from "./search.js";
import { PEDIGREE, UNCERTAINTY_FIELDS, UNCERTAINTY_TYPES } from "./uncertainty.js";

export {
  Alternatives, ExchangeEditor
};

// ``exchange``: the exchange as typed (``useWorking``'s form), ``held``: as the project holds it, if it does;
// ``onChange(values)``: typed. Choosing the type it had brings its parameters back. Nothing is computed from the
// pedigree: how its scores add to an uncertainty is a database's convention, so each value is typed as recorded.
function ExchangeEditor({ exchange: e, held, onChange }) {
  const u = e.uncertainty || { type: "0" };
  const type = Number(u.type) || 0;
  const setType = (next) => onChange({ uncertainty: held?.uncertainty?.type === next ? { ...held.uncertainty } : { type: next } });
  // the SD² before the pedigree shows where the exchange records it
  const parameters = (UNCERTAINTY_FIELDS[type] || []).filter(([key]) => key !== "sd2_basic" || u.sd2_basic !== undefined);
  // the scores it records (whatever they are), else those of the matrix
  const named = Object.keys(e.pedigree || {}).map((key) => [key, PEDIGREE.find(([k]) => k === key)?.[1] ?? key]);
  const order = (key) => { const at = PEDIGREE.findIndex(([k]) => k === key); return at < 0 ? PEDIGREE.length : at; };
  named.sort((a, b) => order(a[0]) - order(b[0]));
  const scored = (key, score) => onChange({ pedigree: { ...e.pedigree, [key]: score } });
  return html`
    <table class="kv exchange-editor">
      <tr><th>Uncertainty</th><td>
        <${MenuSelect} label="Uncertainty type" value=${String(type)} options=${UNCERTAINTY_TYPES.map((label, i) => ({ value: String(i), label }))} onChange=${setType} />
        ${parameters.map(([key, label]) => html`
          <label key=${key}>${label}
            <${Field} className="short" value=${u[key] ?? ""} label=${label} onValue=${(value) => onChange({ uncertainty: { ...u, type: String(type), [key]: value } })} /></label>`)}</td></tr>
      <tr><th>Pedigree</th><td title="Data quality scores, 1 (best) to 5">
        ${e.pedigree ? html`
          ${named.map(([key, label]) => html`<label key=${key}>${label}
            <${Field} className="score-field" value=${e.pedigree[key] ?? ""} label=${`Pedigree: ${label}`} onValue=${(score) => scored(key, score)} /></label>`)}
          <button class="link" onClick=${() => onChange({ pedigree: null })}>remove</button>`
        : html`<button class="link" onClick=${() => onChange({ pedigree: Object.fromEntries(PEDIGREE.map(([key]) => [key, "1"])) })}>+ Add pedigree scores</button>`}</td></tr>
      <tr><th>Formula</th><td><${Field} value=${e.formula} label="Formula" placeholder="kept with the exchange: the amount is not computed from it"
        onValue=${(formula) => onChange({ formula })} /></td></tr>
      ${(e.variable || held?.variable) && html`<tr><th>Variable</th><td><${Field} value=${e.variable} label="Variable name" placeholder="name of this amount in formulas"
        onValue=${(variable) => onChange({ variable })} /></td></tr>`}
      <tr><th>Comment</th><td><${Field} multiline className="text-field" value=${e.comment} label="Comment on the exchange" onValue=${(comment) => onChange({ comment })} /></td></tr>
    </table>`;
}

const ALTERNATIVES_ASKED = 500;
// The nodes an exchange can be swapped with: the other processes making the same product in the same unit; for a flow,
// the same substance in its other compartments. ``node``: what it links to now; ``kind``: "process", "waste" (a process
// treating one), "resource" or "emission"; ``onPick(node)``
function Alternatives({ node, kind, onPick }) {
  const ctx = useContext(EditorContext);
  const process = kind !== "resource" && kind !== "emission";
  const field = process ? "reference_product" : "name";
  const wanted = process ? node.reference_product || node.name : node.name;
  const [found, setFound] = useState({});
  const [words, setWords] = useState("");
  useEffect(() => {
    let live = true;
    const predicate = toPredicate({ ...emptyQuery(field, "eq"), conditions: [newCondition(field, "eq", wanted)] });
    serverRequest(`/api/brightway/search?folder=${encodeURIComponent(ctx.origin.folder)}&project=${encodeURIComponent(ctx.origin.project)}&kind=${kind}`
      + `&limit=${ALTERNATIVES_ASKED}&filters=${encodeURIComponent(JSON.stringify(predicate))}`)
      .then((nodes) => {
        // not what it links to now: that node, or a process whose product node it is
        const linked = (database, code) => database === node.database && code === node.code;
        const others = nodes.filter((n) => unit(n.unit) === unit(node.unit) && !linked(n.database, n.code) && !(n.product && linked(...n.product)));
        others.sort((a, b) => (b.name === node.name) - (a.name === node.name) || a.name.localeCompare(b.name) || nodeLabel(a).localeCompare(nodeLabel(b)));
        if (live) setFound({ list: others });
      }).catch((e) => live && setFound({ error: e.message }));
    return () => { live = false; };
  }, [node.database, node.code]);
  const { list, error } = found;
  const typed = words.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (list || []).filter((n) => typed.every((w) => `${n.name} ${nodeLabel(n)} ${n.database}`.toLowerCase().includes(w)));
  return html`
    <div class="alternative-list">
      <p class="muted small">${error ? html`<span class="error">${error}</span>` : !list ? "Looking for alternatives…"
        : !list.length ? `No alternative: ${process ? `no other process makes “${wanted}” in ${unit(node.unit)}` : `“${wanted}” has no other compartment in ${unit(node.unit)}`}.`
        : `${list.length} alternative${list.length > 1 ? "s" : ""} ${process ? `making “${wanted}”` : `of “${wanted}”`}, in ${unit(node.unit)}: a click swaps (the rest of the exchange stays).`}</p>
      ${list?.length > 8 && html`<input class="field" type="search" placeholder="Filter: name, location, database" aria-label="Filter the alternatives"
        value=${words} onInput=${(e) => setWords(e.target.value)} />`}
      ${shown.length > 0 && html`<ul>${shown.map((n) => html`
        <li key=${`${n.database}/${n.code}`}><button type="button" onClick=${() => onPick(n)}>
          <span>${n.name}</span> <span class="loc-chip">${nodeLabel(n)}</span> <span class="muted small">${n.database}</span></button></li>`)}</ul>`}
    </div>`;
}
