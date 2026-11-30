// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Markdown, for the descriptions of processes: `Markdown` (a text rendered), `MarkdownField` (the same, its source typed in place).
import { Fragment, h } from "preact";
import { useState } from "preact/hooks";
import { html } from "./html.js";

export {
  Markdown, MarkdownField
};

// A text of a database rendered as Markdown: headings, lists, quotes, tables, code, rules, **bold**, *italic*, links.
// Descriptions are mostly plain text, so a line break stays one, and * or _ inside a word or a formula mark nothing.
// Only elements made here are drawn: any HTML in the text shows as text, and an image as a link to it (nothing is
// loaded from outside).
const SAFE_LINK = /^(https?:\/\/|mailto:)/i;
const link = (href, content, key) => h("a", { key, href, target: "_blank", rel: "noreferrer noopener", onClick: (e) => e.stopPropagation() }, content);
const WORD = "\\p{L}\\p{N}";
// [pattern, node(match, key)]: what a line may hold, the earliest first
const INLINE = [
  [/\\([\\`*_{}[\]()#+\-.!>|])/u, (m) => m[1]],
  [/(`+)([^]*?[^`])\1(?!`)/u, (m, key) => h("code", { key }, m[2])],
  [/!?\[([^\]\n]*)\]\(\s*((?:https?:\/\/|mailto:)(?:[^\s()]|\([^\s()]*\))+)\s*\)/iu, (m, key) => link(m[2], m[1] ? inline(m[1]) : m[2], key)],
  [/https?:\/\/[^\s<>"]*[^\s<>".,;:!?'\])}]/iu, (m, key) => link(m[0], m[0], key)],
  [new RegExp(`(?<![${WORD}*])\\*\\*(?=\\S)([^]*?\\S)\\*\\*(?![${WORD}*])`, "u"), (m, key) => h("strong", { key }, inline(m[1]))],
  [new RegExp(`(?<![${WORD}_])__(?=\\S)([^]*?\\S)__(?![${WORD}_])`, "u"), (m, key) => h("strong", { key }, inline(m[1]))],
  [new RegExp(`(?<![${WORD}*])\\*(?=[^\\s*])([^*\\n]*?[^\\s*])\\*(?![${WORD}*])`, "u"), (m, key) => h("em", { key }, inline(m[1]))],
  [new RegExp(`(?<![${WORD}_])_(?=[^\\s_])([^\\n]*?[^\\s_])_(?![${WORD}_])`, "u"), (m, key) => h("em", { key }, inline(m[1]))],
];
function inline(text) {
  const out = [];
  let rest = text;
  while (rest) {
    let best = null;
    for (const [pattern, node] of INLINE) {
      const m = pattern.exec(rest);
      if (m && (!best || m.index < best.m.index)) best = { m, node };
    }
    if (!best) break;
    if (best.m.index) out.push(rest.slice(0, best.m.index));
    out.push(best.node(best.m, out.length));
    rest = rest.slice(best.m.index + best.m[0].length);
  }
  if (rest) out.push(rest);
  return out;
}
// Lines of one block, a line break between them
const lines = (list) => list.map((l, i) => h(Fragment, { key: i }, i ? h("br", null) : null, inline(l)));

const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^ {0,3}(```|~~~)/;
const QUOTE = /^ {0,3}>\s?/;
const ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/;
const DIVIDER = /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*(:?-{2,}:?)?\s*\|?\s*$/;
const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
// Does a block start here, in the middle of a paragraph? (A numbered line does only when it starts a list at 1.)
const interrupts = (line) => HEADING.test(line) || RULE.test(line) || FENCE.test(line) || QUOTE.test(line) || /^\s*([-*+•]|1[.)])\s+/.test(line);

// The list items from ``at`` indented as the first one (those further in belong to the item above them)
function list(items, at = 0) {
  const { indent, ordered, start } = items[at];
  const children = [];
  let i = at;
  while (i < items.length && items[i].indent >= indent && !(items[i].indent === indent && items[i].ordered !== ordered)) {
    const item = items[i];
    const content = [lines(item.text)];
    i++;
    while (i < items.length && items[i].indent > indent) {
      const [node, next] = list(items, i);
      content.push(node);
      i = next;
    }
    children.push(h("li", { key: children.length }, content));
  }
  return [h(ordered ? "ol" : "ul", { key: at, start: ordered && start !== 1 ? start : undefined }, children), i];
}
function blocks(text) {
  const all = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  const push = (tag, props, children) => out.push(h(tag, { key: out.length, ...props }, children));
  while (i < all.length) {
    const line = all[i];
    let m;
    if (!line.trim()) { i++; }
    else if ((m = FENCE.exec(line))) {
      const code = [];
      for (i++; i < all.length && !all[i].trim().startsWith(m[1]); i++) code.push(all[i]);
      i++;
      push("pre", null, h("code", null, code.join("\n")));
    } else if ((m = HEADING.exec(line))) { push(`h${Math.min(6, m[1].length + 4)}`, null, inline(m[2])); i++; }
    else if (RULE.test(line)) { push("hr", null); i++; }
    else if (QUOTE.test(line)) {
      const quoted = [];
      for (; i < all.length && QUOTE.test(all[i]); i++) quoted.push(all[i].replace(QUOTE, ""));
      push("blockquote", null, blocks(quoted.join("\n")));
    } else if (line.includes("|") && DIVIDER.test(all[i + 1] || "")) {
      const head = cells(line), body = [];
      for (i += 2; i < all.length && all[i].includes("|"); i++) body.push(cells(all[i]));
      push("table", null, [h("thead", null, h("tr", null, head.map((c) => h("th", null, inline(c))))),
        h("tbody", null, body.map((row) => h("tr", null, row.map((c) => h("td", null, inline(c))))))]);
    } else if (ITEM.test(line)) {
      const items = [];
      for (; i < all.length; i++) {
        const found = ITEM.exec(all[i]);
        if (found) items.push({ indent: found[1].length, ordered: /\d/.test(found[2]), start: parseInt(found[2], 10), text: [found[3]] });
        else if (all[i].trim() && /^\s+/.test(all[i])) items[items.length - 1].text.push(all[i].trim());  // an item going on
        else break;
      }
      for (let at = 0; at < items.length;) {
        const [node, next] = list(items, at);
        out.push(h(Fragment, { key: out.length }, node));
        at = next;
      }
    } else {
      const paragraph = [line];
      for (i++; i < all.length && all[i].trim() && !interrupts(all[i]); i++) paragraph.push(all[i]);
      push("p", null, lines(paragraph));
    }
  }
  return out;
}

function Markdown({ text, className = "" }) {
  return html`<div class=${`markdown ${className}`}>${blocks(text)}</div>`;
}

// A description of a window being edited: shown rendered, as it is read; a click (Enter) turns it into its source,
// typed in place (``onValue(text)`` at each keystroke), until it is left
function MarkdownField({ value, onValue, label, placeholder }) {
  const [typing, setTyping] = useState(false);
  const grow = (el) => { el.style.height = "auto"; el.style.height = `${el.scrollHeight + 2}px`; };
  if (!typing) {
    return html`<div class="markdown-field" tabindex="0" role="button" aria-label=${`Edit ${label}`} title=${`${label}: click to edit (Markdown)`}
      onClick=${(e) => { if (!e.target.closest("a") && !String(window.getSelection())) setTyping(true); }}
      onKeyDown=${(e) => { if (e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); e.stopPropagation(); setTyping(true); } }}>
      ${value?.trim() ? html`<${Markdown} text=${value} />` : html`<p class="muted">${placeholder || `${label}…`}</p>`}</div>`;
  }
  return html`<textarea class="field text-field" aria-label=${label} placeholder=${placeholder} value=${value ?? ""}
    ref=${(el) => { if (el && !el.dataset.started) { el.dataset.started = "1"; grow(el); el.focus({ preventScroll: true }); } }}
    onInput=${(e) => { grow(e.target); onValue(e.target.value); }} onBlur=${() => setTyping(false)}
    onClick=${(e) => e.stopPropagation()} onMouseDown=${(e) => e.stopPropagation()} onContextMenu=${(e) => e.stopPropagation()}
    onKeyDown=${(e) => { e.stopPropagation(); if (e.key === "Escape") e.target.blur(); }}></textarea>`;
}
