// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The folder tree of the methods library: impact models in folders by the parts of their names (`FolderTree`, `folderTree`).
import { useEffect, useMemo, useState } from "preact/hooks";
import { html } from "./html.js";
import { plural } from "./format.js";
import { loadPreference, savePreference } from "./prefs.js";
import { Chevron } from "./icons.js";
import { ListView, toggled } from "./list.js";

export {
  folderTree, FolderTree
};

const SEPARATOR = "\u001f";
const TREE_LIMIT = 400;  // rows drawn before "Show all"
const byLabel = (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" });

// The folders of ``items``, each at ``pathOf(item)`` (its last part is its own name in the folder): [{ label, folder?:
// { path, items, children }, item? }]. A folder that holds one thing only is joined to it ("climate change | GWP100").
function folderTree(items, pathOf) {
  const root = { folders: new Map(), leaves: [] };
  for (const item of items) {
    const parts = pathOf(item);
    let node = root;
    parts.slice(0, -1).forEach((part, depth) => {
      if (!node.folders.has(part)) node.folders.set(part, { label: part, path: parts.slice(0, depth + 1), folders: new Map(), leaves: [], items: [] });
      node = node.folders.get(part);
      node.items.push(item);
    });
    node.leaves.push({ label: parts[parts.length - 1], item });
  }
  const children = (node) => {
    const out = [...node.leaves];
    for (const first of node.folders.values()) {
      let folder = first;
      const labels = [folder.label];
      while (folder.folders.size === 1 && !folder.leaves.length) {
        folder = folder.folders.values().next().value;
        labels.push(folder.label);
      }
      if (!folder.folders.size && folder.leaves.length === 1) out.push({ label: [...labels, folder.leaves[0].label].join(" | "), item: folder.leaves[0].item });
      else out.push({ label: labels.join(" | "), folder: { path: folder.path, items: folder.items, children: children(folder) } });
    }
    return out.sort(byLabel);
  };
  return children(root);
}

// The impact models as a tree of folders, in a list: a folder row folds (a click, → ←, Enter), its columns summing what
// it holds. ``columns``: { key, label, kind?, width?, title?, cell(item), folder?(items) }; ``itemKey``; ``pathOf``;
// ``openKey``: where the browser keeps the folders open; ``match(item)``: what the filter box searches; ``below(item)``
// and ``folderBelow(path)``: a row drawn under a model or a folder (a form, an editor); ``onVisible(items)``: told the
// models shown; ``onFiltered(items)``: told those the filter keeps; ``tools``: beside the filter box; ``check``: a box
// before each name, { has(item), set(items, on) } (a folder's ticks all it holds)
function FolderTree({ items, pathOf, itemKey, openKey, columns, match, below, folderBelow, onUse, onVisible, onFiltered, tip, hint, tools, check, empty = "No impact model.", className = "" }) {
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState(() => { try { return new Set(JSON.parse(loadPreference(openKey, "[]"))); } catch { return new Set(); } });
  const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? items.filter((m) => { const t = match(m).toLowerCase(); return words.every((w) => t.includes(w)); }) : items;
  const tree = useMemo(() => folderTree(shown, pathOf), [items, filter]);
  // The models the filter keeps, in folders open or not, told to ``onFiltered`` when they change
  const kept = onFiltered ? shown.map(itemKey).join(SEPARATOR) : "";
  useEffect(() => { onFiltered?.(shown); }, [kept]);
  const toggle = (key, on) => {
    if (on !== undefined && open.has(key) === on) return;
    const next = toggled(open, key);
    setOpen(next);
    savePreference(openKey, JSON.stringify([...next]));
  };
  const rows = [];
  const walk = (nodes, depth) => nodes.forEach((n) => {
    if (!n.folder) { rows.push({ key: `m:${itemKey(n.item)}`, label: n.label, depth, item: n.item }); return; }
    const key = n.folder.path.join(SEPARATOR);
    const unfolded = words.length > 0 || open.has(key) || (depth === 0 && nodes.length === 1);
    rows.push({ key: `f:${key}`, folderKey: key, label: n.label, depth, folder: n.folder, unfolded });
    if (unfolded) walk(n.folder.children, depth + 1);
  });
  walk(tree, 0);
  // The models shown (those of the open folders, at most those drawn), told to ``onVisible`` when they change
  const visible = rows.slice(0, TREE_LIMIT).filter((r) => !r.folder);
  const stamp = visible.map((r) => r.key).join(SEPARATOR);
  useEffect(() => { onVisible?.(visible.map((r) => r.item)); }, [stamp]);
  const box = (r) => {
    if (!check) return "";
    const held = r.folder ? r.folder.items : [r.item];
    const ticked = held.filter(check.has).length;
    const all = ticked > 0 && ticked === held.length;
    return html`<input type="checkbox" class="tree-check" checked=${all} ref=${(el) => el && (el.indeterminate = ticked > 0 && !all)}
      aria-label=${r.folder ? `Tick the models of ${r.label}` : `Tick ${r.label}`}
      onClick=${(e) => e.stopPropagation()} onDblClick=${(e) => e.stopPropagation()} onChange=${() => check.set(held, !all)} />`;
  };
  const name = (r) => html`<span class="tree-name" style=${{ paddingLeft: `${r.depth * 16}px` }}>${box(r)}
    ${r.folder ? html`<span class="tree-chevron"><${Chevron} open=${r.unfolded} /></span><b>${r.label}</b>
      <span class="muted small">${plural(r.folder.items.length, "model")}</span>` : html`<span class="tree-chevron"></span>${r.label}`}</span>`;
  return html`
    <${ListView} columnsKey=${`${openKey}Columns`} className=${`folder-tree-list ${className}`} noun="model" rows=${rows} rowKey=${(r) => r.key} filter=${false} limit=${TREE_LIMIT}
      empty=${words.length ? "No model matching the filter." : empty} hint="" selected=${selected}
      onSelect=${(r) => { setSelected(r.key); if (r.folder) toggle(r.folderKey); }}
      rowClass=${(r) => (r.folder ? "tree-folder" : "tree-model")}
      rowProps=${(r) => (r.folder ? { "aria-expanded": r.unfolded } : {})}
      onUse=${(r) => (r.folder ? toggle(r.folderKey) : onUse?.(r.item))} onSide=${(r, right) => r.folder && toggle(r.folderKey, right)}
      below=${(r) => (r.folder ? folderBelow?.(r.folder, r.key) : below?.(r.item))}
      tools=${html`<input class="list-filter" type="search" value=${filter} placeholder="Filter the models" aria-label="Filter the models"
        onInput=${(e) => setFilter(e.target.value)} />${tools}`}
      columns=${[
        { key: "name", label: "Impact model", sort: false, value: (r) => r.label, cell: name, tip: (r) => (r.folder ? r.folder.path.join(" | ") : [tip?.(r.item), hint].filter(Boolean).join("\n")) },
        ...columns.map((c) => ({ key: c.key, label: c.label, kind: c.kind === "share" ? "gauge" : c.kind, width: c.width, title: c.title, sort: false,
          value: () => "", cell: (r) => (r.folder ? c.folder?.(r.folder, r.key) ?? "" : c.cell(r.item)) })),
      ]} />`;
}
