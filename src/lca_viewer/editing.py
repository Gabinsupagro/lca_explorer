# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Changes to Brightway projects made from the app: create, delete and restore projects, delete
their databases, and write, edit and delete datasets (the *Create dataset* panel).

These use bw2data on the Brightway data folder of ``BRIGHTWAY2_DIR``: the server runs them
in a separate ``lca-viewer`` process (``lca-viewer project …``, ``lca-viewer dataset …``),
as it does for imports and builds.

A dataset is written with products (several with allocation
percentages), avoided products, inputs from the technosphere and from nature, emissions and
waste to treatment, each exchange with a comment and an optional uncertainty, and whatever
fields its database records of it: the app names none, and keeps their types. A dataset with co-products is a multifunctional process of
Brightway's ``multifunctional`` library, allocated with its ``manual_allocation`` strategy into
read-only single-output processes, one per product, as for an imported SimaPro CSV.

A dataset can be written again in place (``write_dataset`` with ``code``) and deleted
(``delete_dataset``), changing the products down to one or up to several: the nodes of the products keep
their codes, so the datasets using them stay linked, and a product that is used elsewhere cannot be
removed, nor a dataset with a product used elsewhere. Each change is one SQLite transaction, and the
database is processed again before it ends, so the matrices a model is built from are never out of step with
the data. Any dataset can be edited, ecoinvent's included: its exchanges are changed one by one, by
id, and only what was changed (amount, comment, uncertainty, pedigree, formula) is written, the rest staying; an exchange can be linked
to another process or flow (a supplier replaced) with its amount and the rest kept. Datasets that other
databases use are then to be built again: the databases that use the edited one see their results change.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from .query import makes_waste
from .sources import (EXCHANGE_CORE, FLOW_TYPES, UNCERTAINTY_PARAMETERS, changed_since_staged, exchange_fields, plain,
                      process_fields, product_fields, stale_message)

UNCERTAINTY_KEYS = ("uncertainty type", "loc", "scale", "shape", "minimum", "maximum", "negative", "scale without pedigree")

# Exchange sections of a dataset -> (Brightway edge type, sign of the amount entered)
SECTIONS = {
    "avoided": ("substitution", 1),
    "technosphere": ("technosphere", 1),
    "resource": ("biosphere", 1),
    "emission": ("biosphere", 1),
    # Waste is an output of the process: whoever treats it makes it in a negative quantity (``query.makes_waste``), so
    # the exchange is stored as a negative input. A treatment sold as a service is an ordinary technosphere input.
    "waste": ("technosphere", -1),
}


def init_folder() -> None:
    """The Brightway data folder, made as Brightway makes it the first time it runs:
    ``projects.db`` and an empty ``default`` project."""
    import bw2data as bd

    print(f"Brightway projects: {', '.join(sorted(p.name for p in bd.projects))}", flush=True)


def create_project(name: str, setup: bool = False) -> None:
    """A new Brightway 2.5 project; with ``setup``, the biosphere and impact methods bundled with
    bw2io (ecoinvent 3.9), needed to import ecoSpold2 or SimaPro CSV databases into it."""
    import bw2data as bd

    if name in bd.projects:
        raise SystemExit(f"Project {name!r} already exists")
    bd.projects.set_current(name)  # creates it
    print(f"Created project {name}", flush=True)
    if setup:
        from .importing import setup_project

        print("Installing the biosphere and the impact methods (a few minutes)", flush=True)
        setup_project(name)
        print(f"{len(bd.methods)} impact methods installed", flush=True)


def copy_project(name: str, to: str) -> None:
    """A copy of a project (all its databases and impact methods) under another name."""
    import bw2data as bd

    if name not in bd.projects:
        raise SystemExit(f"No project {name!r}")
    if not to.strip():
        raise SystemExit("Give the copy a name")
    if to in bd.projects:
        raise SystemExit(f"Project {to!r} already exists")
    bd.projects.set_current(name, update=False)
    print(f"Copying project {name} as {to}", flush=True)
    bd.projects.copy_project(to, switch=False)
    print(f"Project {to} is ready", flush=True)


def rename_project(name: str, to: str) -> None:
    """Rename a project: a copy under the new name, then the old one is deleted."""
    import bw2data as bd

    copy_project(name, to)
    bd.projects.set_current(to, update=False)
    try:
        bd.projects.delete_project(name, delete_dir=True)
    except Exception as e:
        if name not in bd.projects:  # gone from the list, only its folder is left (a file in use): renamed all the same
            print(f"Project {name} is now {to}; its old folder could not be removed ({e})", flush=True)
            return
        # the old project is whole: the copy goes, so that nothing is left half done and the rename can be tried again
        bd.projects.set_current(name, update=False)
        bd.projects.delete_project(to, delete_dir=True)
        raise SystemExit(f"{name} could not be deleted ({e}): it keeps its name") from e
    print(f"Project {name} is now {to}", flush=True)


def delete_project(name: str) -> None:
    """Delete a project and its folder."""
    import bw2data as bd

    if name not in bd.projects:
        raise SystemExit(f"No project {name!r}")
    others = [p.name for p in bd.projects if p.name != name]
    if not others:
        raise SystemExit("Brightway keeps at least one project in a folder: create another one first")
    bd.projects.set_current(others[0], update=False)
    bd.projects.delete_project(name, delete_dir=True)
    print(f"Deleted project {name}", flush=True)


def delete_database(project: str, name: str) -> None:
    """Delete a database from a project, unless another database of the project links to it."""
    import bw2data as bd

    if project not in bd.projects:
        raise SystemExit(f"No project {project!r}")
    bd.projects.set_current(project)
    if name not in bd.databases:
        raise SystemExit(f"No database {name!r} in project {project!r}")
    users = sorted(d for d, meta in bd.databases.items() if d != name and name in meta.get("depends", []))
    if users:
        raise SystemExit(f"{name} is used by {', '.join(users)}: remove {'it' if len(users) == 1 else 'them'} first")
    del bd.databases[name]
    print(f"Deleted database {name} from project {project}", flush=True)


def rename_database(project: str, name: str, new_name: str) -> None:
    """Rename a database of a project (the links of its own exchanges follow), unless another database
    of the project links to it: those links would break."""
    import bw2data as bd

    new_name = new_name.strip()
    if not new_name:
        raise SystemExit("Give the database a new name")
    if project not in bd.projects:
        raise SystemExit(f"No project {project!r}")
    bd.projects.set_current(project)
    if name not in bd.databases:
        raise SystemExit(f"No database {name!r} in project {project!r}")
    if new_name in bd.databases:
        raise SystemExit(f"Project {project!r} already has a database {new_name!r}")
    users = sorted(d for d, meta in bd.databases.items() if d != name and name in meta.get("depends", []))
    if users:
        raise SystemExit(f"{name} is used by {', '.join(users)}: it cannot be renamed while they link to it")
    print(f"Renaming {name} to {new_name} (a minute or two for a large database)", flush=True)
    bd.Database(name).rename(new_name)
    print(f"Renamed database {name} to {new_name} in project {project}", flush=True)


def _methods_in(project: str, names: list) -> list[tuple]:
    """``names`` as the impact methods of the project (the current one afterwards), all there."""
    import bw2data as bd

    if project not in bd.projects:
        raise SystemExit(f"No project {project!r}")
    bd.projects.set_current(project)
    found = [tuple(name) for name in names]
    missing = [name for name in found if name not in bd.methods]
    if missing:
        raise SystemExit(f"No impact method {' | '.join(missing[0])!r} in project {project!r}")
    return found


def delete_methods(project: str, names: list) -> None:
    """Delete impact models from a project (their names, Brightway's "methods")."""
    import bw2data as bd

    found = _methods_in(project, names)
    for name in found:
        bd.Method(name).deregister()
    print(f"Deleted {len(found)} impact models from project {project}", flush=True)


def _copy_method(old: tuple, new: tuple, flows: set) -> None:
    """An impact model copied under a new name, with every factor. ``flows``: the ids of the project's flows."""
    import bw2data as bd

    data = bd.Method(old).load()
    method = bd.Method(new)
    method.register(**bd.methods[old])
    # Brightway cannot compute with a factor on a deleted flow, and a copy that tries leaves a broken file: computed
    # without those factors, then every one written
    kept = [row for row in data if not isinstance(row[0], int) or row[0] in flows]
    method.write(kept)
    if len(kept) < len(data):
        method.write(data, process=False)


def rename_methods(project: str, renames: list) -> None:
    """Rename impact models of a project: ``renames``, ``[old name, new name]`` pairs. Brightway has no rename: each is
    copied under its new name, then deleted. Nothing is changed unless every new name is free."""
    import bw2data as bd

    olds = _methods_in(project, [old for old, _ in renames])
    news = [tuple(str(part).strip() for part in new) for _, new in renames]
    if not all(news) or not all(all(new) for new in news):
        raise SystemExit("An impact model needs a name, with no part left empty")
    taken = [new for k, new in enumerate(news) if new in bd.methods or new in news[:k]]
    if taken:
        raise SystemExit(f"Project {project!r} already has an impact method {' | '.join(taken[0])!r}")
    from bw2data.backends.schema import ActivityDataset

    flows = {i for (i,) in ActivityDataset.select(ActivityDataset.id).tuples()}
    done = []
    try:
        for old, new in zip(olds, news):
            done.append(new)
            _copy_method(old, new, flows)
            print(f"Copied {' | '.join(old)} to {' | '.join(new)}", flush=True)
    except BaseException:
        for new in done:
            if new in bd.methods:
                bd.Method(new).deregister()
        raise
    for old in olds:
        bd.Method(old).deregister()
    print(f"Renamed {len(olds)} impact models in project {project}", flush=True)


def copy_database(project: str, name: str, new_name: str, from_project: str | None = None) -> None:
    """A copy of a database as ``new_name`` in ``project``: of one of the same project, or of one of ``from_project``.
    From another project the databases it links to (its biosphere, its background) must be in ``project`` by the same
    names: the copy links to those."""
    import bw2data as bd

    new_name = new_name.strip()
    if not new_name:
        raise SystemExit("Give the copy a name")
    source_project = from_project or project
    for p in {project, source_project}:
        if p not in bd.projects:
            raise SystemExit(f"No project {p!r}")
    bd.projects.set_current(source_project)
    if name not in bd.databases:
        raise SystemExit(f"No database {name!r} in project {source_project!r}")
    if source_project == project:
        if new_name in bd.databases:
            raise SystemExit(f"Project {project!r} already has a database {new_name!r}")
        print(f"Copying {name} to {new_name}", flush=True)
        bd.Database(name).copy(new_name)
        print(f"Copied database {name} to {new_name} in project {project}", flush=True)
        return
    source = bd.Database(name)
    meta = dict(bd.databases[name])
    depends = [d for d in meta.get("depends", []) if d != name]
    print(f"Reading {name} from project {source_project}", flush=True)
    data = source.relabel_data(source.load(), name, new_name)
    bd.projects.set_current(project)
    if new_name in bd.databases:
        raise SystemExit(f"Project {project!r} already has a database {new_name!r}")
    missing = [d for d in depends if d not in bd.databases]
    if missing:
        raise SystemExit(f"{project} has no {', '.join(missing)}, which {name} links to: add "
                         f"{'it' if len(missing) == 1 else 'them'} to {project} first")
    print(f"Copying {name} into project {project} as {new_name}", flush=True)
    target = bd.Database(new_name)
    target.register(format=f"Copied from '{name}' of project '{source_project}'", depends=depends)
    target.write(data, searchable=meta.get("searchable", True))
    print(f"Copied database {name} from project {source_project} to {new_name} in project {project}", flush=True)


def restore_project(path, name: str | None = None) -> str:
    """A project from a Brightway backup archive (``.tar.gz``, e.g. BAFU from files.brightway.dev)."""
    import bw2data as bd
    import bw2io as bi

    if name and name in bd.projects:
        raise SystemExit(f"Project {name!r} already exists: choose another name")
    print("Restoring the project (a minute or two for a large one)", flush=True)
    try:
        restored = bi.restore_project_directory(path, project_name=name or None, overwrite_existing=False)
    except ValueError as e:
        raise SystemExit(str(e)) from None
    print(f"Restored project {restored}", flush=True)
    return restored


def _lognormal(amount: float, sd2) -> dict:
    """SimaPro's lognormal uncertainty (the squared geometric standard deviation, SD²) in Brightway's terms."""
    if not sd2:
        return {}
    sd2 = float(sd2)
    if sd2 <= 1 or not amount:
        raise ValueError(f"SD² must be greater than 1 and the amount not zero (got {sd2} for {amount})")
    return {"uncertainty type": 2, "loc": math.log(abs(amount)), "scale": 0.5 * math.log(sd2), "negative": amount < 0}


def _numbers(fields: dict) -> dict:
    """The uncertainty and pedigree of :func:`exchange_fields` as numbers, to compare what was typed with what is stored."""
    uncertainty = {k: float(v) for k, v in (fields.get("uncertainty") or {}).items() if v not in (None, "")}
    uncertainty.setdefault("type", 0.0)
    pedigree = {k: float(v) for k, v in (fields.get("pedigree") or {}).items() if v not in (None, "")}
    return {"uncertainty": uncertainty, "pedigree": pedigree}


def _same(a: dict, b: dict) -> bool:
    return a.keys() == b.keys() and all(abs(a[k] - b[k]) <= 1e-9 * max(1.0, abs(a[k])) for k in a)


def _uncertainty(amount: float, uncertainty: dict) -> dict:
    """What an exchange stores for the uncertainty typed (:func:`exchange_fields`): what is typed, nothing computed
    from the pedigree (how scores add to an uncertainty is a convention of a database, not Brightway's)."""
    kind = int(float(uncertainty.get("type") or 0))
    if kind in (0, 1):
        return {"uncertainty type": kind, "loc": amount}
    if kind not in UNCERTAINTY_PARAMETERS:
        raise ValueError(f"Unknown uncertainty type {kind}")
    given = {k: float(v) for k, v in uncertainty.items()
             if (k in UNCERTAINTY_PARAMETERS[kind] or (k == "loc" and kind == 3)) and v not in (None, "")}
    if kind == 2:
        sd2, basic = given.get("sd2"), given.get("sd2_basic")
        if sd2 is None or not amount or not sd2 > 1 or (basic is not None and not basic >= 1):
            raise ValueError(f"A lognormal uncertainty needs an SD² greater than 1 and an amount not zero (got {sd2} for {amount})")
        return {"uncertainty type": 2, "loc": math.log(abs(amount)), "scale": 0.5 * math.log(sd2), "negative": amount < 0,
                **({} if basic is None else {"scale without pedigree": 0.5 * math.log(basic)})}
    if kind in (3, 5):  # the mean of a normal, the mode of a triangular: the amount unless said otherwise
        given.setdefault("loc", amount)
    missing = [k for k in UNCERTAINTY_PARAMETERS[kind] if k not in given and not (k == "loc" and kind >= 8)]
    if missing:
        raise ValueError(f"The uncertainty of an exchange of {amount} needs its {', '.join(missing)}")
    if "minimum" in given and "maximum" in given and not given["minimum"] < given["maximum"]:
        raise ValueError(f"The minimum of an uncertainty must be less than its maximum (got {given['minimum']} and {given['maximum']})")
    return {"uncertainty type": kind, **given}


def _exchange_changes(data: dict, amount: float, e: dict) -> tuple[dict, list]:
    """``(what to set, what to remove)`` on an exchange holding ``data`` for the uncertainty, pedigree, formula and
    variable of the form ``e``: nothing where they say what is stored."""
    values, gone = {}, []
    stored = exchange_fields(data)
    if "uncertainty" in e or "pedigree" in e:
        typed = {"uncertainty": e.get("uncertainty", stored["uncertainty"]), "pedigree": e.get("pedigree", stored["pedigree"])}
        was, now = _numbers(stored), _numbers(typed)
        if not _same(was["pedigree"], now["pedigree"]):
            if now["pedigree"]:
                values["pedigree"] = {k: int(v) if v.is_integer() else v for k, v in now["pedigree"].items()}
            else:
                gone.append("pedigree")
        if not _same(was["uncertainty"], now["uncertainty"]):
            new = _uncertainty(amount, typed["uncertainty"])
            values.update(new)
            gone += [k for k in UNCERTAINTY_KEYS if k not in new]
    for key, name in (("formula", "formula"), ("variable", "variable name")):
        if key in e and (e[key] or "").strip() != stored[key].strip():
            if (e[key] or "").strip():
                values[name] = e[key].strip()
            else:
                gone.append(name)
    return values, gone


def _typed(value, held):
    """A value as the page sends it back, in the types of what was held: what was not typed over is kept as it is;
    a text typed over a number is one, over true or false likewise; pairs stay tuples."""
    if held is not None and plain(held) == value:
        return held
    if isinstance(value, dict):
        old = held if isinstance(held, dict) else {}
        return {k: _typed(v, old.get(k)) for k, v in value.items()
                if v not in ("", None, [], {}) or (k in old and plain(old[k]) == v)}
    if isinstance(value, list):
        old = list(held) if isinstance(held, (list, tuple)) else []
        pairs = all(isinstance(x, list) and len(x) == 2 for x in value) and (not old or isinstance(old[0], tuple))
        out = [_typed(v, old[i] if i < len(old) else (old[0] if old and isinstance(old[0], (int, float)) else None))
               for i, v in enumerate(value) if v not in ("", None) and not (pairs and v[1] in ("", None))]
        if pairs:
            out = [tuple(x) for x in out]
        return tuple(out) if isinstance(held, tuple) else out
    if isinstance(held, bool) and isinstance(value, str):
        return {"true": True, "false": False}.get(value.strip().lower(), value)
    if isinstance(held, (int, float)) and isinstance(value, str):
        try:
            number = float(value)
        except ValueError:
            raise ValueError(f"{value!r} is not a number (it replaces {held})") from None
        return int(number) if isinstance(held, int) and number.is_integer() else number
    return value


def _field_changes(held: dict, shown: dict, typed: dict) -> dict:
    """What the page typed over the fields ``shown`` of a node or exchange holding ``held``: ``{field: new value}``,
    None for those taken away. Fields not typed over are not in it."""
    changes = {}
    for key in {*shown, *typed}:
        if key in typed and key in shown and typed[key] == shown[key]:
            continue
        value = typed.get(key)
        changes[key] = None if value in ("", None, [], {}) else _typed(value, held.get(key))
        if changes[key] in ("", [], {}, ()):
            changes[key] = None
    return changes


def _apply_fields(node, process: dict) -> None:
    """Write the fields of the form onto a node, those that differ from what it holds."""
    fields = process.get("fields")
    if fields is None:  # a spec that says nothing of them (a change staged by an earlier version): they stay
        if process.get("documentation"):
            node._data["documentation"] = {k: v for k, v in process["documentation"].items() if v}
        return
    for key, value in _field_changes(node._data, process_fields(node._data), fields).items():
        if value is None:
            node._data.pop(key, None)
        else:
            node._data[key] = value


def _product_values(data: dict, p: dict) -> dict:
    """What a production exchange holding ``data`` takes of the other fields of its product (None: taken away)."""
    if p.get("fields") is None:
        return {}
    changes = _field_changes(data, product_fields(data), p["fields"])
    if "properties" in changes:  # the allocation percentage the app keeps among them stays
        allocation = (data.get("properties") or {}).get("manual_allocation")
        if allocation is not None:
            changes["properties"] = {**(changes["properties"] or {}), "manual_allocation": allocation}
    return changes


def _supplier(node):
    """The node a technosphere exchange links to: a process's product node when it has a separate
    one (SimaPro imports, allocated processes), else the process itself. The product is the
    functional exchange's (a waste treatment's is a technosphere exchange); SimaPro's "waste to
    treatment" are production exchanges too, but not functional."""
    functional = [e.input for e in node.exchanges() if e.get("functional")]
    if len(functional) == 1:
        return functional[0]
    produced = [e.input for e in node.production() if e.get("functional") is None and e.get("amount")]
    if len(produced) == 1 and produced[0].key != node.key:
        return produced[0]
    return node


def _headed(texts: dict, level: int = 2) -> str:
    """Texts nested by name as one Markdown text, each under a heading of its name."""
    parts = []
    for name, value in texts.items():
        body = _headed(value, level + 1) if isinstance(value, dict) else str(value or "")
        if body.strip():
            parts.append(f"{'#' * min(level, 6)} {name}\n\n{body}")
    return "\n\n".join(parts)


def _comment(bd, database: str, comment):
    """The comment as a database takes it. Brightway's search of a database takes one text: nested texts go into a
    searchable database under Markdown headings, and stay nested in the others."""
    if isinstance(comment, dict) and bd.databases[database].get("searchable", True):
        return _headed(comment)
    return comment or ""


def _atomic():
    """One SQLite transaction on the project's database: what is written inside it is all kept, or none."""
    from bw2data.backends import sqlite3_lci_db

    return sqlite3_lci_db.atomic()


def _dataset_node(bd, database: str, code: str):
    """The node of the dataset of a process: its parent, for a process allocated from a multi-output one;
    for a product, the dataset producing it."""
    from bw2data.backends.schema import ExchangeDataset as ED
    from bw2data.errors import UnknownObject

    try:
        node = bd.get_node(database=database, code=code)
        if node.get("type") == "product":
            producer = ED.select(ED.output_database, ED.output_code).where(
                ED.input_database == database, ED.input_code == code, ED.type == "production").order_by(ED.id).first()
            if producer:
                node = bd.get_node(database=producer.output_database, code=producer.output_code)
        if node.get("type") == "readonly_process" and node.get("mf_parent_key"):
            node = bd.get_node(database=node["mf_parent_key"][0], code=node["mf_parent_key"][1])
    except UnknownObject:
        raise ValueError(f"No process {code!r} in {database!r}") from None
    return node


def _functional_edges(node) -> list:
    """The edges that make the products of a process: the functional ones or, as in ecoinvent, its
    production edge to itself."""
    edges = list(node.exchanges())
    functional = [e for e in edges if e.get("functional")]
    return functional or [e for e in edges if e["type"] == "production" and e["input"] == node.key
                          and e.get("functional") is None]


def _own_keys(node) -> set:
    """The nodes that go with a dataset: itself, its allocated processes and its products."""
    own = {node.key}
    for e in _functional_edges(node):
        own.add(e.input.key)
        if e.get("mf_allocated_process_code"):
            own.add((node["database"], e["mf_allocated_process_code"]))
    return own


def _used_by(bd, keys, own: set) -> dict:
    """The datasets of the project that take one of the nodes ``keys`` as input, other than the
    dataset itself (``own``): ``{(database, code): name}``. Every database of the project counts, and
    an allocated process stands for its parent."""
    from bw2data.backends.schema import ExchangeDataset as ED
    from bw2data.errors import UnknownObject

    users = {}
    for key in keys:
        query = ED.select(ED.output_database, ED.output_code).where(
            ED.input_database == key[0], ED.input_code == key[1], ED.type != "biosphere").limit(60)
        for user in {(e.output_database, e.output_code) for e in query}:
            if user in own:
                continue
            try:
                node = _dataset_node(bd, *user)
            except (ValueError, UnknownObject):
                continue
            if node.key not in own:
                users[node.key] = f"{node['name']} ({node['database']})"
    return users


def _refuse(what: str, users: dict) -> None:
    if users:
        names = sorted(users.values())
        listed = ", ".join(names[:5]) + (f" and {len(names) - 5} more" if len(names) > 5 else "")
        raise ValueError(f"{what} is used by {listed}: remove it from {'them' if len(names) > 1 else 'it'} first")


def _check_waste(node) -> None:
    """Refuse as *Waste to treatment* what does not treat a waste: its amount, stored negative, would count backwards."""
    from bw2data.backends.schema import ExchangeDataset as ED

    made = [(e["type"], e) for e in _functional_edges(node)]
    if not made:  # a product node: what the processes making it do
        query = ED.select(ED.type, ED.data).where(ED.input_database == node["database"], ED.input_code == node["code"],
                                                  ED.type.in_(["production", "technosphere"]))
        made = [(e.type, e.data) for e in query if e.data.get("functional")]
    if not any(makes_waste(kind, data) for kind, data in made):
        raise ValueError(f"{node['name']} does not treat a waste, so it cannot take one as waste to treatment: add it "
                         f"as an input from technosphere")


def _stored(section: str, amount: float, edge=None) -> float:
    """The amount to store for an exchange of the form. A new one takes the sign of its section (waste to
    treatment is negative); one that exists keeps its own convention: a negative input of the technosphere
    is shown positive in the form, in waste or avoided products."""
    if edge is not None:
        return -amount if edge["type"] == "technosphere" and section in ("waste", "avoided") and float(edge["amount"]) < 0 else amount
    return SECTIONS[section][1] * amount


def _write_exchanges(bd, node, exchanges: list[dict]) -> None:
    for e in exchanges:
        if e["section"] not in SECTIONS:
            raise ValueError(f"Unknown exchange section {e['section']!r}")
        kind, _ = SECTIONS[e["section"]]
        other = bd.get_node(database=e["database"], code=e["code"])
        if e["section"] == "waste":
            _check_waste(other)
        if kind != "biosphere":
            other = _supplier(other)
        amount = _stored(e["section"], float(e["amount"]))
        if "uncertainty" in e:
            more, _ = _exchange_changes({}, amount, e)
        else:
            more = _lognormal(amount, e.get("sd2"))
        node.new_edge(input=other, type=kind, amount=amount, comment=e.get("comment") or "", **more).save()


def _sd2_of(edge):
    if edge.get("uncertainty type") == 2 and edge.get("scale") is not None:
        return round(math.exp(2 * float(edge["scale"])), 6)
    return None


def _update_exchange(bd, edge, e: dict) -> None:
    """Change an exchange to what the form says, touching nothing else: what the form says unchanged (pedigree,
    formula, uncertainty) and what it does not hold (properties) stay as they are. A lognormal uncertainty, or the mean
    of a normal one, follows the amount. The exchange can be linked to another process or flow (a supplier replaced):
    its amount and the rest stay."""
    amount = _stored(e["section"], float(e["amount"]), edge)
    comment = e.get("comment") or ""
    changed = False
    if (e.get("database"), e.get("code")) != tuple(edge["input"]):
        other = bd.get_node(database=e["database"], code=e["code"])
        if edge["type"] != "biosphere":
            other = _supplier(other)
        if other.key != tuple(edge["input"]):
            if e["section"] == "waste":
                _check_waste(other)
            edge["input"] = other.key
            changed = True
    if amount != float(edge["amount"]):
        edge["amount"] = amount
        changed = True
        if edge.get("uncertainty type") == 2 and amount:
            edge["loc"], edge["negative"] = math.log(abs(amount)), amount < 0
        elif edge.get("uncertainty type") == 3:
            edge["loc"] = amount
    if comment != (edge.get("comment") or ""):
        edge["comment"] = comment
        changed = True
    if "uncertainty" in e:
        values, gone = _exchange_changes(edge._data, amount, e)
        for k, v in values.items():
            edge[k] = v
        for k in gone:
            if k in edge._data:
                edge._data.pop(k)
                changed = True
        changed = changed or bool(values)
    else:  # a form that only says an SD² (staged by an earlier version of the app)
        sd2 = float(e["sd2"]) if e.get("sd2") else None
        before = _sd2_of(edge)
        if sd2 is not None and (before is None or abs(sd2 - before) > 1e-6 * sd2):
            for k, v in _lognormal(amount, sd2).items():
                edge[k] = v
            changed = True
        elif sd2 is None and before is not None:  # the lognormal uncertainty was taken away
            for k in ("uncertainty type", "loc", "scale", "negative", "scale without pedigree", "pedigree"):
                edge._data.pop(k, None)
            changed = True
    if changed:
        edge.save()


def _new_product(db, p: dict, location: str):
    product = db.new_node(code=uuid4().hex, type="product", name=p["name"].strip(), unit=p.get("unit") or "unit",
                          location=location)
    product.save()
    return product


def _functional_edge(node, product, p: dict, flags: dict | None = None, held: dict | None = None) -> None:
    """The production exchange of a product; ``held``: the data of the one it takes the place of."""
    held = {k: v for k, v in (held or {}).items() if k not in EXCHANGE_CORE and not k.startswith("mf_")}
    data = {**held, **_product_values(held, p), **(flags or {})}
    data["properties"] = {**(data.get("properties") or {}), "manual_allocation": float(p.get("allocation") or 100)}
    node.new_edge(input=product, type="production", amount=float(p["amount"]), functional=True,
                  comment=p.get("comment") or "", **{k: v for k, v in data.items() if v is not None}).save()


def _finish(db, node, several: bool, process: bool = True) -> dict:
    """Save the node once its exchanges are written (which sets its type), allocate it, and process the
    database (unless that is done later, once for several changes)."""
    node.save()
    if several:
        node.allocate("manual_allocation")
        codes = [e["mf_allocated_process_code"] for e in node.exchanges() if e.get("functional")]
    else:
        codes = [node["code"]]
    if process:
        db.process()
    return {"database": db.name, "code": node["code"], "codes": codes}


def check_spec(spec: dict) -> tuple:
    """What does not need the project to tell a spec is wrong: ``(database, process, products, exchanges)``."""
    process, products, exchanges = spec["process"], spec["products"], spec.get("exchanges", [])
    name = (spec.get("database") or "").strip()
    if not name:
        raise ValueError("Choose a database to write the dataset into")
    if not (process.get("name") or "").strip():
        raise ValueError("The process needs a name")
    if not products or any(not (p.get("name") or "").strip() or not float(p.get("amount") or 0) for p in products):
        raise ValueError("Each product needs a name and an amount")
    if len(products) > 1:
        shares = [float(p.get("allocation") or 0) for p in products]
        if any(s < 0 for s in shares) or abs(sum(shares) - 100) > 1e-6:
            raise ValueError(f"The allocation percentages of the products must add up to 100 (they add up to {sum(shares):g})")
    if spec.get("code") and spec.get("new_database"):
        raise ValueError("A dataset is edited in the database it is in")
    return name, process, products, exchanges


def write_dataset(project: str, spec: dict) -> dict:
    """Write a dataset into ``spec["database"]`` of ``project``, or write one again in place;
    returns ``{"database", "code", "codes"}``: the dataset's code and the codes of the processes the
    app can use (one per product).

    ``spec``: ``{"database", "new_database", "code", "process": {"name", "location", "comment",
    "fields": {field: value}}, "products": [{"code", "name", "amount", "unit", "allocation",
    "comment"}], "exchanges": [{"section", "database", "code", "amount", "comment", "sd2"}]}``.

    With ``code`` (a process of the dataset, written by this app, in ``database``), the dataset is
    replaced by ``spec`` in one transaction: if anything fails it stays as it was. Its nodes keep their
    codes, so the datasets that use it stay linked: the products of the form that carry a ``code`` are
    those of the dataset (renamed, changed), the others are new co-products, and the products left
    out are deleted, if nothing uses them. A process with one product can get co-products: it then
    becomes a multi-output process (needing a database of the multifunctional backend), and its old
    node is kept as its first product, for whoever used it. Products can also be taken away down to one.
    """
    import bw2data as bd

    try:
        import multifunctional  # noqa: F401  (registers the backend for datasets with co-products)
    except ImportError:
        pass

    bd.projects.set_current(project, update=False)
    return _write(bd, project, spec)


def _write(bd, project: str, spec: dict, created: list | None = None, processed: bool = True) -> dict:
    """:func:`write_dataset` in the current project; ``created`` collects the databases made here and
    ``processed`` False leaves processing the database to the caller."""
    try:
        import multifunctional  # noqa: F401
    except ImportError:
        multifunctional = None
    name, process, products, exchanges = check_spec(spec)
    several = len(products) > 1

    if spec.get("new_database"):
        if name in bd.databases:
            raise ValueError(f"Database {name!r} already exists in project {project!r}")
        if multifunctional is None:
            raise ValueError("Writing datasets needs Brightway's multifunctional library (run lca_explorer setup again)")
        db = bd.Database(name, backend="multifunctional")
        db.register(default_allocation="manual_allocation", format="lca_viewer dataset editor")
        if created is not None:
            created.append(name)
    else:
        if name not in bd.databases:
            raise ValueError(f"No database {name!r} in project {project!r}")
        db = bd.Database(name)
        if several and db.backend != "multifunctional":
            raise ValueError(f"{name} cannot hold a process with co-products (backend {db.backend!r}): "
                             f"write it into a new database, made with Brightway's multifunctional backend")

    process = {**process, "comment": _comment(bd, db.name, process.get("comment"))}
    with _atomic():
        if spec.get("code"):
            return _replace(bd, db, spec["code"], process, products, exchanges, processed)
        location = (process.get("location") or "").strip() or "GLO"
        common = _node_data(process, location)
        code = uuid4().hex
        if several:
            node = db.new_node(code=code, type="multifunctional", default_allocation="manual_allocation", **common)
            _apply_fields(node, process)
            node.save()
            for p in products:
                _functional_edge(node, _new_product(db, p, location), p)
        else:
            p = products[0]
            node = db.new_node(code=code, type="process", **_product_data(p), **common)
            _apply_fields(node, process)
            node.save()
            values = {k: v for k, v in _product_values({}, p).items() if v is not None}
            node.new_edge(input=node, type="production", amount=float(p["amount"]), functional=True,
                          comment=p.get("comment") or "", **values).save()
        _write_exchanges(bd, node, exchanges)
        return _finish(db, node, several, processed)


def _node_data(process: dict, location: str, created: str | None = None, existing: bool = False) -> dict:
    """What a dataset's node holds of the process fields of the form, and when it was written
    (``existing``: it is written again, and may be one that was imported)."""
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    comment = process.get("comment") or ""  # a text, or texts nested by name
    return {
        "name": process["name"].strip(),
        "location": location,
        "comment": comment,
        "lca_viewer": {"created": created or now, **({"modified": now} if existing else {})},
    }


def _product_data(p: dict) -> dict:
    """What a process that is its own product holds of it."""
    return {"unit": p.get("unit") or "unit", "reference product": p["name"].strip(), "production amount": float(p["amount"])}


def _replace(bd, db, code: str, process: dict, products: list[dict], exchanges: list[dict], processed: bool = True) -> dict:
    """:func:`write_dataset` of a dataset already there (inside its transaction)."""
    from bw2data.errors import UnknownObject

    node = _dataset_node(bd, db.name, code)
    key = node.key
    functional = _functional_edges(node)
    self_linked = len(functional) == 1 and functional[0].input.key == key  # the process is its own product
    existing = {e.input["code"]: e for e in functional}  # code of the product -> its exchange
    held = {c: dict(e._data) for c, e in existing.items()}
    rows = [dict(p) for p in products]
    several = len(rows) > 1
    if self_linked:
        if not several:
            rows[0]["code"] = key[1]
        elif [r.get("code") for r in rows].count(key[1]) != 1:
            raise ValueError("The product of a process cannot be taken away while it is replaced by others: rename it")
    given = [r["code"] for r in rows if r.get("code")]
    if len(set(given)) != len(given) or any(c not in existing for c in given):
        raise ValueError(f"The products of {node['name']} do not match its dataset: open it again")

    removed = [c for c in existing if c not in given]
    for c in removed:
        _refuse(f"The product {existing[c].input['name']!r} of {node['name']}",
                _used_by(bd, [(key[0], c)], _own_keys(node)))
    flags = {c: {k: v for k, v in e._data.items() if k in ("mf_allocated", "mf_allocated_process_code", "mf_manual_input_product")}
             for c, e in existing.items() if not self_linked}

    for c in removed:  # products nothing uses, and the allocated process producing each
        child = flags[c].get("mf_allocated_process_code")
        try:
            if child:
                bd.get_node(database=key[0], code=child).delete()
        except UnknownObject:
            pass
        existing[c].input.delete()

    location = (process.get("location") or "").strip() or "GLO"
    first = rows[0]
    converting = self_linked and several
    previous = (node.get("lca_viewer") or {}).get("created")
    functional_ids = {e.id for e in functional}
    if converting:  # the process becomes a product, and a multi-output process takes its place
        product0 = node
        node.exchanges().delete()
        for field in ("reference product", "production amount", "comment", "lca_viewer", *process_fields(node._data)):
            node._data.pop(field, None)
        node._data.update(type="product", name=next(r for r in rows if r.get("code") == key[1])["name"].strip(),
                          location=location)
        product0["unit"] = next(r for r in rows if r.get("code") == key[1]).get("unit") or "unit"
        product0.save()
        node = db.new_node(code=uuid4().hex, type="multifunctional", default_allocation="manual_allocation",
                           **_node_data(process, location))
        _apply_fields(node, process)
        node.save()
        others = []
    else:
        node._data.update(_node_data(process, location, previous, existing=True))
        _apply_fields(node, process)
        if several:
            for field in ("reference product", "production amount", "unit"):
                node._data.pop(field, None)
        else:
            node._data.update(_product_data(first))
        others = [e for e in node.exchanges() if e.id not in functional_ids]

    # The other exchanges are changed one by one: what the form cannot show stays as it is. The form's
    # exchanges are found by their id, then (an id changes when a multi-output process is allocated again,
    # and a form staged by an older version has none) by what they are linked to; the others are new, and
    # the ones nothing in the form stands for are deleted.
    pool = {e.id: e for e in others}
    left = []
    for e in exchanges:
        edge = pool.pop(e["id"], None) if e.get("id") else None
        if edge is not None:
            _update_exchange(bd, edge, e)
        else:
            left.append(e)
    fresh = []
    for e in left:
        biosphere = SECTIONS.get(e["section"], ("",))[0] == "biosphere"
        same = next((i for i, edge in pool.items() if edge["input"] == (e["database"], e["code"])
                     and (edge["type"] == "biosphere") == biosphere), None)
        if same is None:
            fresh.append(e)
        else:
            _update_exchange(bd, pool.pop(same), e)
    for edge in pool.values():
        edge.delete()

    if self_linked and not several:
        edge = functional[0]
        amount = float(first["amount"])
        if amount != float(edge["amount"]):
            edge["amount"] = amount
        edge["comment"] = first.get("comment") or ""
        for k, v in _product_values(edge._data, first).items():
            if v is None:
                edge._data.pop(k, None)
            else:
                edge[k] = v
        edge.save()
    else:
        if not converting:
            for e in functional:
                e.delete()
        for r in rows:
            c = r.get("code")
            if self_linked and c == key[1]:
                product, kept_flags = product0, {}
            elif c:
                product, kept_flags = existing[c].input, flags[c]
                product._data.update(name=r["name"].strip(), unit=r.get("unit") or "unit", location=location)
                product.save()
            else:
                product, kept_flags = _new_product(db, r, location), {}
            _functional_edge(node, product, r, kept_flags, held.get(c))
    _write_exchanges(bd, node, fresh)
    return _finish(db, node, several, processed)


def delete_dataset(project: str, database: str, code: str) -> dict:
    """Delete the dataset of a process of ``database``: the process, its allocated processes and its
    products. Only a dataset written by this app, that no other dataset of the project uses (it
    would lose an input, and its results with it). Returns ``{"database", "deleted"}``."""
    import bw2data as bd

    try:
        import multifunctional  # noqa: F401
    except ImportError:
        pass

    bd.projects.set_current(project, update=False)
    return _delete(bd, database, code)


def _delete(bd, database: str, code: str, processed: bool = True) -> dict:
    """:func:`delete_dataset` in the current project."""
    if database not in bd.databases:
        raise ValueError(f"No database {database!r}")
    with _atomic():
        node = _dataset_node(bd, database, code)
        own = _own_keys(node)
        _refuse(node["name"], _used_by(bd, own, own))
        children = [bd.get_node(database=d, code=c) for d, c in own if (d, c) != node.key
                    and bd.get_node(database=d, code=c).get("type") == "readonly_process"]
        others = [bd.get_node(database=d, code=c) for d, c in own if (d, c) != node.key
                  and (d, c) not in {n.key for n in children}]
        name = node["name"]
        for n in [*children, node, *others]:
            n.delete()
        if processed:
            bd.Database(database).process()
    return {"database": database, "deleted": name}


def _delete_flow(bd, database: str, code: str, processed: bool = True) -> dict:
    """Delete an elementary flow of the current project, if no process exchanges it (it would lose the exchange, and
    its results with it). Impact methods keep their factor on it, which then counts for nothing."""
    from bw2data.backends.schema import ExchangeDataset as ED
    from bw2data.errors import UnknownObject

    if database not in bd.databases:
        raise ValueError(f"No database {database!r}")
    with _atomic():
        try:
            node = bd.get_node(database=database, code=code)
        except UnknownObject:
            raise ValueError(f"No flow {code!r} in {database!r}") from None
        if node.get("type") not in FLOW_TYPES:
            raise ValueError(f"{node['name']} is not an elementary flow")
        name = node["name"]
        users = {(e.output_database, e.output_code): f"{e.output_code} ({e.output_database})"
                 for e in ED.select(ED.output_database, ED.output_code).where(
                     ED.input_database == database, ED.input_code == code).limit(60)}
        for key in list(users):
            try:
                user = bd.get_node(database=key[0], code=key[1])
                users[key] = f"{user['name']} ({key[0]})"
            except UnknownObject:
                pass
        _refuse(name, users)
        node.delete()
        if processed:
            bd.Database(database).process()
    return {"database": database, "deleted": name}


# What a change of a flow sets, and the key of the node it is written to
_FLOW_KEYS = {"name": "name", "categories": "categories", "location": "location", "cas": "CAS number",
              "formula": "formula", "synonyms": "synonyms", "comment": "comment"}


def check_flow(spec: dict) -> None:
    """What does not need the project to tell a change of a flow is wrong (:func:`_write_flow`)."""
    if not (spec.get("database") and spec.get("code")):
        raise ValueError("Say which flow to change")
    changed = spec.get("set") or {}
    unknown = set(changed) - set(_FLOW_KEYS)
    if unknown:
        raise ValueError(f"A flow's {', '.join(sorted(unknown))} cannot be changed")
    if "name" in changed and not str(changed["name"] or "").strip():
        raise ValueError("The flow needs a name")


def _write_flow(bd, spec: dict) -> dict:
    """Change an elementary flow in place: ``{"database", "code", "set": {"name", "categories", "location", "cas",
    "formula", "synonyms", "comment"} (those changed), "fields": its other fields as typed, "was_fields"}``. Its code,
    unit and type stay: the exchanges and impact methods that use it stay linked."""
    from .sources import FLOW_TYPES, flow_fields

    check_flow(spec)
    try:
        node = bd.get_node(database=spec["database"], code=spec["code"])
    except Exception:
        raise ValueError(f"No flow {spec['code']!r} in {spec['database']}") from None
    if node.get("type") not in FLOW_TYPES:
        raise ValueError(f"{node.get('name')} is not an elementary flow")
    for key, value in (spec.get("set") or {}).items():
        stored = _FLOW_KEYS[key]
        if key == "formula" and "formula" not in node._data and "chemical formula" in node._data:
            stored = "chemical formula"
        if key in ("categories", "synonyms"):
            value = [str(v) for v in value or []]
            value = tuple(value) if key == "categories" or isinstance(node._data.get(stored), tuple) else value
        if value in ("", None, [], ()):
            node._data.pop(stored, None)
        else:
            node._data[stored] = value
    if spec.get("fields") is not None:
        for key, value in _field_changes(node._data, flow_fields(node._data), spec["fields"]).items():
            if value is None:
                node._data.pop(key, None)
            else:
                node._data[key] = value
    node.save()
    return {"database": spec["database"]}


def apply_changes(project: str, changes: list[dict]) -> dict:
    """Make staged changes in one transaction, in order, then process the databases they touched once.

    Each change: ``{"kind": "create" | "edit", "title", "spec"}`` (see :func:`write_dataset`), ``{"kind": "flow",
    "title", "spec"}`` (see :func:`_write_flow`) or ``{"kind": "delete", "title", "database", "code"}`` (with
    ``"flow": true``: of an elementary flow). Later changes see the earlier ones (a dataset
    can be deleted after the one that used it). If one fails, none is made, the databases created
    for the changes are removed again, and the error says which one it was.
    Returns ``{"applied", "databases"}``.
    """
    import bw2data as bd

    try:
        import multifunctional  # noqa: F401
    except ImportError:
        pass

    bd.projects.set_current(project, update=False)
    # Nothing is written over a dataset that is no longer as it was when the change was staged
    stale = changed_since_staged(Path(bd.projects.dir) / "lci" / "databases.db", changes)
    if stale:
        raise ValueError(stale_message(stale))
    created, touched = [], []
    try:
        with _atomic():
            for change in changes:
                try:
                    if change["kind"] == "delete" and change.get("flow"):
                        done = _delete_flow(bd, change["database"], change["code"], processed=False)
                    elif change["kind"] == "delete":
                        done = _delete(bd, change["database"], change["code"], processed=False)
                    elif change["kind"] in ("create", "edit"):
                        spec = dict(change["spec"])
                        if spec.get("new_database") and spec.get("database") in created:
                            spec["new_database"] = False  # made by an earlier change of this batch
                        done = _write(bd, project, spec, created, processed=False)
                    elif change["kind"] == "flow":
                        done = _write_flow(bd, change["spec"])
                    else:
                        raise ValueError(f"Unknown change {change['kind']!r}")
                except Exception as e:
                    raise ValueError(f"{change.get('title') or change['kind']}: {e}") from e
                if done["database"] not in touched:
                    touched.append(done["database"])
            for name in touched:
                bd.Database(name).process()
    except Exception:
        for name in created:
            if name in bd.databases:
                del bd.databases[name]
        raise
    return {"applied": len(changes), "databases": touched}
