// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The *Rules* panel (glossary 3.4): presets, `GroupPanel`, rule sets (`SetMenu`), the palette switch, the default rule set (`defaultRuleSet`).
import { h } from "preact";
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { request } from "./api.js";
import { loadSetting } from "./prefs.js";
import { defaultRules } from "./rows.js";
import { colorHex, colorModeOf, colorOf, PALETTE, RULE_PALETTES, textOn } from "./colors.js";
import {
  describePredicate, emptyQuery, fieldLabel, newCondition, OPS, parseQuery, QueryBuilder, toPredicate, usesExchange, writeQuery
} from "./query.js";
import { EyeIcon } from "./icons.js";
import { Popover } from "./overlays.js";
import { MenuSelect } from "./menus.js";
import { Fold } from "./controls.js";
import { ListView } from "./list.js";

export {
  currentRule, defaultRuleSet, GroupPanel, namedGroups, PaletteSwitch, presetRules, PRESETS, ruleExtras, ruleKey, RuleSetSelect, SetMenu
};

// ---------------------------------------------------------------- grouping panel
// The rule set a database starts with when it is opened with no picks yet (and *Default settings*): Settings › Rules,
// { name, presets } (the labels of PRESETS) or { name, rules, from } (the rules of a set copied there); else *Default*
// with the presets of DEFAULT_RULE_LABELS
// A rule saved when the activity type was guessed from names: *Waste treatment* as it was, as it is now
const WASTE_BEFORE = JSON.stringify({ field: "activity_type", op: "eq", value: "treatment" });
const currentRule = (r) => (JSON.stringify(r.predicate) === WASTE_BEFORE
  ? { ...r, predicate: PRESETS.find((q) => q.label === "Waste treatment").rule.predicate } : r);
const presetRules = (labels) => PRESETS.filter((q) => labels.includes(q.label)).map((q) => ({ scope: "*", ...q.rule }));
function defaultRuleSet() {
  const saved = loadSetting("rules", null);
  const name = (typeof saved?.name === "string" && saved.name.trim()) || "Default";
  const rules = Array.isArray(saved?.rules) ? saved.rules.map(currentRule) : Array.isArray(saved?.presets) ? presetRules(saved.presets) : defaultRules();
  return { name, rules };
}
const PRESETS = [
  { label: "Transport", rule: { name: "transport", predicate: { field: "name", op: "contains", value: "transport" } } },
  { label: "Electricity", rule: { name: "electricity", predicate: { field: "reference_product", op: "startswith", value: "electricity" } } },
  { label: "Heat & fuels", rule: { name: "heat & fuels", predicate: { any: [
    { field: "reference_product", op: "startswith", value: "heat" },
    { field: "reference_product", op: "regex", value: "^(diesel|petrol|natural gas|hard coal|light fuel oil|heavy fuel oil)" },
  ] } } },
  // ecoinvent 3 has no infrastructure flag: constructions (CPC section 5), equipment and
  // vehicles counted per unit (CPC section 4), and machinery and vehicles inventoried in kg
  { label: "Infrastructure", rule: { name: "infrastructure", predicate: { any: [
    { field: "cpc_section", op: "eq", value: "5" },
    { all: [{ field: "cpc_section", op: "eq", value: "4" }, { field: "unit", op: "eq", value: "unit" }] },
    { field: "reference_product", op: "regex",
      value: "^(tractor|harvester|forestry harvester|agricultural machinery|lorry|bus|locomotive|freight wagon|tram|aircraft|barge|transoceanic|ferry|passenger car|electric bicycle|electric scooter|light commercial vehicle|industrial machine)\\b" },
  ] } } },
  // what the process produces is a waste: it is made in a negative quantity, in any database
  { label: "Waste treatment", rule: { name: "waste treatment", predicate: { field: "flow_type", op: "eq", value: "waste" } } },
  // Agricultural inputs (ecoinvent CPC classes: 3461-3465 fertilisers, 3466 pesticides)
  { label: "Pesticides", rule: { name: "pesticides", predicate: { any: [
    { field: "cpc", op: "regex", value: "^3466" },
    { field: "reference_product", op: "regex", value: "^pesticide" },
  ] } } },
  { label: "Fertilisers", rule: { name: "fertilisers", predicate: { any: [
    { field: "cpc", op: "regex", value: "^346[1-5]" },
    { field: "reference_product", op: "startswith", value: "packaging, for fertiliser" },
  ] } } },
  // The machines, and the field operations that use them (tillage, sowing, harvesting, …)
  { label: "Agricultural machinery", rule: { name: "agricultural machinery", predicate: { field: "reference_product", op: "regex",
    value: "^(tractor, 4-wheel, agricultural|harvester|agricultural machinery|agricultural trailer|liquid manure tank trailer"
      + "|tillage|sowing|planting|potato planting|harvesting|combine harvesting|fertilising, by|application of plant protection product"
      + "|mowing|mulching|hoeing|haying|swath|baling|bale loading|chopping|fodder loading|potato haulm cutting|furrow"
      + "|field leveling|limestone and gypsum application|liquid manure spreading|solid manure loading and spreading"
      + "|sugarcane (loading|transfer)|transport, tractor and trailer|diesel, burned in agricultural machinery"
      + "|petrol, unleaded, burned in machinery)" } } },
];

const NO_MATCH = "This preset matches no process of this project";
// The labels of the presets that match no process of the database open (a database may not record what they test)
function useEmptyPresets() {
  const [empty, setEmpty] = useState([]);
  useEffect(() => {
    let live = true;
    Promise.all(PRESETS.map((p) => request("/api/search", { predicate: p.rule.predicate, limit: 0 }).then((r) => (r.total ? null : p.label))))
      .then((found) => live && setEmpty(found.filter(Boolean)), () => {});  // no answer: no warning
    return () => { live = false; };
  }, []);
  return empty;
}
// The preset a rule on processes is, as it was added (renamed or not): none for the others
const presetOf = (r) => r.target !== "flows" && r.predicate
  && PRESETS.find((p) => JSON.stringify(p.rule.predicate) === JSON.stringify(r.predicate));

const RULES_TIP = "Rules bundle rows into groups, in list order: the first rule that matches takes a process. Shared by all tabs. Numbers never change.";
const RULE_SET_TIP = "A named list of rules. Explore, By rule and Compare each use the default set, or the one chosen there.";

// A rule's query as the builder's conditions (null: it cannot say it, as a nested query)
function queryOf(predicate) {
  const condition = (c) => newCondition(c.field, c.op, Array.isArray(c.value) ? c.value.join(", ") : String(c.value ?? ""));
  const key = predicate?.all ? "all" : predicate?.any ? "any" : null;
  const parts = key ? predicate[key] : [predicate];
  if (!parts.length || !parts.every((c) => c?.field)) return null;
  const query = { combinator: key || "all", conditions: parts.map(condition) };
  // only if the builder gives the same query back (a value with a comma in a list would be split, spaces cut)
  return writeQuery(toPredicate(query)) === writeQuery(predicate) ? query : null;
}

// A query being written: the builder's conditions { query }, or typed by hand { text, known: the fields it came with,
// taken even where this database does not record them }
const newDraft = () => ({ query: emptyQuery("name", "contains") });
const fieldsOf = (p) => (!p ? [] : p.field ? [p.field] : p.not ? fieldsOf(p.not) : (p.all || p.any || []).flatMap(fieldsOf));
// The draft of a rule's query: in the builder when it can be, else as text; null: neither (selected rows)
function draftOf(predicate) {
  const query = queryOf(predicate);
  if (query) return { query };
  const text = writeQuery(predicate);
  return text ? { text, known: fieldsOf(predicate) } : null;
}
// What a draft says: { predicate } (null: nothing yet), or { error } for a text that does not read
const readDraft = (draft, fields) => (draft.text === undefined
  ? { predicate: toPredicate(draft.query) } : parseQuery(draft.text, [...fields, ...draft.known]));

const MANUAL_EXAMPLE = 'location eq "FR" and not (name contains "transport" or unit in ("kg", "unit"))';
// The query of a rule: the builder's conditions, or *Manual*, its text; ``read``: what the draft says (``readDraft``)
function RuleQuery({ draft, setDraft, read, fields, flows }) {
  const manual = draft.text !== undefined;
  // the builder's conditions the text can go back to
  const back = !manual || read.error ? null : read.predicate ? queryOf(read.predicate) : newDraft().query;
  const toText = () => setDraft({ text: writeQuery(toPredicate(draft.query)) || "", known: draft.query.conditions.map((c) => c.field) });
  return html`
    <div class="row">
      <span class="segmented" role="group" aria-label="How the query is written">
        <button class=${!manual ? "primary" : ""} aria-pressed=${!manual} disabled=${manual && !back}
          title=${manual && !back ? (read.error ? "Correct the text first" : "This query can only be written as text") : "A list of conditions"}
          onClick=${() => manual && setDraft({ query: back })}>Conditions</button>
        <button class=${manual ? "primary" : ""} aria-pressed=${manual} title="Type the query: groups and not"
          onClick=${() => !manual && toText()}>Manual</button>
      </span>
    </div>
    ${manual ? html`
      <textarea class="manual-query" rows="10" spellcheck=${false} aria-label="Query" aria-invalid=${!!read.error} placeholder=${MANUAL_EXAMPLE}
        value=${draft.text} onInput=${(e) => setDraft({ ...draft, text: e.target.value })}></textarea>
      ${read.error && html`<p class="note query-error" role="alert">${read.error}</p>`}
      <p class="note">Fields: ${fields.join(", ")}. Operators: ${OPS.map(([op]) => op).join(", ")}; lt, le, gt, ge for amounts.
        Combine with and, or, not and brackets.</p>`
      : html`<${QueryBuilder} query=${draft.query} setQuery=${(query) => setDraft({ query })} fields=${fields} flows=${flows} />`}`;
}

// A rule in words, whole (the list shows one line of it, this is its tooltip)
const ruleText = (r) => `${r.target === "flows" ? "flows: " : ""}${r.by ? `group by ${r.by === "name" && r.target === "flows" ? "substance" : r.by}` : `${r.name} ← ${describePredicate(r.predicate)}`}${r.owner ? `, emitted by processes ${describePredicate(r.owner)}` : ""}`
  + ` — ${r.scope === "*" ? "everywhere in the tree" : `under ${r.scope} (this tab only)`}${r.disabled ? ", disabled" : ""}`;

// ``shared``: { set } when the rules are those of a rule set of the workspace
function GroupPanel({ info, rules, setRules, selectedRow, view, setView, shared, extras }) {
  const [editIndex, setEditIndex] = useState(null);  // the rule being changed in the form below, else null
  const [queryLocked, setQueryLocked] = useState(false);  // the rule edited has a query the builder cannot show
  const form = useRef(null);
  const [kind, setKind] = useState("named");
  const [target, setTarget] = useState("processes");  // what the new rule groups: processes or elementary flows
  const flows = target === "flows";
  const [name, setName] = useState("");
  const [by, setBy] = useState("location");
  const [draft, setDraft] = useState(newDraft);
  const [ownerDraft, setOwnerDraft] = useState(null);  // a flow rule on the emissions of some processes only: their query
  const [ownerLocked, setOwnerLocked] = useState(false);  // the rule edited has an owner query with no text: kept
  const [preview, setPreview] = useState(null);
  const emptyPresets = useEmptyPresets();
  const fields = flows ? info.rule_flow_query_fields || info.flow_query_fields : info.rule_query_fields || info.query_fields;
  const read = useMemo(() => readDraft(draft, fields), [draft, fields]);
  const ownerRead = useMemo(() => (ownerDraft ? readDraft(ownerDraft, info.query_fields) : {}), [ownerDraft, info]);
  const predicate = read.predicate || null;
  const ownerPredicate = ownerRead.predicate || null;
  useEffect(() => {
    if (kind !== "named" || !predicate) { setPreview(null); return; }
    const timer = setTimeout(() => request("/api/search", { predicate, limit: 5, target: flows ? "flows" : undefined })
      .then(setPreview).catch((e) => setPreview({ error: e.message })), 250);
    return () => clearTimeout(timer);
  }, [predicate, kind, flows]);
  const chooseTarget = (next) => {
    setTarget(next);
    setDraft(newDraft());
    setOwnerDraft(null);
    setBy(next === "flows" ? "compartment" : "location");
    setPreview(null);
  };
  // A rule is not in the set twice: a named rule that exists comes as a copy (a number after the name, so a colour of its
  // own), a group-by rule that exists is not added again
  const nameTaken = (n, except = null) => rules.some((r, j) => j !== except && (r.name === n || (r.by && r.by === n)));
  const uniqueName = (base, except = null) => { let n = base, k = 1; while (nameTaken(n, except)) n = `${base} ${++k}`; return n; };
  const add = (rule) => {
    if (rule.by && rules.some((r) => r.by === rule.by && (r.target || "processes") === (rule.target || "processes"))) return;
    setRules([...rules, { scope: "*", ...rule, ...(rule.by ? {} : { name: uniqueName(rule.name) }) }]);
  };
  // A text that does not read, or that the server refuses (a regular expression), is not saved
  const typed = draft.text !== undefined;
  const broken = kind === "named" && !queryLocked && (!!read.error || !!ownerRead.error || (typed && (!predicate || !!preview?.error)));
  function addCustom() {
    if (!predicate || broken) return;
    add({ name: name.trim() || describePredicate(predicate), predicate, ...(flows ? { target: "flows" } : {}), ...(flows && ownerPredicate ? { owner: ownerPredicate } : {}) });
    setName("");
    setOwnerDraft(null);
  }
  // Change a rule: its form is the one of a new rule, filled in; the target, the kind and the scope stay as they were
  function startEdit(i) {
    const r = rules[i];
    setEditIndex(i);
    setTarget(r.target === "flows" ? "flows" : "processes");
    if (r.by) {
      setKind("by");
      setBy(r.by);
      setQueryLocked(false);
    } else {
      setKind("named");
      setName(r.name);
      const own = draftOf(r.predicate);
      setQueryLocked(!own);
      setDraft(own || newDraft());
      const owner = r.owner ? draftOf(r.owner) : null;
      setOwnerLocked(!!r.owner && !owner);
      setOwnerDraft(owner);
    }
    setTimeout(() => form.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }
  function stopEdit() {
    setEditIndex(null);
    setQueryLocked(false);
    setOwnerDraft(null);
    setOwnerLocked(false);
    setName("");
    setDraft(newDraft());
  }
  function saveEdit() {
    if (broken) return;
    const r = rules[editIndex];
    const { owner: before, ...rest } = r;
    const owner = r.target === "flows" && !ownerLocked ? (ownerPredicate ?? undefined) : before;
    const next = r.by ? { ...r, by } : { ...rest, name: uniqueName(name.trim() || r.name, editIndex), ...(queryLocked || !predicate ? {} : { predicate }), ...(owner ? { owner } : {}) };
    setRules(rules.map((x, j) => (j === editIndex ? next : x)));
    stopEdit();
  }
  // Esc leaves the change of a rule
  useEffect(() => {
    if (editIndex === null) return;
    const key = (e) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".modal-backdrop")) stopEdit(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [editIndex]);
  // A rule's colour: picked here or in the Settings dialog (kept by the workspace), or the palette's
  const pickColor = (key, color) => extras?.pickColor?.(key, color);
  // Disabling keeps a rule (to switch it back on)
  const toggle = (i, key) => setRules(rules.map((r, j) => {
    if (j !== i) return r;
    const { [key]: on, ...rest } = r;
    return on ? rest : { ...rest, [key]: true };
  }));
  // Drag and drop reordering: the rule dragged and where it would land (before rule `at`)
  const [dragging, setDragging] = useState(null);
  const [dropAt, setDropAt] = useState(null);
  function onDragOver(e, i) {
    if (dragging === null) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    setDropAt(e.clientY < box.top + box.height / 2 ? i : i + 1);
  }
  function onDrop(e) {
    e.preventDefault();
    if (dragging !== null && dropAt !== null && dropAt !== dragging && dropAt !== dragging + 1) {
      const next = rules.filter((_, j) => j !== dragging);
      next.splice(dropAt > dragging ? dropAt - 1 : dropAt, 0, rules[dragging]);
      setRules(next);
    }
    setDragging(null);
    setDropAt(null);
  }

  return html`
    <div class="panel">
      <${Fold} id="active" title="Active rules" actions=${html`<${Popover} text=${RULES_TIP} label="How rules work" />
        ${rules.length > 1 && html`<button class="link" onClick=${() => { setRules([]); stopEdit(); }}>remove all</button>`}`}>
      ${rules.length > 0 && html`
        <${ListView} columnsKey="rulesColumns" className="rules-list" noun="rule" rows=${rules.map((r, i) => ({ r, i }))} rowKey=${({ i }) => i} nameWidth=${120}
          filterLabel="Filter the rules" match=${({ r }) => ruleText(r)}
          onOpen=${({ i }) => startEdit(i)} onUse=${({ i }) => (editIndex === i ? stopEdit() : startEdit(i))}
          hint="Right-click, Space, double-click or Enter: edit it · Drag: reorder (rules apply in list order)"
          rowClass=${({ r, i }) => [r.disabled && "disabled", dragging === i && "dragging", dropAt === i && "drop-before",
            dropAt === i + 1 && i === rules.length - 1 && "drop-after"].filter(Boolean).join(" ")}
          drag=${({ i }) => ({ draggable: rules.length > 1 ? "true" : "false",
            onDragStart: (e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); setDragging(i); },
            onDragOver: (e) => onDragOver(e, i), onDrop, onDragEnd: () => { setDragging(null); setDropAt(null); } })}
          columns=${[
            { key: "rule", label: "Rule", sort: false, value: ({ r }) => ruleText(r), tip: ({ r }) => ruleText(r),
              cell: ({ r }) => html`${rules.length > 1 && html`<span class="grip" aria-hidden="true">⠿</span>`}${r.target === "flows" && "flows: "}${r.by
                ? html`<b>group by ${r.by === "name" && r.target === "flows" ? "substance" : r.by}</b>` : html`<b>${r.name}</b> <small class="muted">← ${describePredicate(r.predicate)}</small>`}`,
              chip: ({ r }) => html`${r.scope !== "*" && html`<span class="tag-chip" title=${`Under ${r.scope}: this tab only`}>this tab</span>`}${
                emptyPresets.includes(presetOf(r)?.label) && html`<span class="tag-chip no-match" title=${NO_MATCH}>⚠ no match</span>`}` },
            { key: "actions", label: "", kind: "actions", sort: false, width: 112, value: () => "", cell: ({ r, i }) => html`
              ${!(r.target === "flows" && r.by) && colorModeOf(view) === "group" && html`
                <input type="color" class="swatch" value=${colorHex(colorOf(ruleKey(r)))} onClick=${(e) => e.stopPropagation()}
                  onInput=${(e) => pickColor(ruleKey(r), e.target.value)}
                  onContextMenu=${(e) => { e.preventDefault(); e.stopPropagation(); pickColor(ruleKey(r), null); }}
                  title="Colour of this rule's groups in the tree and the charts: click to change, right-click to reset" />`}
              <button class=${`icon-btn ${editIndex === i ? "primary" : ""}`} onClick=${(e) => { e.stopPropagation(); editIndex === i ? stopEdit() : startEdit(i); }}
                aria-label="Edit rule" title="Edit this rule (or right-click it); Esc leaves it">✎</button>
              <button class="icon-btn" onClick=${(e) => { e.stopPropagation(); toggle(i, "disabled"); }} aria-pressed=${!!r.disabled}
                aria-label=${r.disabled ? "Enable rule" : "Disable rule"}
                title=${r.disabled ? "Disabled: apply this rule again" : "Stop applying this rule, keeping it in the list"}><${EyeIcon} off=${!!r.disabled} /></button>
              <button class="icon-btn" onClick=${(e) => { e.stopPropagation(); setRules(rules.filter((_, j) => j !== i)); if (editIndex !== null) stopEdit(); }} aria-label="Remove rule" title="Remove this rule">×</button>` },
          ]} />`}
      <//>
      ${extras?.ruleSet}

      <${Fold} id="quick" title="Quick rules" open=${false}>
        <div class="row">${PRESETS.map((p) => {
          const key = ruleKey(p.rule);
          const used = colorModeOf(view) === "group" && rules.some((r) => !r.disabled && r.target !== "flows" && ruleKey(r) === key);
          const fill = used ? colorOf(key) : null;
          return html`<button style=${used ? { background: fill, borderColor: fill, color: textOn(fill) } : null}
            title=${emptyPresets.includes(p.label) ? NO_MATCH : used ? "In the active rules, in this colour" : undefined}
            onClick=${() => add(p.rule)}>${emptyPresets.includes(p.label) ? "⚠ " : ""}${p.label}</button>`;
        })}</div>
      <//>

      <${Fold} id="new" title=${editIndex !== null ? "Edit rule" : "New rule"} open=${false} force=${editIndex !== null} innerRef=${form}>
      <div class="row">
        <span class="segmented" role="group" aria-label="What the rule groups">
          <button class=${!flows ? "primary" : ""} aria-pressed=${!flows} disabled=${editIndex !== null} title="Rule on processes" onClick=${() => chooseTarget("processes")}>Processes</button>
          <button class=${flows ? "primary" : ""} aria-pressed=${flows} disabled=${editIndex !== null} title="Rule on elementary flows" onClick=${() => chooseTarget("flows")}>Elementary flows</button>
        </span>
      </div>
      ${kind === "named" ? html`
        <div class="row"><input placeholder="Group name" value=${name} onInput=${(e) => setName(e.target.value)} aria-label="Group name" /></div>
        ${queryLocked
          ? html`<p class="note">This group was made from selected rows: only its name can be changed here.</p>`
          : html`<${RuleQuery} draft=${draft} setDraft=${setDraft} read=${read} fields=${fields} flows=${flows} />`}
        ${flows && ownerLocked && html`<p class="note">Its owning process query cannot be shown here: it is kept as it is.</p>`}
        ${flows && !queryLocked && !ownerLocked && (ownerDraft
          ? html`
            <div class="owner-query" role="group" aria-label="Owning process">
              <div class="row"><span class="view-group-label" title="Only the emissions of the processes that match">Of processes</span>
                <button onClick=${() => setOwnerDraft(null)} aria-label="Any process" title="Any process">×</button></div>
              <${RuleQuery} draft=${ownerDraft} setDraft=${setOwnerDraft} read=${ownerRead} fields=${info.query_fields} flows=${false} />
            </div>`
          : html`<div class="row"><button onClick=${() => setOwnerDraft(newDraft())} title="Only the emissions of some processes">+ Owning process</button></div>`)}
        ${preview?.error && !queryLocked && html`<p class="note query-error" role="alert">${preview.error}</p>`}
        ${preview && !preview.error && !queryLocked && html`<p class="note" title=${preview.results.slice(0, 3).map((r) => `${r.name} (${r.location})`).join("; ") + (preview.total > 3 ? "…" : "")}>${usesExchange(predicate)
          ? `Matches ${preview.total} ${flows ? "flows" : "processes"}, where their exchange matches. In the rule contribution (By rule, in a tab's Impacts panel) it takes what goes through the exchanges it matches.`
          : `Matches ${preview.total} ${flows ? "flows" : "processes"}`}</p>`}
      ` : html`
        <div class="row"><select value=${by} onChange=${(e) => setBy(e.target.value)} aria-label="Group by field">
          ${(flows ? info.flow_query_fields : info.group_by_fields).map((f) => html`<option value=${f}>${fieldLabel(f, flows)}</option>`)}
        </select></div>`}
      <div class="row">
        ${editIndex !== null
          ? html`<button class="primary" disabled=${broken} onClick=${saveEdit}>Save rule</button><button onClick=${stopEdit}>Cancel</button>`
          : html`<button class="primary" disabled=${broken} onClick=${addCustom}>Add rule</button>`}
      </div>
      <//>
    </div>`;
}

// The key of a rule: its name, or the field of a group-by rule (its colour goes by it)
const ruleKey = (r) => r.by || r.name;
// The named rules as the analyses take them: groups of processes, groups of flows (renamed when the name is taken by a
// group of processes), the names of all of them in the order of the rules, and the rule of each group (``ruleOf``: the
// colour of a group is its rule's, whatever its name)
function namedGroups(rules) {
  // a rule on the exchange that brings a row in (avoided products, amounts…) takes the impacts that go through the
  // exchanges it matches
  const active = rules.filter((r) => r.predicate && !r.disabled);
  const groups = Object.fromEntries(active.filter((r) => r.target !== "flows").map((r) => [r.name, r.predicate]));
  const nameOf = (r) => (r.target === "flows" && r.name in groups ? `${r.name} (flows)` : r.name);
  const flowGroups = Object.fromEntries(active.filter((r) => r.target === "flows").map((r) => [nameOf(r), r.predicate]));
  // A flow rule can be on the emissions of some processes only: its predicate on the processes that emit
  const flowOwners = Object.fromEntries(active.filter((r) => r.target === "flows" && r.owner).map((r) => [nameOf(r), r.owner]));
  return { groups, flowGroups, flowOwners, order: active.map(nameOf), ruleOf: Object.fromEntries(active.map((r) => [nameOf(r), ruleKey(r)])) };
}

// The palette of the colours of the rules: a menu (``MenuSelect``), with the first colours of the one chosen. A colour picked on a rule makes
// the palette "Custom" (choosing a palette again clears the colours picked); "Add palette…" makes one of the user's own.
function PaletteSwitch({ palette, setPalette, palettes, addPalette, customized }) {
  const all = { ...RULE_PALETTES, ...Object.fromEntries(Object.entries(palettes).map(([n, colors]) => [n, { label: n, hint: "Your palette", colors }])) };
  const current = all[palette] || RULE_PALETTES.auto;
  const [adding, setAdding] = useState(null);  // the palette being made: { name, colors }
  const choose = (value) => {
    if (value === "__add__") { setAdding({ name: "", colors: PALETTE.slice(0, 5) }); return; }
    if (value !== "__custom__") setPalette(value);
  };
  const strip = (colors) => (colors || [0, 60, 120, 180, 240, 300].map((h) => `hsl(${h} 55% 52%)`)).slice(0, 8);
  return html`
    <div class="view-group" role="group" aria-label="Palette of the rules">
      <span class="view-group-label">Colours</span>
      <${MenuSelect} className="palette-menu" label="Palette of the rules" title=${customized ? "Colours picked on rules" : current.hint}
        value=${customized ? "__custom__" : palette} onChange=${choose}
        options=${[...(customized ? [{ value: "__custom__", label: "Custom", title: "Colours picked on rules" }] : []),
          ...Object.entries(all).map(([key, q]) => ({ value: key, label: q.label, title: q.hint }))]}
        extra=${[{ separator: true }, { label: "Add palette…", title: "A palette of your own colours", run: () => choose("__add__") }]} />
      <span class="palette-strip" aria-hidden="true">${strip(current.colors).map((c) => html`<i style=${{ background: c }}></i>`)}</span>
    </div>
    ${adding && html`
      <div class="view-group palette-form" role="group" aria-label="New palette">
        <input placeholder="Name" value=${adding.name} onInput=${(e) => setAdding({ ...adding, name: e.target.value })} aria-label="Name of the palette" />
        ${adding.colors.map((c, i) => html`<input type="color" class="swatch" key=${i} value=${colorHex(c)} aria-label=${`Colour ${i + 1}`}
          onInput=${(e) => setAdding({ ...adding, colors: adding.colors.map((x, j) => (j === i ? e.target.value : x)) })} />`)}
        <button onClick=${() => setAdding({ ...adding, colors: [...adding.colors, PALETTE[adding.colors.length % PALETTE.length]] })} title="One more colour" aria-label="One more colour">+</button>
        <button class="primary" disabled=${!adding.name.trim()} onClick=${() => { addPalette(adding.name.trim(), adding.colors); setAdding(null); }}>Add</button>
        <button onClick=${() => setAdding(null)}>Cancel</button>
      </div>`}`;
}

// The Rules panel keeps these next to its rules (the rule set edited, whether it is the default, the colours picked),
// made where the picks is known
const ruleExtras = (picks) => ({
  pickColor: picks.pickColor,
  ruleSet: html`<div class="view-group rule-set-bar" role="group" aria-label="Rule set">
    <span class="view-group-label">Rule set</span><${SetMenu} picks=${picks} /><${Popover} text=${RULE_SET_TIP} label="What a rule set is" />
    ${picks.set === picks.defaultSet ? html`<span class="tag-chip" title="Views use this set unless another is chosen in them">default</span>`
      : html`<button class="link" onClick=${picks.useByDefault} title=${`The default is ${picks.defaultSet}`}>Use by default</button>`}
  </div>`,
});
// The rule set a view applies: the default one (followed when it changes) or one chosen here (``value``, null: default)
function RuleSetSelect({ picks, value, onChange }) {
  const chosen = value && value in picks.sets ? value : "";
  return html`<${MenuSelect} className="rule-set-menu" label="Rule set of this view" title=${RULE_SET_TIP} value=${chosen}
    onChange=${(name) => onChange(name || null)}
    options=${[{ value: "", label: `Default (${picks.defaultSet})` }, ...Object.keys(picks.sets).map((name) => ({ value: name, label: name }))]} />`;
}

// The rule sets of the workspace: the one in use, new / copy / rename / delete. ``note``: what a change here applies to.
function SetMenu({ picks, onEdit }) {
  const names = Object.keys(picks.sets);
  const ask = (text, value = "") => { const name = window.prompt(text, value); return name && name.trim() ? name.trim() : null; };
  const rules = (n) => `${n} ${n === 1 ? "rule" : "rules"}`;
  return html`<${MenuSelect} className="rule-set-menu" label="Rule set" title=${RULE_SET_TIP} value=${picks.set}
    options=${names.map((name) => ({ value: name, label: name, hint: rules(picks.sets[name].length) }))} onChange=${(name) => picks.chooseSet(name)}
    extra=${[
      { separator: true },
      { label: "New…", title: "A new rule set, empty", run: () => { const n = ask("Name of the new rule set"); if (n) picks.addSet(n, false); } },
      { label: "Copy…", title: "A new rule set with the rules of this one", run: () => { const n = ask("Name of the copy", `${picks.set} copy`); if (n) picks.addSet(n, true); } },
      { label: "Rename…", run: () => { const n = ask("New name of the rule set", picks.set); if (n && n !== picks.set) picks.renameSet(n); } },
      { label: "Delete…", danger: true, disabled: names.length < 2, title: names.length < 2 ? "The only rule set: make another first" : "Delete this rule set",
        run: () => window.confirm(`Delete the rule set ${picks.set}? The views that use it go to the default set.`) && picks.deleteSet() },
      ...(onEdit ? [{ separator: true }, { label: `Edit the rules of ${picks.set}…`, run: onEdit }] : []),
    ]} />`;
}
