# Methods library

Impact models of the user's own, with curated names, kept by the app and not by a Brightway project; the page of
*Settings › Methods library*; chosen at a build next to the methods of the Brightway project. Brightway keeps impact
methods in each project: the library is where they are named, organised, compared with a database, and shared between
projects. Code: `lca_viewer/methods_library.py` (storage, matching, CSV, API), `mapping_files.py` (mapping files),
`method_inventory.py` (the models of the projects, coverage); `static/js/methods-library.js`, `folder-tree.js` and
`mapping-files.js`; tests: `tests/test_methods_library.py` and `tests/test_mapping_files.py`.

## The page

*Settings › Methods library* (`MethodsLibrary`) has four panels:

- **Library** (`LibraryPanel`): the library's models in a **folder tree** (`FolderTree`): the folders are the parts of
  their names (impact method and source, category, indicator…); a folder that holds one thing is joined to it.
  *Add models* (copy, new, CSV), *Curate names*, and for a folder *Move or rename*: the parts of the names that make
  the folder are replaced in all its models, in one request. A model's editor, forms and coverage open under its row.
  *Used in* names the projects whose built databases use a model.
- **In projects** (`ProjectsPanel`): every impact model of every project of the Brightway data folder chosen in
  *Projects*, once by name, in the same folders, with the projects that have it (in bold: used by a built database) and
  whether it is in the library (the same name, or copied from it). One model, or all those of a folder that are not
  there, are copied to the library; filters by project and *Not in the library only*.
- **Database flows** (`DatabaseFlowsPanel`): how much of a database an impact method captures, see below.
- **Mapping files** (`MappingFiles`): see below.

Decision: in Settings, not in *Projects*: the library belongs to the app, not to a project, and listing the models of
all projects, their folders and their coverage needs more room than a section under the projects had.

Decision: folders are the names' parts, not a structure of their own: a Brightway method name is a path already, the
method lists group by its first parts, and one thing to curate (the name) rather than two. Moving a folder renames.

## Coverage on a database

Above the *Library* and *In projects* panels, a database of a project can be chosen, with mapping files. Each model
then shows (`method_inventory.Coverage`):

- **Coverage**: the share of its factors that find an elementary flow of the database's project;
- **Flows used**: the elementary flows that the database, or a database it uses (`depends`), exchanges and that get a
  factor, read from the project's exchanges (`lci/databases.db`, no bw2data). Only these change a result.

A folder sums its models. A click on a coverage lists the factors with no flow, and those a mapping file gives one; the
first can be exported as a mapping file to fill. The same detail lists the database's **uncharacterised flows**
(`UncharacterisedFlows`): those it exchanges that the model has no factor for, with their number of exchanges, those
of a substance (flow name) the model characterises in another compartment first and marked *Likely gap*; exported as
CSV. Decision: per model, where a flow without a factor can be judged, rather than a count in the tree, as most are
expected. Exchanges dropped by an import are not in the database and cannot be listed. A library model's factors are those it keeps; a project model's are
read from the database's project when it has the method, else from the first project that has it.

The models are counted 50 at a time (`useCoverage`). With more than 1,000 models in the *In projects* panel (3,700 in
ten projects), only those of the open folders are counted (a `*` marks a folder partly counted); a project chosen as
filter has all its models counted. A project method takes some 20 ms the first time (its factors read and matched).

## Database flows: an impact method on a database

The other way round from the coverage of a model: choose a database, mapping files and an impact method (a first folder
of the library, or a group of the projects' models). All the method's models are taken together: a flow the database,
or a database it uses, exchanges is **captured** when at least one has a factor for it (a factor of zero counts). The
panel gives the share of flows and of exchanges captured, the same **by biosphere database**, how many are captured
only thanks to the mapping files, the flows each model captures, and the **missed flows** with their biosphere database,
likely gaps first, filtered and exported as CSV (`POST /api/library/coverage/method`, `method_inventory.Coverage.method`).

Decision: counted by flows and exchanges, not amounts, which have different units. Decision: a panel of its own rather
than a total on a folder of the tree: a union of flows is not the sum of its models, and the missed flows need room.

## Mapping files

A mapping file says which elementary flows are the same substance written two ways, so that a model finds its flows in
a biosphere that has other ones. One JSON file each in `data/mappings/<id>.json`:

```json
{"format": 1, "id": "5c0e1f9a2b", "name": "ecoinvent 3.9.1 to 3.12", "source": "ecoinvent-3.9.1-biosphere",
 "target": "ecoinvent-3.12-biosphere", "description": "…", "origin": {"randonneur": "…"},
 "rules": [{"source": {"code": "…", "name": "TiO2, 54% in ilmenite", "unit": "kg"},
            "target": {"code": "…", "name": "Titanium", "unit": "kg"}, "factor": 0.599}]}
```

A side of a rule gives any of `database`, `code`, `name`, `categories`, `unit`; `factor` is the number of target units
in one source unit. Imported (`mapping_files.router`) from:

- a CSV file with `source …` and `target …` columns (database, code, name, compartment, subcompartment, unit) and
  `conversion factor`; a row with no flow on one side is left out and counted;
- a randonneur datapackage (JSON): `replace`, `update` and `disaggregate` (`uuid` or `identifier` read as the code,
  `context` as the compartments, `conversion_factor`);
- one of randonneur_data's correspondences between biospheres, installed with Brightway.

**How it is applied** (`methods_library.resolve`, `Mapper`):

1. each factor takes the flow it finds by itself (below);
2. then the rules give the flows **left without a factor** those of the factors they stand for, the factors that found
   no flow first. A flow replaced from one release to the next thus takes the new flow's factor, also when that factor
   found a flow already (a 3.9.1 database still exchanges the old ore flows). A rule never adds to a factor a flow
   found by itself, nor gives a flow two mapped factors.

A rule is read **both ways** (source to target first): the file that migrates a database from 3.9.1 to 3.12 also
applies a 3.12 model to a 3.9.1 database. A side with a code matches by that code only; one without, by name (and
compartments, if it gives them). Units must agree unless the rule has a conversion factor (forwards, the factor is
divided by it; backwards, multiplied).

Decision: mapping files fill gaps and never override, so that choosing one cannot change a factor that already
applied. Decision: kept by the app and chosen per build, rather than written into the model: the same model keeps its
factors, and the database says which files it was built with.

Measured on a 3.9.1 project with 52 models copied from 3.12 and randonneur_data's 3.9.1 to 3.12 correspondence: it
adds only a handful of flows. Most renames keep the flow's code (already found), and most factors without a flow are of
substances the 3.9.1 biosphere does not have at all, which no correspondence can find.

## Storage

One JSON file per method in `data/methods/<id>.json` (`id`: 10 random hex digits, kept when the method is renamed):

```json
{"format": 1, "id": "3f2a9c41d0", "name": ["EF v3.1", "climate change", "GWP100"], "source": "ecoinvent-3.10.1",
 "unit": "kg CO2-eq", "description": "…",
 "origin": {"project": "ei", "method": ["ecoinvent-3.10.1", "EF v3.1", "climate change", "GWP100"]},
 "former_names": [["library", "ecoinvent-3.10.1_EF_climate"]], "modified": "2026-11-27T10:00:00",
 "factors": [{"database": "biosphere3", "code": "349b29d1-…", "name": "Carbon dioxide, fossil",
              "categories": ["air"], "unit": "kilogram", "cf": 1.0}]}
```

A factor is keyed by its elementary flow, `(database, code)`, one factor per flow (a project method's factors on one
flow, by location, are summed, as Brightway's LCA does). The flow's name, compartments and unit are kept to show the
factor without a project, and to find the flow in a project whose biosphere database has another name.

Decision: **files of the app, not methods written into a Brightway project.** A library method is not tied to one
project: the same one is built into databases of several projects (ecoinvent 3.10 and 3.12, BAFU…). Written into a
project, it would have to be written into each, through a `lca-viewer` subprocess for every edit (bw2data is never
imported in the server), and each write changes the project's methods stamp, which marks every database built from
that project as to rebuild. The app's own files are edited at once, by the server, and are read only when a build
needs them. JSON rather than CSV: a method has a name of several parts, a unit, a description, an origin and the key
of each flow; CSV is its import and export format.

## Names and source

A library method has a name of parts, `name` (family, category, indicator, more parts), and may have a **source** of
its own, `source` (empty for none): the release of the method it was copied from, or any text curated in. In a model
it is named `["library", *name]`, or `["library/<source>", *name]` when it has a source: *library* is its source in
the method lists, as the release is the source of the methods that come with ecoinvent
(`("ecoinvent-3.10.1", family, category, indicator)`). `_method_family` (server) and `methodPath` (page) read a first
part `library` or `library/…` as the source (with two parts or more), so the method lists group a library family apart
from the project's: "EF v3.1 · library/ecoinvent-3.10.1" next to the project's "EF v3.1 · ecoinvent-3.10.1".
Decision: a prefix rather than a name of its own: a copy keeps the name of the method it was copied from, and still
never collides with it in a model, and the source is what a user sees in the lists (and can show in the names, *Name
display*). Decision: the source as `library/<source>` in one first part, rather than a part of its own after
`library`: the name of a library method is read like any other (source, family, category…), and the builds, the
project cache and the lists need no other change.

A name in a model is unique in the library (`Library.taken`). A method renamed keeps its former names in a model
(`former_names`; files written before the sources kept names in the library, read as `["library", *name]`):
`Library.find` finds it under them, so a project cache built with a former name still finds the method, and
`Library.stale` reports it as changed, so the database is shown as to rebuild (*methods of the library changed since
the model was built*). The rebuild takes the new name; its column is solved again, after the others. A name of
another method later given a former name wins (`find` looks at current names first).

## Matching flows

`Matcher` finds the flow of a factor in a project, read from the project's file (`lci/databases.db`, no bw2data):

1. by key, `(database, code)`;
2. else by code alone, when one flow of the project has it: ecoinvent's elementary flows keep their codes from one
   version of the biosphere to the next, under another database name (`biosphere3`, `ecoinvent-3.12-biosphere`);
3. else by name and compartments (case and spaces ignored; a last subcompartment *unspecified* is none, as SimaPro
   writes it), the unit checked (`kg` = `kilogram`, `m3` = `cubic meter`…).

A factor of no flow of the project, and that no mapping file chosen places, is left out of a build of that project. The editor greys it out for the project
chosen; the build's method picker gives the count on each method that loses some (*412/430 factors*), and under it
`LibraryCoverage` sums the library methods ticked: the factors that find a flow, those dropped, the methods that lose
some, the project's flow databases and those the factors were read on.

**Methods of another release.** ecoinvent's methods (bw2io's import of each release's *LCIA implementation*) are
written on that release's elementary flows; the flows keep their codes (UUIDs) from release to release, but some are
added, renamed or removed. Measured with the 633 methods of ecoinvent 3.12 copied to the library and matched to the
biospheres of other projects:

| biosphere | flows | factors matched | factors of the release's own method on its flows, none in the 3.12 copy |
|---|---|---|---|
| ecoinvent 3.12 | 9,850 | all (by key) | — |
| ecoinvent 3.11 | 9,795 | 99.6% (by code; the rest: flows new in 3.12) | none (526 of 633 methods identical; 407 values differ) |
| ecoinvent 3.10.1 | 4,362 | 47% (42% by code) | 90 of 185,739 |
| ecoinvent 3.9.1 | 4,709 | 41% | 18,146 of 183,413 (341 of 496 methods) |
| ecoinvent 3.8 | 4,421 | 38% | 1,867 of 17,565 (45 of 58 methods) |

Most factors dropped are of flows the older biosphere does not have, which change nothing (no exchange uses them).
What is lost is the flows changed: 3.10 removed the air compartment *lower stratosphere + upper troposphere* (310
flows of 3.9.1) and renamed the ore-grade resource flows (103), so on a 3.9.1 or 3.8 database a 3.12 method leaves
those exchanges uncharacterised. The page says so at build (`LibraryCoverage`'s tip; the user guide explains it).

**Large libraries.** `Library.all` keeps the methods read, by file, while their stamp (mtime, size) is unchanged: a
library of a whole release (600 methods, about 100 MB of JSON) is read once, then each request only lists the folder.
They are shared, not to be changed: `Library.get` reads a copy to change. `Library.finder` resolves many names in one
pass (`stale`, `build_entries`); `project_matcher` keeps a project's `Matcher` while its flows are unchanged, and
`Library.digest` / `Library.coverage` are kept per file stamp (and matcher), so the build form's list of a 600-method
library takes a fraction of a second once warm (it took a minute).

## Adding methods

Copies and imports add **several methods at once**, under the names they come with: neither asks for nor fixes the
name structure, which is curated afterwards (below). When the library has a method of the name already (in a model),
the method is skipped (`on_conflict: "skip"`, the default), and the page offers to add the skipped ones again with
`on_conflict: "rename"`: a `suffix` (" (copy)" by default) after the last part, numbered while taken ("GWP100 (copy)",
"GWP100 (copy) 2"; with no suffix, "GWP100 (2)"). `AddReport` lists the methods added (a renamed one with the name it
wanted), skipped (and why) and the rows of no flow. The page sends a copy of many methods 40 at a time (`COPY_CHUNK`,
`copyInChunks`): a bar shows the progress, and *Stop* ends it after the request under way, those copied so far kept.

- **Copy methods of a project** (`POST /api/library/methods/copy`, `methods`: a list of names; `copy_methods`), picked
  in `MethodPicker` (filter, folding families, a family ticked at once): their factors are read from the project's
  files (`methods.json` gives each method's `abbreviation`, `intermediate/<abbreviation>.pickle` its factors, read
  with the unpickler that refuses any class, as the project metadata is), with the flows' keys and names. A copy keeps
  the method's name; an ecoinvent release first in a name of four parts or more becomes its source (`split_name`, as
  `methodPath` reads it): `("ecoinvent-3.10.1", "EF v3.1", "climate change", …)` → name
  `("EF v3.1", "climate change", …)`, source `ecoinvent-3.10.1`. A method the project does not have, or whose factors
  cannot be read, is skipped with the reason. With `method` (one name) instead, the copy is returned, and a name taken
  is an error (`name` gives another).
- **New empty method** (`POST /api/library/methods`): name parts and unit; factors are added in the editor.
- **Import CSV files** (`POST /api/library/methods/import`, `paths`: typed, or files chosen in the page, several at
  once, uploaded with `/api/upload`; `names`: their names as chosen): one factor per row, *flow name, compartment,
  subcompartment, unit, factor*. A header row naming them gives them in any order and may add *database* and *code*
  columns (what the export writes); without one the order above is read. Comma, semicolon or tab separated, a decimal
  comma read. **The method of each row**: a `method` column (its parts separated by `|`, an ecoinvent release first
  read as its source), or `source`, `family`, `impact category` and `indicator` columns (a `category` column is the
  impact category when there is a `compartment` column, else the compartment); a `method unit` column gives a
  method's unit (else the form's *Unit*). A file without those columns is one method, named after the file (its
  name as chosen). The rows are matched to the flows of a project chosen in the form; the rows of no flow (and those
  whose factor is not a number, or of no method name) are listed with the reason, their file and method, and left
  out; a method with no row matched is skipped. `only` (names in a model, as read from the files) adds just those
  methods: the page sends the files again with it to add the skipped ones renamed (an uploaded file is kept until
  then, when methods were skipped for their names; the uploads left are deleted when the app starts). With `id`, all
  the factors are set in that method instead (*Import CSV…* of the editor).

## Curating names

*Curate names* (`CurateNames`, a view of the library in place of its list) shows every method as a table of its
name's parts: source, family, category, indicator, the parts after, and unit, each edited in place. The rows ticked
are changed together: a part set to a value, a text replaced in a part (or every part), a part split in two at the
first separator, a part merged with the next one. The source is the first of the parts for the split and the merge:
merging an empty source with the family makes the family the source. A preview groups the methods as the method
lists will (by family and source, category and indicator per row). Nothing is written until *Apply*, which sends the
changed methods in one request (`POST /api/library/methods/names`, `Library.rename_many`): all or none, the names
checked against the library as it will be (two methods may swap their names; two of one name, a name starting with
`library` or an empty one are refused, and the page marks them first). The unit may be changed there too. A method
renamed keeps its former name, as above: databases built with it are shown as to rebuild.

Decision: names curated apart from adding methods. Adding many methods at once cannot ask for each name, and the
same fix (a family, a source, a separator to split on) is usually needed on many methods: a table of all of them with
bulk changes does it once, and previews the lists' grouping before anything is written.

## Editing

`MethodEditor`, a form under the method's row in the *Methods library* section of *Projects*, in the style of the
project forms: name parts, unit, description (*Save*); the factors, with a filter (from 10 factors) and 300 rows drawn
before *Show all*; a factor's value is saved when the field is left (Enter); × removes it; a factor is added by
searching the emissions or resources of a project (`NodePicker`, `/api/brightway/search`) with the value typed next
to it. *Import CSV…*, *Export CSV* (`GET …/{id}/csv`), *Duplicate…* and *Delete…* (with a confirmation). Decision:
every change of a factor is written at once (no draft, no *Save* for the factors): the library is the app's own data
and nothing is built from it until a build is asked for.

## Builds

**Mapping files at a build.** The build form (*Build and open…*, *Rebuild and open…*), *Manage methods* (adding models) and the
CSV import have a *Mapping files* menu. The project cache records, with each library model, the files that helped
(`project.json`, `mappings`) and its digest includes their rules: the project's next builds offer the same files, a
rebuild that names none keeps them, and a file changed or deleted marks the databases as to rebuild. `/api/load` and
`/api/methods/add` take `mappings` (ids); `/api/brightway/methods?mappings=` counts the coverage with them and returns
`mapping_files` and the `mappings` in use.

`/api/brightway/methods` lists the library's methods under `library`, with their names in a model, how many of
their factors are on flows of the project (`matched`, `factors`) and the flow databases of their factors
(`databases`), and the project's flow databases (`biosphere`); `BuildForm` puts them after the project's methods in the
picker. The chosen names go to the build as before (`--methods-file`); for those of the library the server writes
their factors on the project's node ids (`build_entries`, matched as above) to a second file, `--library-file`, which
the build process registers (`methods_library.register_file`). `brightway.method_factors` and `_unlinked_flows`
read a registered method from it instead of `bd.Method(name).load()`, so a library method enters `methods.pkl`, the
characterisation matrix and the columns of `G` like a project method. A build of library methods only works too (the
matrices are read with no Brightway method).

The project cache records the digest of each library method it was built with (`project.json`, the method's
`library` entry: its unit and factors). When the library changes (a factor, the unit, a rename, a deletion),
`Library.stale` marks the databases built with it as to rebuild (*methods of the library changed since the model was
built*), as a change of the project's methods does. A build always reads the library methods again; a method whose
factors did not change keeps its token, so its columns of `G` are not solved again.

`/api/methods/add` (*Compute* in *Manage methods*) adds methods to an open database, those of the library the same
way; the library methods the project cache already has are given to the build process again, which keeps only the
methods it knows.

## API

| request | |
|---|---|
| `GET /api/library/methods` | the methods (no factors) |
| `POST /api/library/methods` | `{name, unit, description}`: a new empty method |
| `POST /api/library/methods/copy` | `{folder, project, methods, on_conflict?, suffix?}`: copies of a project's methods → `{added, skipped}`; or `{…, method, name?}`: one copy |
| `POST /api/library/methods/import` | `{folder, project, paths, names?, unit, on_conflict?, suffix?, only?, id?}` (or `path`): CSV files → `{methods, method, skipped, matched, unmatched}` |
| `POST /api/library/methods/names` | `{changes: [{id, name?, source?, unit?}]}`: names curated, all or none → `{changed, methods}` |
| `GET /api/library/methods/{id}?folder=&project=` | the method and its factors; with a project, each factor's `flow` (node id) or `reason` |
| `POST /api/library/methods/{id}` | `{name?, source?, unit?, description?}` |
| `POST /api/library/methods/{id}/factors` | `{set: [{database, code, cf, …}], remove: [[database, code]]}` |
| `POST /api/library/methods/{id}/duplicate` | `{name}` |
| `POST /api/library/methods/{id}/delete` | |
| `GET /api/library/methods/{id}/csv` | the factors as CSV |
| `GET /api/library/inventory?folder=` | the models of all the projects, and the projects that use the library's |
| `POST /api/library/coverage` | `{folder, project, database, mappings?, models: [{id} or {method, from}]}` → `{databases, flows, models: [{total, matched, mapped, used}]}` |
| `POST /api/library/coverage/method` | the same, all the models of an impact method → `{flows, exchanges, captured, captured_exchanges, mapped, biospheres, models, missed}` |
| `POST /api/library/coverage/factors` | the same, one model → `{unmatched, mapped, template, flows, uncharacterised}` |
| `GET /api/library/mappings`, `…/randonneur` | the mapping files; randonneur_data's correspondences |
| `POST /api/library/mappings/import` | `{path, filename?, name?}` or `{randonneur, name?}` → the file, `left_out` |
| `GET` / `POST /api/library/mappings/{id}` | its first rules; `{name?, description?}` |
| `POST /api/library/mappings/{id}/delete`, `GET …/{id}/csv` | |

## Models added to a project

*Manage methods* (the Methods panel) writes library models **into the Brightway project** (decided by the user,
2026-12-01): their factors on the project's flows, under their own name parts (no *library* source), so they are the
project's from then on and change no longer with the library. A model whose name the project has is skipped. CSV files
and models of another project are added the same way (`project_methods.additions`). The models a project cache already
has from the library (chosen at a build) stay library models.
