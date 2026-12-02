# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The impact methods across the projects, as *Settings › Methods library* lists them, and how much of an impact model
maps to a database (see ``docs/methods-library.md``). Read from the projects' files (no bw2data) and from the project
caches.

An impact model's **coverage** on a database: of its factors, those that find an elementary flow of the database's
project (by key, code, name and compartments, or a mapping file); and the elementary flows that the database or a
database it uses exchanges that get a factor: only these change a result.
"""

from __future__ import annotations

import sqlite3
import threading
from contextlib import closing

from . import methods_library, project_cache, sources
from .methods_library import is_library, model_name_of, split_name


def cache_mappings(info: dict | None) -> dict[tuple, list[str]]:
    """The mapping files each library method of a project cache (``project.json``) was built with."""
    return {tuple(e["name"]): e.get("mappings") or [] for e in (info or {}).get("methods", []) if "library" in e}


def all_mappings(kept: dict[tuple, list[str]]) -> list[str]:
    """The mapping files of :func:`cache_mappings`, once each."""
    return list(dict.fromkeys(i for ids in kept.values() for i in ids))


def _databases(project: dict) -> list[str]:
    return [d["name"] for d in project["databases"] if d["processes"]]


# ---------------------------------------------------------------- the impact models of all the projects

def inventory(library: methods_library.Library, folder: str, projects: list[dict], cache_of) -> dict:
    """Every impact model of the projects of a Brightway data folder, once by name, with the projects that have it and
    those whose built databases use it; and where the library's models are used. ``projects``: as
    :func:`sources.brightway_projects` lists them; ``cache_of(folder, project)``: the project's cache folder.

    ``{"projects": [{"name", "methods", "databases"}], "models": [{"name", "unit", "projects", "built",
    "library": [ids of the library's models of this name, or copied from it]}], "used": {id: [projects]}}``"""
    known = library.all()
    copies: dict[tuple, list[str]] = {}
    for m in known:
        keys = {tuple([*([m["source"]] if m.get("source") else []), *m["name"]])}
        origin = (m.get("origin") or {}).get("method")
        if origin:
            keys.add(tuple(origin))
        for key in keys:
            copies.setdefault(key, []).append(m["id"])
    find = library.finder()
    listed, models, used = [], {}, {}
    for project in projects:
        if not project.get("twofive") or project.get("missing"):
            continue
        name = project["name"]
        try:
            methods = sources.project_methods(folder, name)
        except (OSError, ValueError, sqlite3.Error):
            methods = []
        built = set()
        for entry in project_cache.method_names(cache_of(folder, name)):
            if is_library(entry):
                found = find(entry)
                if found and name not in used.setdefault(found["id"], []):
                    used[found["id"]].append(name)
            else:
                built.add(tuple(entry))
        for method in methods:
            key = tuple(method["name"])
            model = models.get(key)
            if model is None:
                model = models[key] = {"name": method["name"], "unit": method["unit"], "projects": [], "built": [],
                                       "library": copies.get(key, [])}
            model["unit"] = model["unit"] or method["unit"]
            model["projects"].append(name)
            if key in built:
                model["built"].append(name)
        listed.append({"name": name, "methods": len(methods), "databases": _databases(project)})
    return {"projects": listed, "used": used,
            "models": sorted(models.values(), key=lambda m: [p.lower() for p in m["name"]])}


# ---------------------------------------------------------------- how much a model maps to a database

def closure(project: dict, database: str) -> list[str]:
    """``database`` and the databases of the project it uses, directly or through others."""
    depends = {d["name"]: d.get("depends") or [] for d in project["databases"]}
    if database not in depends:
        raise ValueError(f"No database {database!r} in project {project['name']!r}")
    seen, todo = [], [database]
    while todo:
        name = todo.pop()
        if name in depends and name not in seen:
            seen.append(name)
            todo += depends[name]
    return sorted(seen)


_exchanged: dict[tuple, tuple[list, dict]] = {}
_exchanged_lock = threading.Lock()


def exchanged_flows(base, project: str, databases: list[str]) -> dict[tuple[str, str], int]:
    """The elementary flows ``(database, code)`` that processes of ``databases`` exchange, with the number of their
    exchanges, read from the project's exchanges (a few seconds for ecoinvent, then kept until the project is written
    again)."""
    path = sources.project_dir(base, project) / "lci" / "databases.db"
    stamp, key = sources._file_stamp(path), (str(path), tuple(databases))
    with _exchanged_lock:
        cached = _exchanged.get(key)
        if cached and cached[0] == stamp:
            return cached[1]
        with closing(sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)) as con:
            found = {(database, code): n for database, code, n in con.execute(
                "SELECT input_database, input_code, COUNT(*) FROM exchangedataset WHERE type = 'biosphere' "
                f"AND output_database IN ({','.join('?' * len(databases))}) GROUP BY input_database, input_code",
                databases)}
        _exchanged[key] = (stamp, found)
        return found


class _ProjectMethods:
    """The methods of the projects, as pseudo library methods (their factors read once while unchanged)."""

    def __init__(self):
        self.listed: dict[str, tuple[list, dict]] = {}
        self.factors: dict[tuple, tuple[tuple, list[dict]]] = {}

    def methods(self, base, project: str) -> dict[tuple, dict]:
        path = sources.project_dir(base, project) / "methods.json"
        stamp = sources._file_stamp(path)
        cached = self.listed.get(str(path))
        if not cached or cached[0] != stamp:
            try:
                found = {tuple(n): m for n, m in methods_library.project_methods(base, project)}
            except ValueError:
                found = {}
            cached = self.listed[str(path)] = (stamp, found)
        return cached[1]

    def get(self, base, project: str, name: list[str]) -> list[dict]:
        meta = self.methods(base, project).get(tuple(name))
        if meta is None:
            raise ValueError(f"No method {' | '.join(name)!r} in project {project!r}")
        folder = sources.project_dir(base, project)
        stamp = (sources._file_stamp(folder / "intermediate" / f"{meta.get('abbreviation', '')}.pickle"),
                 methods_library.project_matcher(base, project).serial)
        key = (str(folder), tuple(name))
        cached = self.factors.get(key)
        if not cached or cached[0] != stamp:
            cached = self.factors[key] = (stamp, methods_library._project_factors(base, project, name, meta)[0])
        return cached[1]


class Coverage:
    """Coverage of impact models (of the library, or of a project) on one database of a project."""

    def __init__(self, library: methods_library.Library):
        self.library = library
        self.projects = _ProjectMethods()
        self._resolved: dict[tuple, tuple[list, list]] = {}  # of the projects' methods: (factors, resolved)

    def _known(self) -> dict[str, dict]:
        """The library's models by id (read once for many models)."""
        return {m["id"]: m for m in self.library.all()}

    def _resolve(self, base, project: str, ref: dict, mappings, known: dict) -> tuple[list[dict], list[dict]]:
        """The factors of a model and, for each, its flows in ``project``. ``ref``: ``{"id"}`` of the library, or
        ``{"method": name, "from"?: [projects that have it]}`` (read from ``project`` when it has it)."""
        if ref.get("id"):
            method = known.get(ref["id"])
            if method is None:
                raise ValueError("No such model in the library")
            return method["factors"], self.library.resolve(method, base, project, mappings)
        name = [str(p) for p in ref.get("method") or []]
        tried = [project, *(ref.get("from") or [])]
        source = next((p for p in tried if tuple(name) in self.projects.methods(base, p)), None)
        if source is None:
            raise ValueError(f"No project has the method {' | '.join(name)!r}")
        factors = self.projects.get(base, source, name)
        matcher, mapper = methods_library.project_matcher(base, project), self.library.mapper(mappings)
        key = (source, tuple(name), matcher.serial, mapper and mapper.digest)
        cached = self._resolved.get(key)
        if cached is None or cached[0] is not factors:
            if len(self._resolved) > 20000:
                self._resolved.clear()
            cached = self._resolved[key] = (factors, methods_library.resolve(factors, matcher, mapper))
        return cached

    def of(self, base, project: dict, database: str, refs: list[dict], mappings=()) -> dict:
        """``{"databases", "flows", "models": [{"total", "matched", "mapped", "used"} or {"error"}]}``: for each model
        of ``refs``, its factors, those that find a flow (through a mapping file), and the flows exchanged (of
        ``flows``) that get a factor."""
        databases = closure(project, database)
        exchanged = exchanged_flows(base, project["name"], databases)
        mappings = self.library.used_mappings(mappings)
        out, known = [], self._known() if any(ref.get("id") for ref in refs) else {}
        for ref in refs:
            try:
                _, resolved = self._resolve(base, project["name"], ref, mappings, known)
            except (ValueError, OSError, sqlite3.Error) as e:
                out.append({"error": str(e)})
                continue
            used = len({(flow["database"], flow["code"]) for r in resolved for flow, _ in r["targets"]} & exchanged.keys())
            out.append({**methods_library.counts(resolved), "used": used})
        return {"databases": databases, "flows": len(exchanged), "mappings": mappings, "models": out}

    def factors(self, base, project: dict, database: str, ref: dict, mappings=()) -> dict:
        """The factors of one model on a database: those with no flow (``unmatched``, with the reason), those a mapping
        file gives a flow (``mapped``, with those flows), and the unmatched ones as a mapping file to fill
        (``template``). And the other way round, the database's **uncharacterised flows** (``uncharacterised``, of the
        ``flows`` it exchanges): those the model has no factor for, with the number of their ``exchanges``;
        ``elsewhere``: the model has a factor for the same substance in another compartment, so a gap is likely. Those
        come first, then the most exchanged."""
        from .mapping_files import template_csv

        databases = closure(project, database)
        exchanged = exchanged_flows(base, project["name"], databases)
        factors, resolved = self._resolve(base, project["name"], ref, self.library.used_mappings(mappings),
                                          self._known() if ref.get("id") else {})
        shown = lambda f: {k: f.get(k) for k in ("database", "code", "name", "categories", "unit", "cf")}  # noqa: E731
        unmatched = [{**shown(f), "reason": r["reason"]} for f, r in zip(factors, resolved) if not r["targets"]]
        mapped = [{**shown(f), "to": [{**{k: flow[k] for k in ("database", "code", "name", "categories", "unit")},
                                       "cf": cf, "used": (flow["database"], flow["code"]) in exchanged}
                                      for flow, cf in r["mapped"]]}
                  for f, r in zip(factors, resolved) if r["mapped"]]
        characterised = {(flow["database"], flow["code"]) for r in resolved for flow, _ in r["targets"]}
        substances = {methods_library._text(flow["name"]) for r in resolved for flow, _ in r["targets"]}
        without = _without(base, project["name"], exchanged, characterised, substances)
        return {"unmatched": unmatched, "mapped": mapped, "template": template_csv(unmatched),
                "flows": len(exchanged), "uncharacterised": without}

    def method(self, base, project: dict, database: str, refs: list[dict], mappings=()) -> dict:
        """How much of the elementary flows a database exchanges an impact method captures, all its models ``refs``
        together: a flow is **captured** when at least one of them has a factor for it. ``flows`` and ``exchanges``:
        those of the database (and of the databases it uses), ``captured`` and ``captured_exchanges``: those captured,
        ``mapped``: captured only thanks to the mapping files. The same by biosphere database (``biospheres``), the
        flows each model captures (``models``, in the order of ``refs``, or its ``error``), and the flows no model
        captures (``missed``, as the uncharacterised flows of :meth:`factors`)."""
        databases = closure(project, database)
        exchanged = exchanged_flows(base, project["name"], databases)
        mappings = self.library.used_mappings(mappings)
        known = self._known() if any(ref.get("id") for ref in refs) else {}
        captured, direct, substances, models = set(), set(), set(), []
        for ref in refs:
            try:
                _, resolved = self._resolve(base, project["name"], ref, mappings, known)
            except (ValueError, OSError, sqlite3.Error) as e:
                models.append({"error": str(e)})
                continue
            mine = set()
            for r in resolved:
                by_mapping = {flow["id"] for flow, _ in r["mapped"]}
                for flow, _ in r["targets"]:
                    key = (flow["database"], flow["code"])
                    mine.add(key)
                    substances.add(methods_library._text(flow["name"]))
                    if flow["id"] not in by_mapping:
                        direct.add(key)
            captured |= mine
            models.append({"used": len(mine & exchanged.keys())})
        captured &= exchanged.keys()
        mapped = captured - direct
        biospheres: dict[str, dict] = {}
        for key, n in exchanged.items():
            row = biospheres.setdefault(key[0], {"database": key[0], "flows": 0, "captured": 0, "mapped": 0,
                                                 "exchanges": 0, "captured_exchanges": 0})
            row["flows"] += 1
            row["exchanges"] += n
            if key in captured:
                row["captured"] += 1
                row["captured_exchanges"] += n
                row["mapped"] += key in mapped
        return {"databases": databases, "mappings": mappings, "flows": len(exchanged),
                "exchanges": sum(exchanged.values()), "captured": len(captured),
                "captured_exchanges": sum(exchanged[k] for k in captured), "mapped": len(mapped),
                "biospheres": sorted(biospheres.values(), key=lambda r: (-r["flows"], r["database"])),
                "models": models, "missed": _without(base, project["name"], exchanged, captured, substances)}


def _without(base, project: str, exchanged: dict, characterised: set, substances: set) -> list[dict]:
    """The flows exchanged that have no factor, with their number of exchanges; ``elsewhere``: their substance (name)
    has a factor in another compartment. Those first, then the most exchanged."""
    by_key = methods_library.project_matcher(base, project).by_key
    out = []
    for key, n in exchanged.items():
        if key in characterised:
            continue
        flow = by_key.get(key) or {"database": key[0], "code": key[1], "name": "", "categories": [], "unit": ""}
        out.append({**{k: flow[k] for k in ("database", "code", "name", "categories", "unit")},
                    "exchanges": n, "elsewhere": methods_library._text(flow["name"]) in substances})
    return sorted(out, key=lambda f: (not f["elsewhere"], -f["exchanges"], f["name"].lower()))


# ---------------------------------------------------------------- the impact methods in the database graph

_graphs: dict[str, tuple[tuple, dict, dict]] = {}
_graph_lock = threading.Lock()


def _taken_flows(base, project: str, flows: set[tuple[str, str]]) -> set[tuple[str, str]]:
    """Of ``flows`` (keys), those that are the input of an exchange: the flows processes exchange, as
    :func:`exchanged_flows` finds them over all the databases, but from the index of the exchanges alone (under a second
    where that reads every exchange, 15 to 30 s with ecoinvent)."""
    path = sources.project_dir(base, project) / "lci" / "databases.db"
    databases = sorted({d for d, _ in flows})
    if not databases:
        return set()
    with closing(sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)) as con:
        return flows & set(con.execute("SELECT DISTINCT input_database, input_code FROM exchangedataset "
                                       f"WHERE input_database IN ({','.join('?' * len(databases))})", databases))


def method_graph(base, project: dict, family) -> dict:
    """The impact methods of a project against its elementary flows, for the database graph. ``project``: as
    :func:`sources.brightway_projects` lists it; ``family(name)``: the (source, family) of an impact model's name,
    which makes its impact method. Read from the project's files (a few seconds the first time), then kept until its
    exchanges or its impact methods are written again.

    Flows are counted once each, factors of 0 left out. **Linked** flows: those with a factor that processes of the
    project exchange (only they change a result). **Unlinked flows** (glossary 3.2): those with a factor that no
    process exchanges, either in a database of the project or not in the project at all (**missing**).

    ``{"biospheres": [{"database", "exchanged"}], "all": counts, "unread": impact models whose factors cannot be read,
    "methods": [{"name", "models": [{"name", "unit", "error"?, ...counts}], ...counts}]}``, counts: ``{"linked",
    "unlinked", "missing", "uncharacterised", "links": {database: {"linked", "unlinked"}}}`` (``unlinked`` includes
    ``missing``; ``uncharacterised``: see :func:`uncharacterised_flows`, those processes exchange). An impact method
    counts each flow once over its impact models, ``all`` over all of them."""
    return _graph(base, project, family)[0]


def _graph(base, project: dict, family) -> tuple[dict, dict]:
    """:func:`method_graph`, and the flows that have a factor, by ``("method", name)``, ``("model", name)`` and
    ``("all",)``."""
    directory = sources.project_dir(base, project["name"])
    stamp = (sources._file_stamp(directory / "lci" / "databases.db"), project.get("methods_stamp"))
    with _graph_lock:
        cached = _graphs.get(str(directory))
        if cached and cached[0] == stamp:
            return cached[1], cached[2]
        out, factors = _method_graph(base, project, family)
        _graphs[str(directory)] = (stamp, out, factors)
        return out, factors


def _databases_of(found: set, project_databases) -> set[str]:
    """The databases whose flows are compared with the factors of an impact method or model: those that hold some of
    them (an impact method of one release of a biosphere says nothing of another); all, when none does."""
    return {database for database, _ in found} or set(project_databases)


def uncharacterised_flows(base, project: dict, family, method: str | None = None, model=None) -> dict:
    """The biosphere flows that an impact method (``method``: its name in :func:`method_graph`; none of its impact
    models) or one impact model (``model``: its name) has no factor for, in the databases that hold flows of its
    factors: ``{"flows": [{"database", "name", "compartment", "unit", "exchanged"}]}``, those processes exchange first.
    Without either: those no impact model of the project has a factor for."""
    out, factors = _graph(base, project, family)
    key = ("model", tuple(model)) if model else ("method", method) if method else ("all",)
    if key not in factors:
        raise ValueError(f"No such impact {'model' if model else 'method'} in project {project['name']!r}")
    name = project["name"]
    flows = methods_library.project_flows(base, name)
    exchanged = _taken_flows(base, name, {(f["database"], f["code"]) for f in flows})
    found = factors[key]
    databases = _databases_of(found, (b["database"] for b in out["biospheres"]))
    rows = [{"database": f["database"], "name": f["name"], "compartment": ", ".join(f["categories"]),
             "unit": f["unit"], "exchanged": (f["database"], f["code"]) in exchanged}
            for f in flows if f["database"] in databases and (f["database"], f["code"]) not in found]
    return {"flows": sorted(rows, key=lambda r: (not r["exchanged"], r["name"].lower(), r["compartment"]))}


def _method_graph(base, project: dict, family) -> tuple[dict, dict]:
    name = project["name"]
    flows = methods_library.project_flows(base, name)
    by_id = {f["id"]: (f["database"], f["code"]) for f in flows}
    known = set(by_id.values())
    exchanged = _taken_flows(base, name, known)
    taken: dict[str, set] = {}  # the flows processes exchange, by database
    for flow in exchanged:
        taken.setdefault(flow[0], set()).add(flow)
    biosphere_names = {d["name"] for d in project["databases"] if not d["processes"] and d["flows"]}
    factors: dict[tuple, set] = {}

    def counts(found: set, missing: set) -> dict:
        links: dict[str, dict] = {}
        for flow in found:
            row = links.setdefault(flow[0], {"linked": 0, "unlinked": 0})
            row["linked" if flow in exchanged else "unlinked"] += 1
        return {"linked": sum(r["linked"] for r in links.values()),
                "unlinked": sum(r["unlinked"] for r in links.values()) + len(missing),
                "missing": len(missing), "links": links,
                "uncharacterised": sum(len(taken.get(d, set()) - found) for d in _databases_of(found, biosphere_names))}

    try:
        listed = methods_library.project_methods(base, name)
    except ValueError:  # a project with no impact method
        listed = []
    methods: dict[str, dict] = {}
    every, every_missing, unread = set(), set(), 0
    for model, meta in listed:
        source, group = family(model)
        method = methods.setdefault(f"{group} · {source}" if source else group,
                                    {"found": set(), "missing": set(), "models": []})
        row = {"name": model, "unit": meta.get("unit", "")}
        method["models"].append(row)
        try:
            data = methods_library.method_rows(base, name, model, meta)
        except ValueError as e:
            row["error"] = str(e)
            unread += 1
            continue
        found, missing = set(), set()
        for factor in data:
            if not isinstance(factor, (list, tuple)) or len(factor) < 2:
                continue
            ref, cf = factor[0], factor[1]
            if (cf.get("amount", 0.0) if isinstance(cf, dict) else cf) == 0:
                continue
            if isinstance(ref, (list, tuple)):  # a key
                (found if tuple(ref) in known else missing).add(tuple(ref))
            elif int(ref) in by_id:  # a node id
                found.add(by_id[int(ref)])
            else:
                missing.add(int(ref))
        row.update(counts(found, missing))
        factors[("model", tuple(model))] = found
        method["found"] |= found
        method["missing"] |= missing
        every |= found
        every_missing |= missing

    # Every biosphere database of the project (one no factor is on too), and any other that holds factors' flows
    biospheres = {d: 0 for d in biosphere_names}
    for database, _ in every:
        biospheres.setdefault(database, 0)
    for database, _ in exchanged:
        if database in biospheres:
            biospheres[database] += 1
    factors[("all",)] = every
    factors.update({("method", label): m["found"] for label, m in methods.items()})
    return {"biospheres": [{"database": d, "exchanged": n} for d, n in sorted(biospheres.items())],
            "all": counts(every, every_missing), "unread": unread,
            "methods": [{"name": label, **counts(m["found"], m["missing"]), "models": m["models"]}
                        for label, m in sorted(methods.items(), key=lambda kv: kv[0].lower())]}, factors


# ---------------------------------------------------------------- API (/api/library/inventory, /api/library/coverage…)

from pydantic import BaseModel  # noqa: E402  (the requests of the API; FastAPI reads them at module level)


class CoverageRequest(BaseModel):
    folder: str
    project: str
    database: str
    mappings: list[str] = []
    """Mapping files (ids) that help the factors find their flows."""
    models: list[dict] = []
    """``{"id"}`` of a library model, or ``{"method": name, "from": [projects that have it]}``."""


def router(library: methods_library.Library, folder_of, projects_in, cache_of):
    """``projects_in(folder)``: the projects as :func:`sources.brightway_projects` lists them; ``cache_of(folder,
    project)``: a project's cache folder."""
    from fastapi import APIRouter, HTTPException

    api = APIRouter(prefix="/api/library")
    coverage = Coverage(library)

    def projects(folder: str) -> list[dict]:
        try:
            return projects_in(folder)
        except FileNotFoundError as e:
            raise HTTPException(404, str(e)) from None

    @api.get("/inventory")
    def list_inventory(folder: str):
        """The impact models of every project of a Brightway data folder, and where the library's are used."""
        folder = folder_of(folder)
        return inventory(library, folder, projects(folder), cache_of)

    def on_database(req: CoverageRequest, work):
        folder = folder_of(req.folder)
        project = next((p for p in projects(folder) if p["name"] == req.project), None)
        if project is None:
            raise HTTPException(404, f"No project {req.project!r} in {folder}")
        try:
            return work(folder, project)
        except (ValueError, FileNotFoundError, sqlite3.Error) as e:
            raise HTTPException(400, str(e)) from None

    @api.post("/coverage")
    def database_coverage(req: CoverageRequest):
        """How much each model maps to a database: factors that find a flow of its project, through a mapping file,
        and the flows the database (or one it uses) exchanges that get a factor."""
        return on_database(req, lambda folder, project: coverage.of(folder, project, req.database, req.models,
                                                                    req.mappings))

    @api.post("/coverage/factors")
    def database_factors(req: CoverageRequest):
        """The factors of one model (the first of ``models``) with no flow in the database's project, those a mapping
        file gives a flow, and the flows the database exchanges that the model has no factor for."""
        if not req.models:
            raise HTTPException(400, "Give the model")
        return on_database(req, lambda folder, project: coverage.factors(folder, project, req.database, req.models[0],
                                                                         req.mappings))

    @api.post("/coverage/method")
    def method_coverage(req: CoverageRequest):
        """How much of the elementary flows of a database an impact method captures (``models``: all its models), by
        biosphere database, and the flows no model captures despite the mapping files."""
        if not req.models:
            raise HTTPException(400, "Give the models of the impact method")
        return on_database(req, lambda folder, project: coverage.method(folder, project, req.database, req.models,
                                                                        req.mappings))

    return api
