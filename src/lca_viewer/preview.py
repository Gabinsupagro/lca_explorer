# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The *Preview* of staged changes: the results with the changed amounts, computed in the app's model only.

The Brightway project is read (SQLite, read-only, without bw2data) and never written. For each process whose amounts
a staged change edits, its columns of ``A`` and ``B`` are computed twice from the stored exchanges, as Brightway's
``process()`` and ``multifunctional``'s allocation would: as stored, which has to give the built columns (else nothing
is previewed for it), and with the new amounts. Only the difference goes into the model.

``G`` is then corrected rather than solved again. With ``A' = A + dA`` (columns ``J`` changed) and ``G`` solving
``A^T G = U^T``, ``A'^T (G' - G) = dU^T - dA^T G``, whose rows outside ``J`` are zero: one factorisation of ``A'``
and as many solves as the fewer of the changed processes and the impact methods.

Previewed: amounts of exchanges, amounts of products and allocation percentages of existing datasets. Everything else
is named in ``left_out``: new and deleted datasets, added, removed and replaced exchanges, added and removed
co-products, flows and impact models.
"""

from __future__ import annotations

import math
import sqlite3
import time
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import scipy.sparse as sp

from . import sources
from .editing import _stored
from .model import G_CHUNK, BuiltDatabase
from .solver import SOLVER_LOCK, Solver

# Brightway's edge types (``bw2data.configuration.labels``): the sign they take in ``A``
POSITIVE = ("production", "generic production", "substitution")
NEGATIVE = ("technosphere", "generic consumption")
IMPLICIT_PRODUCTION = ("processwithreferenceproduct",)  # a node of this type without a production exchange makes 1

# Relative difference under which a column computed from the stored exchanges is the built one (amounts are float32)
SAME_COLUMN = 1e-5
# Relative change of a row of ``G`` from which its results are marked as changed
CHANGED = 1e-9


class Unpreviewable(Exception):
    """A change (or a part of one) that cannot be previewed, with the reason as the page shows it."""


@dataclass
class Edge:
    type: str
    input: tuple
    amount: float
    new: float  # with the staged amount (equal to ``amount`` when unchanged)


@dataclass
class Preview:
    model: BuiltDatabase | None  # None: no amount changed, there is nothing to show
    changed: int  # processes whose columns changed
    affected: int  # processes whose results changed
    left_out: list[dict]  # ``{"title", "what"}``
    seconds: float


class _Project:
    """The nodes of a project, read from its SQLite file."""

    def __init__(self, con):
        self.con = con
        self.ids: dict[tuple, tuple] = {}

    def node(self, key: tuple) -> tuple[int, str | None, str]:
        """``(id, type, name)`` of a node."""
        key = tuple(key)
        if key not in self.ids:
            row = self.con.execute("SELECT id, type, name FROM activitydataset WHERE database = ? AND code = ?",
                                   key).fetchone()
            if row is None:
                raise Unpreviewable(f"{key[1]} is no longer in {key[0]}")
            self.ids[key] = row
        return self.ids[key]


def _column(project: _Project, edges: list[tuple], kind: str | None, key: tuple) -> dict:
    """The column of a process from ``(type, input, amount)`` edges: ``{("A" | "B", node id): [value, size]}``, as
    ``process()`` writes it (amounts in float32, duplicates summed). ``size``: the sum of the magnitudes."""
    out: dict = {}

    def add(at, value):
        entry = out.setdefault(at, [np.float32(0), 0.0])
        entry[0] += np.float32(value)
        entry[1] += abs(float(value))

    made = False
    for edge_type, input_key, amount in edges:
        if edge_type in POSITIVE:
            made = True
            add(("A", project.node(input_key)[0]), amount)
        elif edge_type in NEGATIVE:
            add(("A", project.node(input_key)[0]), -amount)
        elif edge_type == "biosphere":
            add(("B", project.node(input_key)[0]), amount)
    if not made and kind in IMPLICIT_PRODUCTION:
        add(("A", project.node(key)[0]), 1.0)
    return {at: [float(value), size] for at, (value, size) in out.items()}


class _Model:
    """Where the nodes of the project are in the built model."""

    def __init__(self, model: BuiltDatabase):
        if model._node_rows is None or "id" not in model.flows:
            raise ValueError("Only a project built from Brightway can be previewed")
        self.model = model
        product_ids, product_rows, flow_ids, flow_rows = model._node_rows
        self.rows = {"A": dict(zip(product_ids.tolist(), product_rows.tolist())),
                     "B": dict(zip(flow_ids.tolist(), flow_rows.tolist()))}
        self.nodes = {name: {row: node for node, row in found.items()} for name, found in self.rows.items()}
        self.position = {int(i): j for j, i in enumerate(model.activities["id"].to_numpy())}

    def column(self, j: int) -> dict:
        out = {}
        for name, matrix in (("A", self.model.A), ("B", self.model.B)):
            a, b = matrix.indptr[j], matrix.indptr[j + 1]
            for row, value in zip(matrix.indices[a:b].tolist(), matrix.data[a:b].tolist()):
                out[(name, self.nodes[name][row])] = value
        return out


def _same_column(built: dict, computed: dict) -> bool:
    for at in {*built, *computed}:
        value, size = computed.get(at, (0.0, 0.0))
        if abs(built.get(at, 0.0) - value) > SAME_COLUMN * max(size, abs(built.get(at, 0.0))):
            return False
    return True


def _spec_edges(spec: dict, parts: dict, project: _Project, name_of) -> tuple[dict, dict, dict, list[str]]:
    """What a staged edit says of the stored dataset: ``(new amounts {exchange id}, new product amounts {exchange id},
    allocation {exchange id: factor}, left out)``. Exchanges are matched as :func:`editing._replace` matches them."""
    left_out: list[str] = []
    functional = parts["functional"]
    products = spec.get("products") or []
    amounts, made, shares = {}, {}, {}

    # products, by their code (a process with one product keeps it, whatever the form says)
    by_code = {e["input"][1]: e for e in functional}
    if len(functional) == 1 and len(products) == 1:
        pairs = [(functional[0], products[0])]
    else:
        pairs = [(by_code[p["code"]], p) for p in products if p.get("code") in by_code]
        if len(pairs) != len(functional) or len(pairs) != len(products):
            left_out.append("co-products added or removed, and the allocation with them")
    for edge, product in pairs:
        if float(product["amount"]) != float(edge["amount"]):
            made[edge["id"]] = float(product["amount"])
    if len(functional) > 1 and len(pairs) == len(functional) == len(products):
        total = sum(float(p.get("allocation") or 0) for _, p in pairs)
        if total:
            shares = {edge["id"]: float(p.get("allocation") or 0) / total for edge, p in pairs}

    made_by = {e["id"] for e in functional}
    pool = {e["id"]: e for e in parts["exchanges"] if e["id"] not in made_by
            and not (e["type"] == "production" and e["input"] == parts["key"])}
    rows, later = [], []
    for e in spec.get("exchanges") or []:
        edge = pool.pop(e.get("id"), None) if e.get("id") else None
        rows.append((e, edge)) if edge is not None else later.append(e)
    for e in later:
        wanted = (e["database"], e["code"])
        same = next((i for i, edge in pool.items() if edge["input"] == wanted
                     and (edge["type"] == "biosphere") == (e["section"] in ("resource", "emission"))), None)
        if same is None:
            left_out.append(f"the exchange added: {name_of(wanted)}")
        else:
            rows.append((e, pool.pop(same)))
    for e, edge in rows:
        amount = _stored(e["section"], float(e["amount"]), edge)
        if (e["database"], e["code"]) != edge["input"]:
            left_out.append(f"{name_of(edge['input'])} replaced by {name_of((e['database'], e['code']))}")
        elif amount != float(edge["amount"]):
            amounts[edge["id"]] = amount
    left_out += [f"the exchange removed: {name_of(edge['input'])}" for edge in pool.values()]
    return amounts, made, shares, left_out


def _dataset_columns(project: _Project, built: _Model, change: dict, parts: dict, name_of) -> tuple[list, list[str]]:
    """The columns a staged edit changes: ``[(position, delta {(matrix, node id): value}, edges)]``, and what of it is
    left out."""
    spec, key = change["spec"], parts["key"]
    amounts, made, shares, left_out = _spec_edges(spec, parts, project, name_of)
    exchanges, functional = parts["exchanges"], parts["functional"]

    def edge(e, factor=1.0, new_factor=1.0, new=None):
        value = float(e["amount"])
        return Edge(e["type"], e["input"], value * factor, (value if new is None else new) * new_factor)

    allocated = len(functional) > 1
    targets = []  # (key of the column's node, its edges, whether they are derived from the dataset by allocation)
    if allocated:
        others = [e for e in exchanges if not e.get("functional")]
        for product in functional:
            code, factor = product.get("mf_allocated_process_code"), product.get("mf_allocation_factor")
            if not code or factor is None:
                raise Unpreviewable("its allocation is not recorded")
            share = shares.get(product["id"], factor)
            if math.isclose(share, factor, rel_tol=1e-9):
                share = factor
            edges = [edge(e, factor, share, amounts.get(e["id"])) for e in others]
            edges.append(edge(product, new=made.get(product["id"])))
            targets.append(((key[0], code), edges, True))
    else:
        new = {**amounts, **made}
        targets.append((key, [edge(e, new=new.get(e["id"])) for e in exchanges], False))

    columns = []
    for node_key, edges, derived in targets:
        if all(e.amount == e.new for e in edges):
            continue
        node_id, kind, _ = project.node(node_key)
        j = built.position.get(node_id)
        if j is None:
            raise Unpreviewable("it is not in the built database: rebuild first")
        old = _column(project, [(e.type, e.input, e.amount) for e in edges], kind, node_key)
        stored = old
        if derived:
            stored = _column(project, [(e["type"], e["input"], float(e["amount"]))
                                       for e in sources._exchanges_of(project.con, node_key)], kind, node_key)
        current = built.column(j)
        if not _same_column(current, stored) or (derived and not _same_column(current, old)):
            raise Unpreviewable("its stored exchanges do not give the built results: rebuild first")
        new = _column(project, [(e.type, e.input, e.new) for e in edges], kind, node_key)
        delta = {at: new.get(at, (0.0,))[0] - old.get(at, (0.0,))[0] for at in {*old, *new}}
        delta = {at: value for at, value in delta.items() if value}
        if not delta:
            continue
        for name, node in delta:
            if node not in built.rows[name]:
                raise Unpreviewable("it exchanges something the built database does not hold: rebuild first")
        if current.get(("A", built.nodes["A"][j]), 0.0) + delta.get(("A", built.nodes["A"][j]), 0.0) == 0:
            raise Unpreviewable("its product amount would be zero")
        columns.append((j, delta, [(e.type, built.rows["B" if e.type == "biosphere" else "A"].get(project.node(e.input)[0]),
                                    e.amount, e.new) for e in edges if e.amount != e.new]))
    return columns, left_out


class _PreviewModel(BuiltDatabase):
    """A built database with changed amounts: its exchanges show them too."""

    amounts: dict  # position -> [(type, row, amount built, amount previewed)]
    previewed: np.ndarray  # whether the results of each process changed

    def exchange_details(self, index: int) -> list[dict]:
        found = [dict(e) for e in super().exchange_details(index)]
        used: set[int] = set()
        for kind, row, old, new in self.amounts.get(int(index), ()):
            for k, e in enumerate(found):
                if (k not in used and e["type"] == kind and e["row"] == row
                        and math.isclose(float(e.get("amount", 0.0)), old, rel_tol=SAME_COLUMN)):
                    e["amount"] = new
                    used.add(k)
                    break
        return found


def _solve(model: BuiltDatabase, A, B, columns: np.ndarray, dA, dB) -> tuple[np.ndarray, np.ndarray, Solver]:
    """``G'``, the rows of it that changed, and the factorisation of ``A'`` (see the module docstring)."""
    G, n = model.G, model.size
    methods = G.shape[1]
    k = len(columns)
    with SOLVER_LOCK:
        solver = Solver(A)
    new = G.copy()
    changed = np.zeros(n, bool)
    if methods:
        # R: the rows J of dU^T - dA^T G
        R = np.asarray((model.CF @ dB).todense()).T - np.asarray(dA.T @ G)
        place = sp.csc_matrix((np.ones(k), (columns, np.arange(k))), shape=(n, k))
        step = max(1, G_CHUNK // max(n, 1))
        if k <= methods:
            Y = np.empty((n, k))
            for a in range(0, k, step):
                Y[:, a:a + step] = solver.solve_transposed(place[:, a:a + step].toarray()).reshape(n, -1)
        for a in range(0, methods, step):
            part = R[:, a:a + step]
            delta = Y @ part if k <= methods else solver.solve_transposed(place @ part).reshape(n, -1)
            before = new[:, a:a + step]
            after = before + delta
            changed |= (np.abs(delta) > CHANGED * np.maximum(np.abs(before), np.abs(after))).any(axis=1)
            new[:, a:a + step] = after
    changed[columns] = True
    return new, changed, solver


def preview(model: BuiltDatabase, changes: list[dict], database_file) -> Preview:
    """The preview of the staged ``changes`` on ``model``, which is left as it is. ``database_file``: the SQLite file
    (``lci/databases.db``) of the Brightway project the model was built from, read only."""
    start = time.perf_counter()
    built = _Model(model)
    left_out: list[dict] = []
    columns: dict[int, tuple] = {}
    path = Path(database_file)
    with closing(sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)) as con:
        project = _Project(con)

        def name_of(key) -> str:
            try:
                return project.node(key)[2] or key[1]
            except Unpreviewable:
                return key[1]

        for change in changes:
            title = change.get("title") or change.get("kind") or "change"
            kind = change.get("kind")
            if kind != "edit":
                what = {"create": "a new dataset", "delete": "a deletion", "flow": "a change of an elementary flow",
                        "model": "a change of an impact model"}.get(kind, "this change")
                left_out.append({"title": title, "what": what})
                continue
            try:
                parts = sources.dataset_parts(con, change["database"], change["code"])
                found, skipped = _dataset_columns(project, built, change, parts, name_of)
            except (Unpreviewable, ValueError) as e:
                left_out.append({"title": title, "what": f"all of it: {e}"})
                continue
            left_out += [{"title": title, "what": what} for what in skipped]
            if not found and not skipped:
                left_out.append({"title": title, "what": "no amount changed (the rest does not change results)"})
            for j, delta, edges in found:
                columns[j] = (delta, edges)

    if not columns:
        return Preview(None, 0, 0, left_out, time.perf_counter() - start)
    J = np.array(sorted(columns), dtype=np.int64)
    shape = {"A": model.A.shape, "B": model.B.shape}
    deltas = {}
    for name in ("A", "B"):
        rows, cols, values = [], [], []
        for at, j in enumerate(J.tolist()):
            for (matrix, node), value in columns[j][0].items():
                if matrix == name:
                    rows.append(built.rows[name][node])
                    cols.append(at)
                    values.append(value)
        deltas[name] = sp.csc_matrix((values, (rows, cols)), shape=(shape[name][0], len(J)))
    # the delta of the columns J, at their positions in the matrices
    spread = sp.csr_matrix((np.ones(len(J)), (np.arange(len(J)), J)), shape=(len(J), model.size))
    A = sp.csc_matrix(model.A + deltas["A"] @ spread)
    B = sp.csc_matrix(model.B + deltas["B"] @ spread)

    out = _PreviewModel(A=A, B=B, activities=model.activities, flows=model.flows, methods=model.methods,
                        details=model.details, exchanges=model.exchanges, unlinked=model.unlinked)
    G, changed, solver = _solve(model, out.A, out.B, J, deltas["A"], deltas["B"])
    out._G, out._solver, out._CF = G, solver, model.CF
    # read from the same files as the built database; ``_directory`` stays None: nothing of a preview is written
    for name in ("_details_paths", "_exchanges_path", "_exchange_parts", "_node_rows"):
        setattr(out, name, getattr(model, name))
    if hasattr(model, "project_cache"):
        out.project_cache = model.project_cache
    out.amounts = {int(j): columns[int(j)][1] for j in J}
    out.previewed = changed
    return Preview(out, len(J), int(changed.sum()), left_out, time.perf_counter() - start)


# ---------------------------------------------------------------- after Brightway is updated

# Relative difference between a previewed and a rebuilt result from which it is reported (amounts are float32)
DIFFERENT = 1e-5


def snapshot(model: BuiltDatabase) -> dict:
    """What :func:`compare` keeps of a previewed database."""
    return {"keys": list(zip(model.activities["database"].tolist(), model.activities["code"].tolist())),
            "names": model.activities["name"].tolist(), "methods": [tuple(m.name) for m in model.methods],
            "G": model.G}


def compare(previewed: dict, rebuilt: BuiltDatabase) -> dict:
    """The previewed results against those of the database built after Brightway was updated:
    ``{"processes" (compared), "different" (of them), "largest" (relative difference), "examples": [names]}``."""
    at = {key: i for i, key in enumerate(zip(rebuilt.activities["database"].tolist(),
                                             rebuilt.activities["code"].tolist()))}
    pairs = [(i, at[key]) for i, key in enumerate(previewed["keys"]) if key in at]
    columns = {tuple(m.name): k for k, m in enumerate(rebuilt.methods)}
    methods = [(k, columns[name]) for k, name in enumerate(previewed["methods"]) if name in columns]
    if not pairs or not methods:
        return {"processes": 0, "different": 0, "largest": 0.0, "examples": []}
    before, after = map(np.array, zip(*pairs))
    G = rebuilt.G
    worst = np.zeros(len(pairs))
    for k, other in methods:
        a, b = previewed["G"][before, k], G[after, other]
        scale = np.maximum(np.abs(a), np.abs(b))
        small = 1e-9 * (scale.max() if len(scale) else 0.0)  # rounding noise of results near zero
        relative = np.divide(np.abs(a - b), scale, out=np.zeros_like(a), where=scale > small)
        worst = np.maximum(worst, relative)
    different = np.flatnonzero(worst > DIFFERENT)
    order = different[np.argsort(-worst[different])]
    return {"processes": len(pairs), "different": int(len(different)), "largest": float(worst.max()),
            "examples": [previewed["names"][before[i]] for i in order[:3]]}
