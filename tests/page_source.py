# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The page's script as one text, for the tests that read it (no browser): static/app.js and its modules, static/js/."""

from lca_viewer.server import STATIC

FILES = [STATIC / "app.js", *sorted((STATIC / "js").glob("*.js"))]
MODULE_START = "// SPDX-FileCopyrightText"
APP = "\n".join(path.read_text(encoding="utf-8") for path in FILES)


def body(name: str) -> str:
    """The source of a top-level function, up to the next one (or the end of its module)."""
    start = APP.index(f"\nfunction {name}(")
    ends = [i for i in (APP.find("\nfunction ", start + 1), APP.find("\n" + MODULE_START, start + 1)) if i >= 0]
    return APP[start:min(ends)] if ends else APP[start:]
