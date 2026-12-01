// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Under a row of a dataset being edited: all the fields of its exchange (`ExchangeEditor`).
import { html } from "./html.js";
import { Field } from "./edit.js";
import { MenuSelect } from "./menus.js";
import { PEDIGREE, UNCERTAINTY_FIELDS, UNCERTAINTY_TYPES } from "./uncertainty.js";

export {
  ExchangeEditor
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
