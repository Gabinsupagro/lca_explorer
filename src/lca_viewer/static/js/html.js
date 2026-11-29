// SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The `html` tag of the templates (htm bound to Preact's h).
import { h } from "preact";
import htm from "htm";

export {
  html
};

const html = htm.bind(h);
