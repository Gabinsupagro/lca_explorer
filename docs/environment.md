# Development environment

- [uv](https://docs.astral.sh/uv/) manages Python and the packages: each folder (clone, git worktree) has its own
  `.venv`, created by the first `uv run` in it, with the app editable, so it runs its own code.
- Python **3.12** (`.python-version`), downloaded by uv (`python-preference = "only-managed"`: never the system's or
  conda's).
- Versions: `uv.lock`, for Windows, Linux and macOS. The dependencies are in `pyproject.toml`: the app's, the extras
  `brightway` and `fast` (pypardiso, x86-64 only), and the group `dev` (both extras, `pytest`, `httpx`) that `uv run`
  and `uv sync` install. Users' installs leave `dev` out (`--no-dev`).
- Brightway data: `BRIGHTWAY2_DIR`, else Brightway's default folder, as for
  Brightway and Activity Browser. To keep a development copy apart from the
  projects of the machine, point `BRIGHTWAY2_DIR` at a folder of your own
  (e.g. `data/brightway`, gitignored).
- Model cache: `data/cache/ei391_cutoff_all/` (all 762 methods, used by the
  app) and `data/cache/ei391_cutoff/` (26 methods, used by the validation
  script). Delete to rebuild.
- Screenshots need `playwright`, not in the lock: `uv run --with playwright …`.

```bash
export BRIGHTWAY2_DIR=$PWD/data/brightway   # optional: a development copy, apart from your projects
uv run python scripts/import_ecoinvent.py   # once
uv run python scripts/validate_wheat.py     # phase 0 checks
uv run pytest tests -q                      # unit tests on toy systems
uv run pytest tests -q --slow               # also the page's flows through the API (separate processes, ~75 s more)

# build the app's model (all methods, ~5 s) and serve it on http://127.0.0.1:8765
uv run lca-viewer build --project lca_viewer_ei391 --database ecoinvent-3.9.1-cutoff --output data/cache/ei391_cutoff_all
uv run lca-viewer serve --model data/cache/ei391_cutoff_all --default-root "market for wheat grain, feed|GLO"
# or, on the server:
scripts/serve.sh
# while developing: restart automatically when Python code changes
scripts/serve.sh --reload
```

After a change: front-end files (`static/`) only need a browser reload
(Ctrl+Shift+R); Python changes need a server restart, or `--reload`; data
changes need `lca-viewer build` then a restart.

`lca_explorer.cmd` in a development folder works too: it syncs the same `.venv` without removing the test tools. It
records the folder's interpreter in `data/python.txt`.

The machine is a Docker container reached over SSH: to open the app from
your own computer, tunnel the port (`ssh -N -L 8765:127.0.0.1:8765 <host>`)
and browse http://localhost:8765.

## Continuous integration

- `.github/workflows/tests.yml`: the fast tests (no `--slow`, Linux) on each pull request to `main` and each push
  to it. Run by hand from the Actions tab, with *slow* ticked for the full tests on Linux and Windows.
- `.github/workflows/release.yml`: a version tag (`git tag v1.7.0 && git push origin v1.7.0`) runs the full tests
  (`--slow`, Linux and Windows); the GitHub release *LCA Explorer 1.7.0* is published only when they pass, with
  the section `## 1.7.0 - <date>` of `CHANGELOG.md` as its notes (no such section: no release).
- CI installs `uv.lock` as it is (`uv sync --locked`): a new release of Brightway cannot block a merge or a release
  unnoticed. Update on purpose (`uv lock --upgrade-package <name>`).
- A release changes the version in `pyproject.toml`: run `uv lock` in the same commit, or CI fails.
