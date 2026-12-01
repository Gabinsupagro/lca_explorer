// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The server: the project open (`PROJECT`, `API_BASE`), requests and their cache (`request`, `useRequest`, `useGet`), the exchanges stamp, the page's lifetime pings, going to another page (`goTo`, `openProject`).
import { useEffect, useState } from "preact/hooks";

export {
  activityOf, bumpExchangesStamp, clearAnswers, exchangesStamp, goTo, openProject, PROJECT, request, serverRequest,
  SOURCE_URL, STORAGE_KEY, useGet, useRequest
};

// The server serves each project open (or model made from files) under /db/<key>/, its built database
// (server.create_server)
const PROJECT = location.pathname.match(/^\/db\/([^/]+)/)?.[1] ?? null;
const API_BASE = PROJECT ? `/db/${PROJECT}` : "";
const STORAGE_KEY = PROJECT ? `lca_viewer.view.${PROJECT}` : "lca_viewer.view";
// Where the source of this version is (GNU AGPL, section 13): a modified version run for others must link to its own source
const SOURCE_URL = "https://github.com/Phurga/lca_explorer";

// ---------------------------------------------------------------- helpers
// The API of the project open (under /db/<key>/)
// The calculations that only read the model (the rows of a tree, the contributions, the comparison) keep their answer
// for the same question: a panel opened again, or a comparison of what a tab already shows, does not calculate again.
// ``clearAnswers`` when the model changes.
const CACHED = /^\/api\/(rows|global|global\/contributors|flows|flows\/contributors|flows\/of-process|flows\/uncharacterised|compare)$/;
const answers = new Map();  // question -> { promise, value }
const clearAnswers = () => answers.clear();
// A database opens once its results are solved, while its build still reads the exchanges (comments, uncertainty,
// pedigree): bumped when they have arrived, so that the panels showing exchanges ask again
let exchangesStamp = 0;
const bumpExchangesStamp = () => { exchangesStamp += 1; };
function request(url, body) {
  const full = url.startsWith("/api/") ? API_BASE + url : url;
  if (body === undefined || !CACHED.test(url)) return serverRequest(full, body);
  const key = full + JSON.stringify(body);
  let entry = answers.get(key);
  if (entry) { answers.delete(key); answers.set(key, entry); return entry.promise; }  // the most recent last
  entry = { promise: null, value: undefined };
  entry.promise = serverRequest(full, body).then((value) => { entry.value = value; return value; }, (e) => { answers.delete(key); throw e; });
  answers.set(key, entry);
  if (answers.size > 120) answers.delete(answers.keys().next().value);
  return entry.promise;
}
// The answer to a question already asked, at once (undefined: not yet)
const peek = (url, body) => (body ? answers.get((url.startsWith("/api/") ? API_BASE + url : url) + JSON.stringify(body))?.value : undefined);
// The answer of the server to ``body`` (asked again when it changes; null: nothing asked), for a component: { data, error }.
// The last answer stays while the next one comes; one asked before is there at once.
function useRequest(url, body) {
  const key = body ? JSON.stringify(body) : null;
  const [state, setState] = useState(() => ({ data: body ? peek(url, body) ?? null : null, error: null }));
  useEffect(() => {
    if (!body) { setState({ data: null, error: null }); return; }
    let live = true;
    setState((s) => ({ ...s, error: null }));
    request(url, body).then((data) => live && setState({ data, error: null }), (e) => live && setState((s) => ({ ...s, error: e.message })));
    return () => { live = false; };
  }, [url, key]);
  return state;
}

// The server's own API (projects open, Projects)
async function serverRequest(url, body) {
  const options = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  const response = await fetch(url, options);
  if (!response.ok) {
    let detail = await response.text();
    try { detail = JSON.parse(detail).detail ?? detail; } catch { /* not JSON */ }
    if ((response.status === 404 && detail === "Not Found") || response.status === 405) {  // an unknown route
      detail = `The server does not know this request (${detail}). It is probably running older code: restart it.`;
    }
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return response.json();
}

// Started on your own computer (lca_explorer), the server stops with its last tab (see lifetime.py): each tab says it
// is open every 10 s, and whether it is hidden (the server then waits longer for the next time: browsers slow the
// timers of hidden tabs), and closing one asks first. The pings come from a worker: a dialog (confirm) or a long
// calculation holds up the page's own timers, not the worker's. ``leaving``: the page goes to another of its own pages
// (no question then); ``unreachable``: the last ping failed (no question either; the next ping tries again: one that
// fails, on waking up for instance, does not silence the tab).
let leaving = false, unreachable = false;
const goTo = (url) => { leaving = true; location.href = url; };
const LIFETIME = fetch("/api/app").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
const TAB = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const PINGS = `let url = "", hidden = false;
const ping = () => url && fetch(url + (hidden ? "&hidden=1" : ""), { method: "POST" })
  .then((r) => postMessage(r.ok), () => postMessage(false));
onmessage = (e) => { ({ url, hidden } = e.data); if (e.data.now) ping(); };
setInterval(ping, 10000);`;
LIFETIME.then(({ stops_with_browser }) => {
  if (!stops_with_browser) return;
  const url = `${location.origin}/api/tab/alive?tab=${TAB}`;
  let worker = null;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([PINGS], { type: "text/javascript" })));
    worker.onmessage = (e) => { unreachable = !e.data; };
  } catch { /* no worker: the page pings itself */ }
  // ``now``: ping at once (a tab going hidden does not: a tab that closes says nothing more than its goodbye)
  const alive = (now = true) => {
    if (worker) worker.postMessage({ url, hidden: document.hidden, now });
    else if (now) fetch(url + (document.hidden ? "&hidden=1" : ""), { method: "POST" })
      .then((r) => { unreachable = !r.ok; }, () => { unreachable = true; });
  };
  alive();
  if (!worker) setInterval(alive, 10000);
  addEventListener("visibilitychange", () => alive(!document.hidden));
  addEventListener("pageshow", (e) => { if (e.persisted) { leaving = false; alive(); } });  // back from the history
  addEventListener("pagehide", () => navigator.sendBeacon(`/api/tab/bye?tab=${TAB}`));
  // The browser's own question (its words: a page cannot choose them)
  addEventListener("beforeunload", (e) => { if (!leaving && !unreachable) { e.preventDefault(); e.returnValue = ""; } });
});

const openProject = (key) => goTo(`/db/${encodeURIComponent(key)}/`);
const activityOf = (index, method) => request(`/api/activity/${index}?method=${method}`);

// A GET of the server for a component, when ``enabled``: { data, error } (the last answer stays while the next comes)
function useGet(url, enabled = true) {
  const [state, setState] = useState({ data: null, error: null, url: null });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setState((s) => ({ ...s, error: null }));
    request(url).then((data) => live && setState({ data, error: null, url }), (e) => live && setState((s) => ({ ...s, error: e.message })));
    return () => { live = false; };
  }, [url, enabled]);
  return state.url === url ? state : { data: null, error: state.error };
}
