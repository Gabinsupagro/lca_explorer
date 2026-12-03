// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Small controls: `NumberInput`, `RenameInput`, `Chart`, `Fold` (section), `PanelBar`, `TabButton`, `useSettled`, `useKeptScroll`, `usePanelScroll`.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { html } from "./html.js";
import { count, fmtAxis } from "./format.js";
import { loadPreference, savePreference } from "./prefs.js";
import { cssVar, PALETTE } from "./colors.js";
import { Chevron, PanelIcon } from "./icons.js";
import { useTip } from "./overlays.js";

export {
  baseOption, Chart, Fold, NumberInput, PANEL_TIPS, PanelBar, RenameInput, useKeptScroll, usePanelScroll, useSettled
};

// Inline editor of a row's name: Enter or leaving the field saves, Esc cancels; an empty
// name goes back to the original one
function RenameInput({ value, renamed, onDone }) {
  const input = useRef(null);
  const done = useRef(false);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const finish = (name) => { if (!done.current) { done.current = true; onDone(name); } };
  return html`
    <input class="rename" ref=${input} value=${value} aria-label="New name"
      onClick=${(e) => e.stopPropagation()} onMouseDown=${(e) => e.stopPropagation()}
      onKeyDown=${(e) => { if (e.key === "Enter") finish(e.target.value); else if (e.key === "Escape") { e.stopPropagation(); finish(null); } }}
      onBlur=${(e) => finish(e.target.value)} />
    ${renamed && html`<button class="rename-reset" title="Back to the original name" aria-label="Reset the name"
      onMouseDown=${(e) => { e.preventDefault(); e.stopPropagation(); }}
      onClick=${(e) => { e.stopPropagation(); finish(""); }}>↺</button>`}`;
}
// ---------------------------------------------------------------- number input
// Applies the value while typing (after a short pause), not only on blur/Enter
function NumberInput({ value, onValue, min, max, step, delay = 400, ...props }) {
  const [text, setText] = useState(String(value));
  const timer = useRef(null);
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]);
  function commit(raw) {
    clearTimeout(timer.current);
    const x = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(x)) return;
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, x));
    if (clamped !== value) onValue(clamped);
  }
  return html`<input type="number" value=${text} min=${min} max=${max} step=${step} ...${props}
    onInput=${(e) => { const raw = e.target.value; setText(raw); clearTimeout(timer.current); timer.current = setTimeout(() => commit(raw), delay); }}
    onChange=${(e) => commit(e.target.value)}
    onBlur=${() => setText(String(value))} />`;
}

// ---------------------------------------------------------------- chart
// ``exportRef``: where the chart is given to its export menu
function Chart({ option, height = 420, onClick, exportRef }) {
  const ref = useRef(null);
  const chart = useRef(null);
  const clickHandler = useRef(onClick);
  clickHandler.current = onClick;
  useEffect(() => {
    chart.current = echarts.init(ref.current);
    if (exportRef) exportRef.current = chart.current;
    chart.current.on("click", (e) => clickHandler.current?.(e));
    const observer = new ResizeObserver(() => chart.current.resize());
    observer.observe(ref.current);
    return () => { observer.disconnect(); if (exportRef) exportRef.current = null; chart.current.dispose(); };
  }, []);
  useEffect(() => { chart.current?.setOption(option, true); }, [option]);
  return html`<div class="chart" style=${{ height: `${height}px` }} ref=${ref}></div>`;
}

function baseOption() {
  const text = cssVar("--text"), muted = cssVar("--muted"), border = cssVar("--border");
  return {
    color: PALETTE,
    textStyle: { color: text, fontFamily: cssVar("--font") },
    grid: { left: 8, right: 64, top: 36, bottom: 8, containLabel: true },
    tooltip: { trigger: "item", confine: true },
    xAxis: { axisLabel: { color: muted, formatter: fmtAxis, hideOverlap: true }, splitLine: { lineStyle: { color: border } } },
    yAxis: { axisLabel: { color: text }, axisLine: { lineStyle: { color: border } } },
  };
}

// A tab whose name has its explanation in a popover
function TabButton({ tip, children, ...props }) {
  const [tipProps, popover] = useTip(tip, false);
  return html`<button ...${props} ...${tipProps}>${children}</button>${popover}`;
}
// ---------------------------------------------------------------- panels of a process window: charts and contributions
// What each panel shows, in a popover on its name (the Impacts panel's sub-panels, the left sidebar's tabs)
const PANEL_TIPS = {
  characterisation: "The process's total impacts in each model shown, per unit of its product, and the share of each row of the tree in them.",
  chart: "What each process of the product system adds by its own emissions, wherever it is in the tree.",
  flows: "Which substances drive the score, and which processes emit them.",
  missing: "The flows of the inventory that the main model has no factor for: what the score leaves out, and which another model characterises.",
  groups: "Group processes by your own criteria, beyond how individual flow or process contribute.",
  processes: "The processes of the project: search them, open one in a tab (double-click) or in a floating window (right-click).",
  biosphere: "The elementary flows of the project: search them, open one in a tab (double-click) or in a floating window (right-click).",
  methods: "The indicator of the tree and charts, and the ones to show together.",
  changes: "The changes staged in the project: review them, preview them, update Brightway.",
  global: "The score split by your rules over the whole product system, to see what each rule weighs.",
};

// A **section** of a panel or a dialog (docs/glossary.md), as the sections of ``ListView``: a header bar, its title
// then the chevron (down: open), ``count`` only while folded, ``actions`` at the right of the bar, the open content in a
// box joined to the bar. → unfolds it, ← folds it (on its header). ``force`` keeps it open (a rule being edited). Open
// or folded is kept per ``id`` in the browser (``fold.<id>``), or by the owner: ``shown`` / ``setShown(open)``.
function Fold({ id, title, open = true, force = false, count, actions, innerRef, className = "", shown: given, setShown, tip, children }) {
  const [on, setOn] = useState(() => { const v = id ? loadPreference(`fold.${id}`, "") : ""; return v === "" ? open : v === "1"; });
  const shown = (given ?? on) || force;
  const set = (next) => {
    if (force) return;
    if (setShown) setShown(next);
    else { setOn(next); if (id) savePreference(`fold.${id}`, next ? "1" : "0"); }
  };
  const keys = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.key === "ArrowRight" && !shown) || (e.key === "ArrowLeft" && shown)) { e.preventDefault(); e.stopPropagation(); set(!shown); }
  };
  return html`
    <section class=${`fold ${shown ? "open" : ""} ${className}`} ref=${innerRef}>
      <h3 class="fold-head">
        <button type="button" class="fold-toggle" onClick=${() => set(!shown)} onKeyDown=${keys} aria-expanded=${shown} title=${tip || (shown ? "Fold" : "Unfold")}>
          ${title}<${Chevron} open=${shown} />${!shown && count != null && count !== "" && html`<span class="muted section-count">${count}</span>`}</button>
        ${actions && html`<span class="fold-actions">${actions}</span>`}
      </h3>
      ${shown && html`<div class="fold-body">${children}</div>`}
    </section>`;
}

// A value that follows ``value`` once it has stopped changing for ``ms`` (what is typed in a search)
function useSettled(value, ms = 250) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

// The scroll events of the element of ``ref`` (``capture``: also those of the elements in it), to ``listen``; the element
// may come later than the component (once its data are read), or be another
function useListener(ref, listen, capture) {
  const on = useRef(null);
  useEffect(() => {
    if (on.current === ref.current) return;
    on.current?.removeEventListener("scroll", listen, capture);
    on.current = ref.current;
    on.current?.addEventListener("scroll", listen, capture);
  });
  useEffect(() => () => on.current?.removeEventListener("scroll", listen, capture), []);
}

// Where a view hidden by ``display: none`` stood in each of its scrolling parts (a docked window behind another tab, a
// panel of the left sidebar not shown, a panel of a window not shown): the browser forgets it, so it is noted as they
// scroll and given back when the view shows again. ``box``: the ref of the view's element; ``shown``: what is shown
// (falsy: hidden), the scrolls given back each time it changes to another shown value. Several views may share the
// element (the panels of a sidebar): each scrolling element is kept on its own.
function useKeptScroll(box, shown) {
  const kept = useRef(new Map());  // scrolling element → [top, left]
  const showing = useRef(shown);
  showing.current = shown;
  const note = useRef((e) => {
    const t = e.target;
    if (showing.current && t instanceof Element && t.isConnected && t.offsetParent !== null) kept.current.set(t, [t.scrollTop, t.scrollLeft]);
  });
  useListener(box, note.current, true);
  useLayoutEffect(() => {
    if (!shown) return;
    for (const [t, [top, left]] of kept.current) {
      if (!t.isConnected) { kept.current.delete(t); continue; }
      if (t.offsetParent === null) continue;  // still hidden (another panel of the same element)
      if (t.scrollTop !== top) t.scrollTop = top;
      if (t.scrollLeft !== left) t.scrollLeft = left;
    }
  }, [shown]);
}

// The panels of a window share one scrolling body (``body``: its ref): each panel shown again is where it was left
// (``shown``: the panel's id); another object (``of``) starts them all from the top.
function usePanelScroll(body, shown, of) {
  const places = useRef({});
  const panel = useRef(shown);
  const going = useRef(false);  // on its way back to a place (its content still coming): the scrolls are not noted
  panel.current = shown;
  const note = useRef((e) => {
    const el = e.currentTarget;
    if (!going.current && el.offsetParent !== null) places.current[panel.current] = el.scrollTop;
  });
  useListener(body, note.current, false);
  useLayoutEffect(() => { places.current = {}; }, [of]);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return undefined;
    going.current = true;
    const stop = scrollBack(el, places.current[shown] || 0, () => { going.current = false; });
    return () => { stop(); going.current = false; };
  }, [shown, of]);
}
// Scrolls ``el`` back to ``top``, again at each frame while its content is still too short for it (a panel whose rows are
// read, a chart drawn), for 3 s at most; a wheel, a press or a key of the user stops it. ``done()`` once it stops; returns
// what stops it at once
function scrollBack(el, top, done) {
  let frame = 0;
  const until = performance.now() + 3000;
  const input = ["wheel", "pointerdown", "keydown", "touchstart"];
  const stop = () => { cancelAnimationFrame(frame); input.forEach((n) => el.removeEventListener(n, stop)); done(); };
  const step = () => {
    el.scrollTop = top;
    if (Math.abs(el.scrollTop - top) <= 1 || performance.now() > until) { stop(); return; }
    frame = requestAnimationFrame(step);
  };
  input.forEach((n) => el.addEventListener(n, stop, { passive: true }));
  step();
  return stop;
}

// The one panel bar: the panels of a window or a sidebar, or the sub-panels of a panel. ``panels``: { id, label,
// count, icon, tip }; ← → choose the previous or the next panel, the focus staying on the bar (``onKeyDown``: keys of the
// bar's own, before those: ↓ into the panel). Too narrow for the names, it shows the icons (each name in its tooltip).
// ``tools``: buttons at its end; ``barRef``: the bar's element. ``vertical``: the bar stands at the left edge, always as
// icons (the left sidebar's, as VS Code's activity bar), ↑ ↓ between its panels; ``shown``: false while its panel is
// hidden (no icon marked as the one shown).
function PanelBar({ panels, current, setCurrent, label = "Panels", className = "", sub = false, barRef, onKeyDown, tools, vertical = false, shown = true }) {
  const own = useRef(null);
  const bar = barRef || own;
  const [narrow, setNarrow] = useState(false);
  const need = useRef(0);  // the width the names take, measured while they show
  const names = panels.map((p) => `${p.label}${p.count ?? ""}`).join("|");
  useLayoutEffect(() => { setNarrow(false); }, [names]);  // other names: measured again
  useLayoutEffect(() => {
    const list = bar.current?.querySelector(".panel-bar-list");
    if (!list || vertical) return;
    const fit = () => {
      if (!narrow) { need.current = list.scrollWidth; if (list.scrollWidth > list.clientWidth + 1) setNarrow(true); }
      else if (list.clientWidth >= need.current) setNarrow(false);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(list);
    return () => observer.disconnect();
  }, [narrow, names]);
  const keys = (e) => {
    onKeyDown?.(e);
    if (!e.defaultPrevented) tabKeys(panels.map((p) => p.id), current, setCurrent, vertical)(e);
  };
  const icons = narrow || vertical;
  return html`
    <div class=${`panel-bar ${sub ? "sub-panel-bar" : ""} ${icons ? "narrow" : ""} ${vertical ? "vertical" : ""} ${className}`} ref=${bar}>
      <div class="panel-bar-list" role="tablist" aria-label=${label} aria-orientation=${vertical ? "vertical" : undefined} onKeyDown=${keys}>
        ${panels.map((p) => {
          const active = p.id === current && shown;
          const name = p.count !== undefined && p.count !== null ? `${p.label} · ${p.count}` : p.label;
          const props = { key: p.id, role: "tab", "aria-selected": active, tabindex: p.id === current ? 0 : -1, class: active ? "active" : "",
            "aria-label": icons ? name : undefined, onClick: () => setCurrent(p.id) };
          const content = icons ? html`<${PanelIcon} name=${p.icon} />${p.count !== undefined && p.count !== null && html`<span class="panel-count">${p.count}</span>`}` : name;
          // a vertical bar's tip is the browser's, beside the pointer (a popover under an icon would cover the next ones)
          return p.tip && !vertical ? html`<${TabButton} ...${props} tip=${icons ? `${name}: ${p.tip}` : p.tip}>${content}<//>`
            : html`<button ...${props} title=${icons ? (p.tip ? `${name}: ${p.tip}` : name) : undefined}>${content}</button>`;
        })}
      </div>
      ${tools}
    </div>`;
}
// ←/→ on a panel bar (↑/↓ on a vertical one): the previous or the next panel, the focus staying on the bar
const tabKeys = (ids, current, setCurrent, vertical = false) => (e) => {
  const [back, on] = vertical ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
  if ((e.key !== back && e.key !== on) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  e.preventDefault();
  e.stopPropagation();
  const next = ids[(ids.indexOf(current) + (e.key === on ? 1 : -1) + ids.length) % ids.length];
  const bar = e.currentTarget;
  setCurrent(next);
  setTimeout(() => bar.querySelector("button.active")?.focus(), 0);
};
