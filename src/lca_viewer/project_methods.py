# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The impact methods of a Brightway project, managed from the app (*Manage methods…*): models added from the methods
library, CSV files, another project or empty, renamed, their factors changed, removed.

Reading is done from the project's files. Writing needs bw2data: :func:`change_methods`, run in a process of its own
(``lca-viewer impact-methods``). A project's cache keeps the methods it was built with: those the next build takes
instead are kept beside it (:func:`wanted`) until it is built."""

from __future__ import annotations

import json
import tempfile
from pathlib import Path

from . import methods_library, project_cache

_OWN = ("abbreviation", "num_cfs", "geocollections", "filepath")
"""Metadata bw2data writes for a method itself: not given to another one."""


# ---------------------------------------------------------------- writing (needs bw2data)

def _checked_name(name) -> tuple[str, ...]:
    return tuple(methods_library.clean_name(name))


def change_methods(project: str, ops: list[dict]) -> dict:
    """Change the impact methods of ``project`` (of ``BRIGHTWAY2_DIR``), one operation after the other. Each:

    - ``{"op": "add", "name", "unit", "description", "factors": [[database, code, factor], ...]}``
    - ``{"op": "rename", "name", "new"}``
    - ``{"op": "remove", "name"}``
    - ``{"op": "update", "name", "unit"?, "description"?, "set": [[database, code, factor]], "remove": [[database, code]]}``

    All are checked before the first is made: a name missing or taken makes none of them. Returns ``{"changed"}``."""
    import bw2data as bd

    bd.projects.set_current(project, update=False)
    names = {tuple(n) for n in bd.methods}
    planned = []
    for op in ops:
        kind = op.get("op")
        name = tuple(str(p) for p in op.get("name") or ())
        if kind == "add":
            name = _checked_name(name)
            if name in names:
                raise ValueError(f"{project} has a method {' | '.join(name)!r} already: give another name")
            names.add(name)
        elif kind in ("rename", "remove", "update"):
            if name not in names:
                raise ValueError(f"No method {' | '.join(name)!r} in {project}")
            if kind == "remove":
                names.discard(name)
            elif kind == "rename":
                new = _checked_name(op.get("new"))
                if new != name and new in names:
                    raise ValueError(f"{project} has a method {' | '.join(new)!r} already: give another name")
                names.discard(name)
                names.add(new)
                op = {**op, "new": new}
        else:
            raise ValueError(f"Unknown change {kind!r}")
        planned.append((kind, name, op))

    for kind, name, op in planned:
        if kind == "add":
            method = bd.Method(name)
            method.register(unit=op.get("unit") or "", description=op.get("description") or "")
            method.write([((d, c), float(cf)) for d, c, cf in op.get("factors") or ()])
        elif kind == "remove":
            bd.Method(name).deregister()
        elif kind == "rename":
            if op["new"] == name:
                continue
            old, new = bd.Method(name), bd.Method(op["new"])
            new.register(**{k: v for k, v in old.metadata.items() if k not in _OWN})
            new.write(old.load())
            old.deregister()
        else:
            _update(bd, name, op)
    return {"changed": len(planned)}


def _update(bd, name: tuple, op: dict) -> None:
    method = bd.Method(name)
    given = {k: str(op[k]) for k in ("unit", "description") if op.get(k) is not None}
    if given:
        bd.methods[name].update(given)
        bd.methods.flush()
    set_, remove = op.get("set") or [], op.get("remove") or []
    if not set_ and not remove:
        return
    gone: set = set()  # a factor's flow is named by its key or its node id
    for database, code, *_ in [*set_, *remove]:
        gone.add((database, code))
        try:
            gone.add(bd.get_node(database=database, code=code).id)
        except Exception:  # noqa: BLE001  (a flow deleted since: its factor can still be removed by key)
            if [database, code] not in [list(r) for r in remove]:
                raise ValueError(f"No flow {code!r} in {database!r}") from None
    rows = [row for row in method.load()
            if (tuple(row[0]) if isinstance(row[0], (list, tuple)) else row[0]) not in gone]
    rows += [((d, c), float(cf)) for d, c, cf in set_]
    method.write(rows)


# ---------------------------------------------------------------- the methods of the next build

def _wanted_file(cache) -> Path:
    cache = Path(cache)
    return cache.with_name(cache.name + ".wanted-methods.json")


def wanted(cache) -> list[list[str]] | None:
    """The methods the next build of a project cache takes, when they were changed since it was built; else None."""
    try:
        return json.loads(_wanted_file(cache).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def built_now(cache) -> None:
    """A build took the methods: those wanted are forgotten."""
    _wanted_file(cache).unlink(missing_ok=True)


def keep_wanted(cache, added=(), renamed=(), removed=()) -> None:
    """The methods of the next build after changes: those of the cache (or wanted already), those ``renamed``
    (``(old, new)``) under their new names, without those ``removed``, with those ``added``."""
    built = project_cache.method_names(cache)
    if not built:  # no cache: the first build chooses its methods itself
        return
    former = wanted(cache)
    names = [list(n) for n in (former if former is not None else built)]
    for old, new in renamed:
        names = [list(new) if n == list(old) else n for n in names]
    names = [n for n in names if n not in [list(r) for r in removed]]
    names += [list(n) for n in added if list(n) not in names]
    if former is None and names == built:
        return
    path = _wanted_file(cache)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(names), encoding="utf-8")


# ---------------------------------------------------------------- reading

def listing(base, project: str, cache) -> dict:
    """``{"methods": [{"name", "unit", "project", "built"}], "pending"}``: the impact methods of the project
    (``project`` True) and those of the methods library its cache has (False); ``built``: in the cache; ``pending``:
    the next build takes other methods than the cache has."""
    from . import sources

    info = project_cache.read_project(cache)
    built = {tuple(m["name"]): m.get("unit", "") for m in info["methods"]} if info else {}
    next_ = wanted(cache)
    kept = {tuple(n) for n in next_} if next_ is not None else set(built)
    out, seen = [], set()
    for m in sources.project_methods(base, project):
        name = tuple(m["name"])
        seen.add(name)
        out.append({"name": list(name), "unit": m["unit"], "project": True, "built": name in built})
    out += [{"name": list(n), "unit": unit, "project": False, "built": True}
            for n, unit in built.items() if n not in seen and methods_library.is_library(n) and n in kept]
    return {"methods": out, "pending": next_ is not None}


def read_model(base, project: str, name: list[str]) -> dict:
    """A model of the project with its factors on the project's flows (``left_out``: those on other flows)."""
    meta = {tuple(n): m for n, m in methods_library.project_methods(base, project)}.get(tuple(name))
    if meta is None:
        raise ValueError(f"No method {' | '.join(name)!r} in {project}")
    factors, missing = methods_library._project_factors(base, project, list(name), meta)
    return {"name": list(name), "unit": meta.get("unit", ""), "description": meta.get("description", ""),
            "factors": factors, "left_out": missing}


# ---------------------------------------------------------------- what is added

def _add_op(method: dict, factors) -> dict:
    merged: dict[tuple, float] = {}
    for database, code, cf in factors:
        merged[(database, code)] = merged.get((database, code), 0.0) + float(cf)
    return {"op": "add", "name": method["name"], "unit": method.get("unit", ""),
            "description": method.get("description", ""), "factors": [[d, c, cf] for (d, c), cf in merged.items()]}


def additions(library, base, project: str, request: dict) -> tuple[list[dict], list[dict], list[dict]]:
    """The models an "add" asks for, as operations of :func:`change_methods`, with those skipped
    (``{"name", "reason"}``) and the rows of CSV files left out. ``request``: one of ``library`` (ids of models of the
    library), ``csv`` (``{"paths", "names", "unit"}``), ``source`` (``{"project", "methods"}``: of another project of
    the folder, matched to this one's flows) or ``new`` (``{"name", "unit", "description"}``), and ``mappings``."""
    mappings = library.used_mappings(request.get("mappings") or [])
    have = {tuple(n) for n, _ in methods_library.project_methods(base, project)}
    ops, skipped, unmatched = [], [], []

    def add(method: dict, factors, empty: str | None = None):
        name = _checked_name(method["name"])
        if name in have:
            skipped.append({"name": list(name), "reason": f"{project} has a method of this name already"})
        elif empty and not factors:
            skipped.append({"name": list(name), "reason": empty})
        else:
            have.add(name)
            ops.append(_add_op({**method, "name": list(name)}, factors))

    def resolved(method: dict):
        found = methods_library.resolve(method["factors"], methods_library.project_matcher(base, project),
                                        library.mapper(mappings))
        return [(flow["database"], flow["code"], cf) for r in found for flow, cf in r["targets"]]

    none = f"none of its factors is on a flow of {project}"
    if request.get("new"):
        add(request["new"], [])
    for id in request.get("library") or ():
        method = library.get(id)
        add(method, resolved(method), none)
    if request.get("source"):
        source = request["source"]
        listed = {tuple(n): m for n, m in methods_library.project_methods(base, source["project"])}
        for name in source.get("methods") or ():
            meta = listed.get(tuple(name))
            if meta is None:
                skipped.append({"name": list(name), "reason": f"no method of this name in {source['project']}"})
                continue
            factors, _ = methods_library._project_factors(base, source["project"], list(name), meta)
            method = {"name": list(name), "unit": meta.get("unit", ""), "description": meta.get("description", ""),
                      "factors": factors}
            add(method, resolved(method), none)
    if request.get("csv"):
        csv = request["csv"]
        files = [(Path(p).expanduser().read_text(encoding="utf-8-sig", errors="replace"), n or Path(p).name)
                 for p, n in zip(csv["paths"], csv.get("names") or [""] * len(csv["paths"]))]
        # Read as the library reads them, into a library of its own that is thrown away
        with tempfile.TemporaryDirectory() as temporary:
            scratch = methods_library.Library(Path(temporary), library.mappings)
            report = methods_library.import_csv(scratch, files, base, project, unit=csv.get("unit", ""),
                                                mappings=mappings)
            unmatched = report["unmatched"]
            skipped += [{"name": s["name"], "reason": s["reason"]} for s in report["skipped"]]
            for summary in report["methods"]:
                method = scratch.get(summary["id"])
                add(method, [(f["database"], f["code"], f["cf"]) for f in method["factors"]])
    return ops, skipped, unmatched


# ---------------------------------------------------------------- API (/api/brightway/impact-methods…)

from pydantic import BaseModel  # noqa: E402  (the requests of the API; FastAPI reads them at module level)


class AddRequest(BaseModel):
    folder: str
    project: str
    library: list[str] = []
    csv: dict | None = None
    source: dict | None = None
    new: dict | None = None
    mappings: list[str] = []


class ChangeRequest(BaseModel):
    folder: str
    project: str
    ops: list[dict]
    """:func:`change_methods`; a "remove" of a model of the library that the project does not have only leaves it out
    of the next build."""


class FactorImport(BaseModel):
    folder: str
    project: str
    name: list[str]
    path: str
    mappings: list[str] = []


def router(library, folder_of, cache_of, write, uploaded=lambda path: None):
    """``write(folder, project, ops)``: :func:`change_methods` in a process of its own."""
    from fastapi import APIRouter, HTTPException

    api = APIRouter(prefix="/api/brightway/impact-methods")

    def checked(work, *args):
        try:
            return work(*args)
        except KeyError as e:
            raise HTTPException(404, f"No method {e.args[0]} in the library") from None
        except FileNotFoundError as e:
            raise HTTPException(404, str(e)) from None
        except (ValueError, TypeError) as e:
            raise HTTPException(400, str(e)) from None

    @api.get("")
    def list_methods(folder: str, project: str):
        folder = folder_of(folder)
        return checked(listing, folder, project, cache_of(folder, project))

    @api.get("/model")
    def model(folder: str, project: str, name: str):
        """``name``: the parts as a JSON list."""
        return checked(lambda: read_model(folder_of(folder), project, json.loads(name)))

    @api.post("/add")
    def add(req: AddRequest):
        """Add models to the project: ``{"added": [names], "skipped", "unmatched"}``."""
        folder = folder_of(req.folder)
        request = req.model_dump()
        ops, skipped, unmatched = checked(additions, library, folder, req.project, request)
        if ops:
            checked(write, folder, req.project, ops)
            keep_wanted(cache_of(folder, req.project), added=[op["name"] for op in ops])
        for path in (req.csv or {}).get("paths", []):
            uploaded(path)
        return {"added": [op["name"] for op in ops], "skipped": skipped, "unmatched": unmatched}

    @api.post("/change")
    def change(req: ChangeRequest):
        """Rename, remove or edit models of the project."""
        folder = folder_of(req.folder)
        have = {tuple(n) for n, _ in checked(methods_library.project_methods, folder, req.project)}
        left_out = [op["name"] for op in req.ops
                    if op.get("op") == "remove" and tuple(op["name"]) not in have and methods_library.is_library(op["name"])]
        ops = [op for op in req.ops if not (op.get("op") == "remove" and op["name"] in left_out)]
        if ops:
            checked(write, folder, req.project, ops)
        keep_wanted(cache_of(folder, req.project),
                    renamed=[(op["name"], methods_library.clean_name(op["new"])) for op in ops if op["op"] == "rename"],
                    removed=left_out + [op["name"] for op in ops if op["op"] == "remove"])
        return {"changed": len(req.ops)}

    @api.post("/import")
    def import_factors(req: FactorImport):
        """Set the factors of a CSV file in a model of the project: ``{"matched", "unmatched"}``."""
        folder = folder_of(req.folder)

        def read():
            text = Path(req.path).expanduser().read_text(encoding="utf-8-sig", errors="replace")
            rows, bad = methods_library.parse_csv(text)
            found, left = methods_library.match_rows(rows, folder, req.project,
                                                     library.mapper(library.used_mappings(req.mappings)))
            return found, [methods_library._shown(r, "") for r in [*bad, *left]]

        found, unmatched = checked(read)
        if found:
            checked(write, folder, req.project, [{"op": "update", "name": req.name,
                                                   "set": [[f["database"], f["code"], f["cf"]] for f in found]}])
        uploaded(req.path)
        return {"matched": len(found), "unmatched": unmatched}

    return api
