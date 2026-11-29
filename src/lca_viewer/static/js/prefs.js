// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Preferences kept in the browser: `loadPreference`, `savePreference`, `loadOption`, `saveOption`; the app settings (the
// *Settings* dialog): `loadSetting`, `saveSetting`; the defaults saved for the lists (`default.<name>`): `hasDefaults`,
// `clearDefaults`.
import { STORAGE_KEY } from "./api.js";

export {
  clearDefaults, hasDefaults, loadOption, loadPreference, loadSaved, loadSetting, saveOption, savePreference, saveSetting
};

// The single view saved before tabs existed (read once, to open it as the first tab)
function loadSaved() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch { return null; }
}
function loadPreference(name, fallback) {
  try { return localStorage.getItem(`lca_viewer.${name}`) || fallback; } catch { return fallback; }
}
function savePreference(name, value) {
  try { localStorage.setItem(`lca_viewer.${name}`, value); } catch { /* storage unavailable */ }
}
// An option as the preferences keep it (see DEFAULT_VIEW), back to its value (the default when it does not read)
function loadOption(key, fallback) {
  if (typeof fallback === "boolean") return loadPreference(key, fallback ? "1" : "0") === "1";
  if (typeof fallback === "string") return loadPreference(key, fallback);
  try {
    const value = JSON.parse(loadPreference(key, "null"));
    return Array.isArray(value) === Array.isArray(fallback) && value !== null ? value : fallback;
  } catch { return fallback; }
}
const saveOption = (key, value) => savePreference(key, typeof value === "boolean" ? (value ? "1" : "0") : typeof value === "string" ? value : JSON.stringify(value));
// The app settings (the Settings dialog: the defaults of a new tab and of a database opened with no picks yet), the
// same for every database: JSON under ``lca_viewer.settings.<name>``. ``null`` clears one: it is its default again.
function loadSetting(name, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(`lca_viewer.settings.${name}`) ?? "null");
    return value ?? fallback;
  } catch { return fallback; }
}
function saveSetting(name, value) {
  try {
    if (value == null) localStorage.removeItem(`lca_viewer.settings.${name}`);
    else localStorage.setItem(`lca_viewer.settings.${name}`, JSON.stringify(value));
  } catch { /* storage unavailable */ }
}
// The defaults saved for the lists (``useDefault``, filters.js): the settings named ``default.<name>``
const DEFAULT_PREFIX = "lca_viewer.settings.default.";
function savedDefaultKeys() {
  const keys = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(DEFAULT_PREFIX)) keys.push(key);
    }
  } catch { /* storage unavailable */ }
  return keys;
}
function hasDefaults() {
  return savedDefaultKeys().length > 0;
}
// Every default saved for a list is removed: the lists go back to their built-in filters and sorts
function clearDefaults() {
  for (const key of savedDefaultKeys()) {
    try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
  }
}
