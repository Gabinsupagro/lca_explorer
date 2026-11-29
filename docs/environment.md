# Development environment

- Conda env **`lca_viewer`** (Python 3.11): `bw2data 4.7`, `bw2calc 2.5`,
  `bw2io 0.9.17`, `pypardiso`, `py7zr`, `pytest`; package installed editable
  (`pip install -e ".[brightway,fast,dev]"`).
  The user suggested reusing an `analyses` env, but no env of that name
  exists on this machine (existing: `ablca_raymond`, `aburg`,
  `env_qdassibat`, spyder envs), so a dedicated env was created.
- On the Windows machine: conda env **`lca_viewer_bw`** (Python 3.12) for
  import and build: `bw2data 4.8`, `bw2calc 3.1`, `bw2io 0.9.17`,
  `bw_simapro_csv 0.5`, `pypardiso`, `pytest`, `httpx`
  (`pip install -e ".[brightway,fast]" fastapi uvicorn pytest httpx`). The
  `analyses` env (Python 3.14) has no Brightway and only serves.
- Brightway data: `BRIGHTWAY2_DIR`, else Brightway's default folder, as for
  Brightway and Activity Browser. To keep a development copy apart from the
  projects of the machine, point `BRIGHTWAY2_DIR` at a folder of your own
  (e.g. `data/brightway`, gitignored).
- Model cache: `data/cache/ei391_cutoff_all/` (all 762 methods, used by the
  app) and `data/cache/ei391_cutoff/` (26 methods, used by the validation
  script). Delete to rebuild.
- Extra packages: `fastapi`, `uvicorn`, `httpx`, `playwright` (screenshots).

```bash
conda activate lca_viewer
export BRIGHTWAY2_DIR=$PWD/data/brightway   # optional: a development copy, apart from your projects
python scripts/import_ecoinvent.py      # once
python scripts/validate_wheat.py        # phase 0 checks
python -m pytest tests -q               # unit tests on toy systems
python -m pytest tests -q --slow        # also the page's flows through the API (separate processes, ~75 s more)

# build the app's model (all methods, ~5 s) and serve it on http://127.0.0.1:8765
lca-viewer build --project lca_viewer_ei391 --database ecoinvent-3.9.1-cutoff --output data/cache/ei391_cutoff_all
lca-viewer serve --model data/cache/ei391_cutoff_all --default-root "market for wheat grain, feed|GLO"
# or, without activating any env:
scripts/serve.sh
# while developing: restart automatically when Python code changes
scripts/serve.sh --reload
```

After a change: front-end files (`static/`) only need a browser reload
(Ctrl+Shift+R); Python changes need a server restart, or `--reload`; data
changes need `lca-viewer build` then a restart.

The machine is a Docker container reached over SSH: to open the app from
your own computer, tunnel the port (`ssh -N -L 8765:127.0.0.1:8765 <host>`)
and browse http://localhost:8765.

## Continuous integration

- `.github/workflows/tests.yml`: the fast tests (no `--slow`, Linux) on each pull request to `main` and each push
  to it. Run by hand from the Actions tab, with *slow* ticked for the full tests on Linux and Windows.
- `.github/workflows/release.yml`: a version tag (`git tag v1.7.0 && git push origin v1.7.0`) runs the full tests
  (`--slow`, Linux and Windows); the GitHub release *LCA Explorer 1.7.0* is published only when they pass, with
  the section `## 1.7.0 - <date>` of `CHANGELOG.md` as its notes (no such section: no release).
- The test dependencies are pinned in `.github/requirements-tests.txt` (the versions of `lca_viewer_bw`):
  update them on purpose.
