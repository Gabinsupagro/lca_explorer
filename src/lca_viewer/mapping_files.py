# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Mapping files: correspondences between elementary flows, kept by the app (see ``docs/methods-library.md``), that
help a library model find its flows in the biosphere of a database.

One JSON file per mapping file in ``data/mappings/``::

    {"format": 1, "id": "5c0e1f9a2b", "name": "ecoinvent 3.9.1 -> 3.12", "source": "ecoinvent-3.9.1-biosphere",
     "target": "ecoinvent-3.12-biosphere", "description": "...", "origin": {...} | null, "modified": "...",
     "rules": [{"source": {"code": "...", "name": "..."}, "target": {"code": "...", "name": "..."}, "factor": 1.0}]}

A rule says that two flows are the same substance written two ways; each side may give ``database``, ``code``,
``name``, ``categories`` and ``unit``. ``factor``: how many units of the target one unit of the source is. A rule is
read both ways (:class:`Mapper`): a method written on newer flows is applied to an older biosphere with the same file
that migrates a database the other way. Imported from a CSV file, a randonneur datapackage (JSON) or one of
randonneur_data's biosphere correspondences.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
import threading
import time
import uuid
from pathlib import Path

FORMAT = 1
_FIELDS = ("database", "code", "name", "categories", "unit")


def _text(value) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip().lower()


def _flow(spec: dict) -> dict:
    """One side of a rule as kept: the fields that say which flow it is."""
    if not isinstance(spec, dict):
        return {}
    out = {}
    code = spec.get("code") or spec.get("uuid") or spec.get("identifier")
    if code:
        out["code"] = str(code).strip()
    for key in ("database", "name", "unit"):
        if spec.get(key):
            out[key] = str(spec[key]).strip()
    categories = spec.get("categories") or spec.get("context")
    if categories is None:
        categories = [c for c in (spec.get("compartment"), spec.get("subcompartment")) if c]
    if isinstance(categories, str):
        categories = [c for c in re.split(r"\s*(?:/|::)\s*", categories) if c]
    if categories:
        out["categories"] = [str(c).strip() for c in categories]
    return out


def _factor(value) -> float | None:
    if value is None or str(value).strip() == "":
        return None
    text = str(value).strip()
    if re.fullmatch(r"-?\d+,\d+([eE][-+]?\d+)?", text):  # a decimal comma
        text = text.replace(",", ".")
    number = float(text)
    if not (number == number and abs(number) != float("inf")) or number == 0:
        raise ValueError(f"{value} is not a conversion factor")
    return number


def _rule(source: dict, target: dict, factor=None) -> dict | None:
    """A rule as kept, or None when a side says nothing."""
    source, target = _flow(source), _flow(target)
    if not source or not target or source == target:
        return None
    factor = _factor(factor)
    return {"source": source, "target": target, **({"factor": factor} if factor not in (None, 1.0) else {})}


# ---------------------------------------------------------------- reading files

def parse_randonneur(data: dict) -> tuple[list[dict], int]:
    """The rules of a randonneur datapackage (``replace``, ``update`` and ``disaggregate``; ``delete`` and ``create``
    map nothing), and how many entries gave none."""
    if not isinstance(data, dict):
        raise ValueError("Not a randonneur datapackage: expected a JSON object")
    rules, left = [], 0
    for verb in ("replace", "update", "disaggregate"):
        for entry in data.get(verb) or []:
            if not isinstance(entry, dict):
                left += 1
                continue
            targets = entry.get("targets") if verb == "disaggregate" else [entry.get("target")]
            for target in targets or []:
                try:
                    rule = _rule(entry.get("source"), target,
                                 entry.get("conversion_factor") or (target or {}).get("conversion_factor"))
                except (ValueError, TypeError, AttributeError):
                    rule = None
                if rule:
                    rules.append(rule)
                else:
                    left += 1
    return rules, left


_SIDES = ("source", "target")
_CSV_FIELDS = {"database": ("database",), "code": ("code", "uuid", "identifier"), "name": ("name", "flow", "flow name"),
               "compartment": ("compartment", "category", "categories", "context"),
               "subcompartment": ("subcompartment", "sub-compartment", "sub compartment", "subcategory"),
               "unit": ("unit",)}
_FACTOR_COLUMNS = ("conversion factor", "conversion_factor", "conversion", "multiplier")
CSV_HEADER = [*(f"{side} {field}" for side in _SIDES for field in _CSV_FIELDS), "conversion factor"]


def parse_csv(text: str) -> tuple[list[dict], int]:
    """The rules of a CSV file: a header row with ``source …`` and ``target …`` columns (database, code, name,
    compartment, subcompartment, unit) and ``conversion factor``; comma, semicolon or tab separated. Rows that name no
    flow on a side (a template half filled) are left out and counted."""
    text = text.lstrip("﻿")
    lines = [line for line in text.splitlines() if line.strip()]
    if not lines:
        raise ValueError("The file is empty")
    delimiter = max([",", ";", "\t"], key=lambda d: lines[0].count(d))
    rows = list(csv.reader(io.StringIO("\n".join(lines)), delimiter=delimiter))
    head = [_text(c).replace("source_", "source ").replace("target_", "target ") for c in rows[0]]
    columns = {}
    for side in _SIDES:
        for field, names in _CSV_FIELDS.items():
            at = next((head.index(f"{side} {n}") for n in names if f"{side} {n}" in head), None)
            if at is not None:
                columns[side, field] = at
    for side in _SIDES:
        if not any((side, f) in columns for f in ("code", "name")):
            raise ValueError(f"The header row needs a '{side} name' or '{side} code' column "
                             f"(columns: {', '.join(CSV_HEADER)})")
    factor_at = next((head.index(n) for n in _FACTOR_COLUMNS if n in head), None)
    rules, left = [], 0
    for line, row in enumerate(rows[1:], 2):
        cell = lambda at: row[at].strip() if at is not None and at < len(row) else ""  # noqa: E731
        sides = {}
        for side in _SIDES:
            spec = {field: cell(columns.get((side, field))) for field in _CSV_FIELDS}
            parts = [spec.pop("compartment"), *re.split(r"\s*[,/]\s*", spec.pop("subcompartment"))]
            spec["categories"] = [p for p in parts if p]
            sides[side] = spec
        if not (sides["target"]["code"] or sides["target"]["name"]):
            left += 1
            continue
        try:
            rule = _rule(sides["source"], sides["target"], cell(factor_at))
        except ValueError as e:
            raise ValueError(f"Line {line}: {e}") from None
        if rule:
            rules.append(rule)
        else:
            left += 1
    return rules, left


def _row(side: dict) -> list[str]:
    categories = side.get("categories") or []
    return [side.get("database", ""), side.get("code", ""), side.get("name", ""), categories[0] if categories else "",
            ", ".join(categories[1:]), side.get("unit", "")]


def to_csv(mapping: dict) -> str:
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(CSV_HEADER)
    for rule in mapping["rules"]:
        writer.writerow([*_row(rule["source"]), *_row(rule["target"]), rule.get("factor", "")])
    return out.getvalue()


def template_csv(flows: list[dict]) -> str:
    """A mapping file to fill: the flows that found none as sources, their targets empty."""
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow([*CSV_HEADER, "why unmatched"])
    seen = set()
    for f in flows:
        key = (f.get("database"), f.get("code"))
        if key in seen:
            continue
        seen.add(key)
        writer.writerow([*_row(f), "", "", "", "", "", "", "", f.get("reason", "")])
    return out.getvalue()


# ---------------------------------------------------------------- randonneur_data

def randonneur_correspondences() -> list[dict]:
    """randonneur_data's correspondences between biospheres: ``{"name", "source", "target", "description"}``."""
    from .sources import adapters

    return [a for a in adapters() if "biosphere" in f"{a['name']} {a['source']} {a['target']}".lower()]


def randonneur_file(label: str) -> dict:
    try:
        import randonneur_data
    except ImportError:
        raise ValueError("randonneur_data is not installed in the Python environment running the app") from None
    registry = randonneur_data.Registry()
    if label not in dict(registry.items()):
        raise ValueError(f"randonneur_data has no correspondence {label!r}")
    return registry.get_file(label)


# ---------------------------------------------------------------- the files

class MappingFiles:
    """The mapping files of ``folder`` (``data/mappings``), one JSON file each, named by its id."""

    def __init__(self, folder):
        self.folder = Path(folder)
        self.lock = threading.RLock()
        self._read: dict[str, tuple[tuple, dict | None]] = {}  # by file name: (stamp, mapping file)
        self._mappers: dict[tuple, Mapper] = {}

    def _path(self, id: str) -> Path:
        if not re.fullmatch(r"[0-9a-f]{6,32}", id or ""):
            raise KeyError(id)
        return self.folder / f"{id}.json"

    def get(self, id: str) -> dict:
        """A mapping file (kept in memory while its file is unchanged: not to be changed)."""
        path = self._path(id)
        try:
            st = path.stat()
        except OSError:
            raise KeyError(id) from None
        stamp = (st.st_mtime_ns, st.st_size)
        with self.lock:
            cached = self._read.get(path.name)
            if cached is None or cached[0] != stamp:
                try:
                    found = json.loads(path.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    found = None
                if not (isinstance(found, dict) and found.get("format") == FORMAT and found.get("id") == id):
                    found = None
                if found is not None:
                    text = json.dumps(found["rules"], sort_keys=True)
                    found["digest"] = hashlib.sha1(text.encode("utf-8")).hexdigest()[:16]
                cached = self._read[path.name] = (stamp, found)
        if cached[1] is None:
            raise KeyError(id)
        return cached[1]

    def all(self) -> list[dict]:
        out = []
        for path in self.folder.glob("*.json"):
            try:
                out.append(self.get(path.stem))
            except KeyError:
                continue
        return sorted(out, key=lambda m: m["name"].lower())

    def existing(self, ids) -> list[str]:
        """Those of ``ids`` that are mapping files, in their order, once each."""
        out = []
        for id in ids or ():
            try:
                self.get(id)
            except KeyError:
                continue
            if id not in out:
                out.append(id)
        return out

    def mapper(self, ids) -> "Mapper | None":
        """The :class:`Mapper` of the mapping files ``ids`` (those that exist), or None when there is none."""
        files = [self.get(i) for i in self.existing(ids)]
        if not files:
            return None
        key = tuple((f["id"], f["digest"]) for f in files)
        with self.lock:
            if key not in self._mappers:
                if len(self._mappers) > 16:
                    self._mappers.clear()
                self._mappers[key] = Mapper(files)
            return self._mappers[key]

    def _write(self, mapping: dict) -> dict:
        mapping = {k: v for k, v in mapping.items() if k != "digest"}
        mapping["modified"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        self.folder.mkdir(parents=True, exist_ok=True)
        path = self._path(mapping["id"])
        part = path.with_name(path.name + ".part")
        part.write_text(json.dumps(mapping, indent=1, ensure_ascii=False), encoding="utf-8")
        os.replace(part, path)
        with self.lock:
            self._read.pop(path.name, None)
        return self.get(mapping["id"])

    def _free(self, name: str, but: str | None = None) -> str:
        """``name``, numbered while another mapping file has it."""
        taken = {m["name"].lower() for m in self.all() if m["id"] != but}
        candidate, k = name, 2
        while candidate.lower() in taken:
            candidate, k = f"{name} ({k})", k + 1
        return candidate

    def create(self, name: str, rules: list[dict], source: str = "", target: str = "", description: str = "",
               origin: dict | None = None) -> dict:
        name = re.sub(r"\s+", " ", str(name or "")).strip()
        if not name:
            raise ValueError("Give the mapping file a name")
        if not rules:
            raise ValueError("No correspondence between two flows in the file")
        with self.lock:
            return self._write({"format": FORMAT, "id": uuid.uuid4().hex[:10], "name": self._free(name),
                                "source": str(source or ""), "target": str(target or ""),
                                "description": str(description or ""), "origin": origin, "rules": rules})

    def update(self, id: str, name: str | None = None, description: str | None = None) -> dict:
        with self.lock:
            mapping = dict(self.get(id))
            if name is not None:
                name = re.sub(r"\s+", " ", name).strip()
                if not name:
                    raise ValueError("Give the mapping file a name")
                mapping["name"] = self._free(name, but=id)
            if description is not None:
                mapping["description"] = str(description)
            return self._write(mapping)

    def delete(self, id: str) -> None:
        with self.lock:
            self.get(id)
            self._path(id).unlink()
            self._read.pop(f"{id}.json", None)


def summary(mapping: dict) -> dict:
    return {"id": mapping["id"], "name": mapping["name"], "source": mapping.get("source", ""),
            "target": mapping.get("target", ""), "description": mapping.get("description", ""),
            "origin": mapping.get("origin"), "rules": len(mapping["rules"]), "modified": mapping.get("modified")}


# ---------------------------------------------------------------- applying them

class Mapper:
    """The rules of some mapping files, to find the flows of a project that stand for a factor's flow: those on the
    other side of a rule its flow is on. Each file is tried in turn, its rules as written (source to target) before
    backwards."""

    def __init__(self, files: list[dict]):
        self.digest = hashlib.sha1("|".join(f"{f['id']}:{f['digest']}" for f in files).encode()).hexdigest()[:16]
        self.tables = []  # (by code, by name, by compartments), one per file and direction
        for file in files:
            for here, there in (_SIDES, _SIDES[::-1]):
                by_code: dict[str, list] = {}
                by_name: dict[str, list] = {}
                by_context: dict[tuple, list] = {}
                for rule in file["rules"]:
                    a, b = rule[here], rule[there]
                    given = rule.get("factor")
                    # 1 source = c targets: a factor per source is 1/c per target; backwards, c per source
                    multiplier = 1.0 if not given else (1.0 / given if here == "source" else given)
                    item = (a, b, multiplier, bool(given))
                    if a.get("code"):
                        by_code.setdefault(a["code"], []).append(item)
                    elif a.get("name"):
                        by_name.setdefault(_text(a["name"]), []).append(item)
                    else:
                        by_context.setdefault(tuple(_text(c) for c in a.get("categories", ())), []).append(item)
                self.tables.append((by_code, by_name, by_context))

    def find(self, factor: dict, matcher) -> list[tuple[dict, float]]:
        """``[(flow of the project, multiplier of the factor)]`` for a factor's flow, [] when no rule gives one."""
        from .methods_library import _categories, same_unit

        name, categories = factor.get("name", ""), factor.get("categories") or []
        for by_code, by_name, by_context in self.tables:
            items = by_code.get(factor.get("code"), ())
            if by_name:
                items = [*items, *by_name.get(_text(name), ())]
            if by_context:
                items = [*items, *by_context.get(tuple(_text(c) for c in categories), ())]
            if not items:
                continue
            found: dict = {}
            for here, there, multiplier, converted in items:
                if here.get("database") and factor.get("database") and here["database"] != factor["database"]:
                    continue
                if not here.get("code") and here.get("categories") \
                        and _categories(here["categories"]) != _categories(categories):
                    continue
                if here.get("unit") and not same_unit(here["unit"], factor.get("unit", "")):
                    continue
                unit = there.get("unit") or ("" if converted else factor.get("unit", ""))
                flow, _ = matcher.find(there.get("database"), there.get("code"), there.get("name") or name,
                                       there.get("categories") or categories, unit)
                if flow is None or (not converted and not same_unit(flow["unit"], factor.get("unit", ""))):
                    continue
                found.setdefault(flow["id"], (flow, multiplier))
            if found:
                return list(found.values())
        return []


# ---------------------------------------------------------------- API (/api/library/mappings…)

from pydantic import BaseModel  # noqa: E402  (the requests of the API; FastAPI reads them at module level)


class MappingImport(BaseModel):
    path: str = ""
    """A CSV file or a randonneur datapackage (JSON) on the server's computer (an uploaded file)."""
    filename: str = ""
    """Its name as chosen in the page (an uploaded file is renamed)."""
    randonneur: str = ""
    """Or one of randonneur_data's correspondences, by name."""
    name: str = ""
    """Of the mapping file; empty: after the file or the correspondence."""


class MappingChange(BaseModel):
    name: str | None = None
    description: str | None = None


def router(files: MappingFiles, uploaded=lambda path: None):
    from fastapi import APIRouter, HTTPException
    from fastapi.responses import Response

    api = APIRouter(prefix="/api/library/mappings")

    def found(id: str) -> dict:
        try:
            return files.get(id)
        except KeyError:
            raise HTTPException(404, f"No mapping file {id}") from None

    @api.get("")
    def list_files():
        """The mapping files (no rules)."""
        return [summary(m) for m in files.all()]

    @api.get("/randonneur")
    def list_randonneur():
        """randonneur_data's correspondences between biospheres, to import."""
        return randonneur_correspondences()

    @api.post("/import")
    def import_file(req: MappingImport):
        try:
            if req.randonneur:
                data = randonneur_file(req.randonneur)
                rules, left = parse_randonneur(data)
                made = files.create(req.name or req.randonneur, rules, data.get("source_id", ""),
                                    data.get("target_id", ""), data.get("description", ""),
                                    {"randonneur": req.randonneur})
            else:
                if not req.path.strip():
                    raise ValueError("Give the file, or one of randonneur_data's correspondences")
                path = Path(req.path.strip().strip("'\"")).expanduser()
                try:
                    raw = path.read_bytes()
                except OSError as e:
                    raise HTTPException(404, f"Cannot read {path}: {e.strerror or e}") from None
                try:
                    text = raw.decode("utf-8-sig")
                except UnicodeDecodeError:
                    text = raw.decode("cp1252", errors="replace")  # Excel's CSV on Windows
                filename = req.filename or path.name
                source = target = description = ""
                if text.lstrip().startswith("{"):
                    data = json.loads(text)
                    rules, left = parse_randonneur(data)
                    source, target = data.get("source_id", ""), data.get("target_id", "")
                    description = data.get("description", "")
                else:
                    rules, left = parse_csv(text)
                made = files.create(req.name or Path(filename).stem, rules, source, target, description,
                                    {"file": filename})
                uploaded(path)
        except ValueError as e:  # (a file that is not JSON too)
            raise HTTPException(400, str(e)) from None
        return {**summary(made), "left_out": left}

    @api.get("/{id}")
    def get_file(id: str, limit: int = 200):
        """A mapping file and its first ``limit`` rules."""
        mapping = found(id)
        return {**summary(mapping), "first": mapping["rules"][:max(0, limit)]}

    @api.post("/{id}")
    def change_file(id: str, req: MappingChange):
        found(id)
        try:
            return summary(files.update(id, req.name, req.description))
        except ValueError as e:
            raise HTTPException(400, str(e)) from None

    @api.post("/{id}/delete")
    def delete_file(id: str):
        """Delete a mapping file: databases built with it are shown as to rebuild."""
        found(id)
        files.delete(id)
        return [summary(m) for m in files.all()]

    @api.get("/{id}/csv")
    def export_file(id: str):
        mapping = found(id)
        filename = re.sub(r"[^\w.-]+", "_", mapping["name"])[:80] or "mapping"
        return Response(to_csv(mapping), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{filename}.csv"'})

    return api
