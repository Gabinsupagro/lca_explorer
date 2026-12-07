# User interface

Code: `src/lca_viewer/static/` (`index.html`, `app.js` and its modules in `js/`, `style.css`; which module holds
what: [`static/CLAUDE.md`](../src/lca_viewer/static/CLAUDE.md)), API in `src/lca_viewer/server.py`.

![Tree and contribution chart](img/tree-and-chart.png)

![Tree graph](img/tree-graph.png)

![Search with filters](img/search.png)

## Decision: no-build Preact + htm + ECharts, vendored

- **No build step** (no Node toolchain on the machine, and none needed for a
  local tool): Preact + htm give components with ES modules only.
- **Vendored** in `static/vendor/` (Preact 10.24, htm 3.1, ECharts 5.5): the
  app works offline, which matters for a local-first tool handling licensed
  data.
- **ECharts**: horizontal bars, 100 % stacked bars, PNG export from each panel's export icon, and
  later maps / Sankey for phases 5.
- If the UI grows (virtualised tree for thousands of rows, more panels),
  migrate to Vite + TypeScript; the API does not change.

## Layout

- **Projects** (it was *Load database*): the app starts with nothing open and shows this dialog as its start page;
  once a project is open, it is the last line, **Browse projects…**, of the project selector (2026-11-29: it was a
  button of the top bar). One list: the projects of the Brightway data folder (`BRIGHTWAY2_DIR`, else Brightway's
  default folder; *Other folder…* types another; *Refresh* ends the folder's line, 2026-12-01: it reads that
  folder again), each with its resources by type (below). Decision
  (2026-12-01): the app builds and opens a **project**, all its databases with processes together in one built
  database, so that the search, the trees and the rules cover them all; before, a database was the unit opened, and one
  searched only it and those it used. A project has one button: **Open** (*Shown* for the one on screen, *Switch to*
  for another one open; *Build and open* the first time and *Rebuild and open* when the project changed since the
  build), and **⋯**: *Add database…*, *Close (free its memory)*, *Open the old build* when a rebuild is due (and the
  build holds every database), *Read again and open* when none is (every database read again, for what a newer version
  of the app records, as the method factors on flows outside the model), *Rename…*, *Copy…*, *Databases graph…*,
  *Delete project…*. A database has its lock and **⋯**: *Rename…*, *Remove…* (the project closed first). A
  double-click (Enter) on a database does what its project's button does. The projects are listed with the open ones on
  top, then the last one opened, folded; a click on a project's arrow unfolds it; both are remembered. The list's
  filter box and its toolbar are hidden until the funnel beside the *Projects* heading shows them (remembered);
  hidden, they filter nothing.
- **Impact methods in the database graph** (2026-12-02). Each impact method is a node in a column under the biosphere
  databases, connected to those that hold the flows its factors are on, its numbers under its name: **linked flows** (a
  factor, and processes of the project exchange them), **unlinked flows** (a factor, but no process exchanges them: in
  the project or not, apart in the tooltip) and **uncharacterised flows** (exchanged, in those databases, no factor),
  each flow counted once; a click unfolds its impact models. Under the graph, a folder tree of the impact methods
  unfolding to their impact models: *Found* in the project, *Linked*, *Unlinked*, *No factor*, *Not in project* (when
  some), the linked share, or linked + unlinked per database when there are several. **Its filter chooses what the
  graph draws**: a method stays while one of its models matches (its numbers stay those of the whole method). A number
  of *No factor* lists those flows under the table, those no process exchanges on demand
  (`GET /api/brightway/method-uncharacterised`). The graph shows first, then the methods are counted
  (`/api/brightway/method-links`, a few seconds the first time). The project's own impact methods, not those of the
  methods library. The explanations are in the **i** beside the title, and *Close* is at the top. Decision
  (2026-12-02): of two layouts tried, one node per impact method in the graph with the table under it; the other (one
  node *Impact methods*, the numbers on its arrows) was dropped.
- **A project's resources by type** (2026-12-01; a first version had biosphere databases and impact methods in the
  project's ⋯ menu instead): under a project, three subsections (nested sections of the list, `partSections`), each
  with its count, folded or not as left. *Processes* (unfolded at first): its technosphere databases (an empty database
  too), with their processes. *Flows*: its biosphere databases (flows and no processes), with their flows, apart from
  the technosphere: they are neither searched nor opened on their own. *Impact methods*: a subsection per impact method
  and a row per impact model with its unit, read when unfolded (`GET /api/brightway/project-methods`). A right-click,
  Space, double-click or Enter on a model opens its impact model window, closing the dialog. The window needs the
  project shown: else a notice under the row says so and offers to open, switch to or build it, then shows the window
  there (a build has the model ticked); a model the build does not hold is said so, to be added in the *Methods* panel.
  **⋯** on an impact method or an impact model: *Rename…* and *Remove…* (2026-12-02; the project closed first). They
  change the Brightway project, so Activity Browser sees them too; a removal cannot be undone. Brightway renames
  neither: each impact model is copied under its new name, then the old one deleted (the copies are undone if one
  fails). An impact method is a part of its models' names, so renaming it renames them all. Factors are not edited
  there. **+** on *Processes* (*1 technosphere database*) adds a database; on *Flows* and *Impact methods*, the
  biosphere and impact methods of the repository. A folded project's header counts its technosphere
  databases, biosphere databases and impact methods (not their impact models), an icon and a number each, named in
  the tooltip. The filter
  box searches the projects, their databases and the impact models listed (those of the projects whose *Impact methods*
  are unfolded): the others are not read.
  Models that no listed project explains (built from files, or from a project of another folder) are under *Other
  models*. A load runs on the server: the dialog shows
  its steps (*Details* for the build's output) and opens the project when it is
  ready; it can be closed meanwhile and finds the load again when reopened.
  Decision: one database per page (`/db/<key>/`), switched with the picker
  next to the title, rather than databases mixed in one workspace: tabs,
  saved views and node ids are per model. An address of a database that is
  not loaded (after a restart) shows the start page with a note.
  Next to *+ New project* and the funnel, an icon (a database cylinder) opens **Storage**: what the project
  caches and Brightway projects take on disk, and what can be deleted. Decision: it was a button of the former top
  bar; disk use is a matter of projects, so it sits with them.
  The dialog also changes projects: *+ New project* (empty, or
  from a backup: files.brightway.dev, e.g. BAFU, or a `.tar.gz`), *Delete project…* (typing the name to
  confirm), and on a database *Remove…* (after a confirmation; refused while another
  database of the project links to it or its model is open; the model already
  built stays in the app) and *Rename…* (refused while another database links to it, it is locked or open: the
  links inside the database follow its name; `lca-viewer database rename`). *Add database* asks for the source
  (ecoSpold2, SimaPro CSV, BAFU from files.brightway.dev, ecoinvent with the user's account, *Brightway repository*:
  only the biosphere and impact methods of an ecoinvent version, from
  files.brightway.dev, without a database, or *Another project*: a copy of a database of another project, or of
  this one, under a new name, linked to the same biosphere and background databases, which the project must have
  by the same names; `lca-viewer database copy --from-project`), with a box *Add the default biosphere and impact
  methods* and their ecoinvent version (detected from the file name or the
  SimaPro background, else chosen), ticked when the project has no biosphere
  database; it opens by itself on a project just created empty. Forms on a
  project, and the jobs started from it, open under its row, where it was
  clicked. Each opens a small form above the
  list (`ProjectForm`); file fields take a path or *Choose file…*
  (uploaded). A SimaPro import that leaves exchanges unlinked shows them,
  with *Import without them…*. Decision: as in Activity Browser, projects
  are created first and databases added to them, so there is one way in for
  each source (ecoinvent no longer makes its own project). These forms sit
  in the Projects dialog, next to the projects they change, rather than
  in a separate manager.
- **Methods library** (a section of *Settings*, not of *Projects*; see `docs/methods-library.md`): the app's impact
  models in folders by the parts of their names (*Library*), the models of all the projects in the same folders (*In
  projects*), *Database flows* (the flows of a database an impact method captures, all its models together, and those
  it misses) and the *Mapping files*; a database chosen above the folders shows how much each model maps to it. Adding
  models (copies, a new one, CSV files), the **model editor** (`MethodEditor`), **Curate names** (`CurateNames`) and
  *Move or rename* of a folder all open in place. The build form and *Manage methods* (adding models) have a *Mapping files* menu
  (`MappingMenu`), under the picker, and `LibraryCoverage` sums the library models ticked; *Methods library…* in the
  build form opens Settings over *Projects*.
- **Process windows in Edit mode**: a process is edited in its window's *Exchanges* and *Information* panels; a new or
  templated one is made in the *New process* dialog and edited in a window with those two panels (see **Edit mode** below).
- **Compare window** (`CompareWindow`, `js/compare.js`): processes side by side, from its own **comparison list**.
  Two ways in. The **new comparison** icon, a pair of scales under the panels of the left sidebar's panel bar (an
  action, not a panel), opens a floating window with an empty list (`floatCompare`; processes: flows and impact models
  have theirs from their windows, below). The **compare icon** beside the
  pencil in the header of a process window (docked or floating, with its tree; **c** for the process window in focus)
  opens one whose list starts with the open process windows, that one the baseline; asked again for the same window, it
  shows the one already opened from it, to the front (`openCompare`: `compare.from`). It is a window like a flow's or a
  model's: it docks (the dock icon, dragged to a tab bar or a pane's edge, Ctrl/⌘+Enter), undocks, is kept with the
  workspace (`CompareTab`, its state `{ compare: { from, entries, chosen, baseline, panel, … } }`), has the focus frame
  in its own colour (`--kind-compare`, indigo), is named after its baseline in the focus field (*Compare · ‹process›*)
  and in the closed tabs once closed. It has no tree and is not compared itself (`treeless`); the *Rules* panel shows the
  process tab last in focus, the *Methods* panel opens impact model windows from it, and the search opens
  a process in a new tab. Several can be open, each with its own list, selection, panel and options. A hidden compare
  tab computes and draws nothing; the charts follow the width of the window.
  - **Adding processes**, under the header: *Open windows ▾*, the process windows not in the list (and all of them), and
    a search of all processes (a search box, `ProcessSearch`; Enter adds; a process the list has already
    at that amount is ticked, not added twice).
  - **Comparison list**, a section above the panel bar. Each row has the cycle mark: **✓** compared, **★** (orange) the
    **baseline**, the others being read against it; the box of the header ticks them all; entries added are compared.
    Its icons: **alternatives**, which lists above the section the other processes of its product in its unit (as the
    *Alternatives* panel: lowest impact first, with the difference), a tick adding one to the list or taking it out,
    at the amount of the entry; and **×**, which takes it out. A right-click (Space) opens the process's window.
    Processes are named by what tells them apart (the place when they share the product, which the column's header then
    names; the process name or the database when they would still read the same). Under two entries compared, the
    panels say how to add or tick them.
  - **What an entry keeps** (`entryState`): the process (its names and key), its amount, and what *Explore* compares of
    its tree: the options, cut-off, expanded rows, own rules, pins, moved rows, merges, substitutions and names. The
    rules of the workspace apply to every entry. An entry from a process window follows it while it is open (marked
    *open window*): another process in that window replaces the entry's. Once the window is closed the entry keeps what
    it showed last (and follows it again if the close is undone). An entry added by a search or from alternatives has
    the view a new process tab starts with. After the database is built again, each entry is found again by its key,
    else by name, location and product (`locateEntry`); where positions may have moved, its tree is back to the first
    level, as a tab's. One that is not there any more stays in the list, marked *not in this database*, and is not
    compared. A compare window saved in the former format (`{ from, chosen, baseline }`, ids of windows) opens with the
    entries of the process windows open (`comparisonOf`).
  - The impact methods and the group rules are those of the workspace (see **Methods and Rules** below).
  - Three panels, each with CSV export. The first two split the bars the same way, chosen with the switch
    *Breakdown* (shared by both):
    - *By rule*: the named rules of the comparison's rule set (*Rule set* selector, the default until chosen; process rules as groups, flow rules as flow groups, as in
      *By rule* of a window's *Impacts* panel), and the attribution (*own emissions of each group*, or *whole product
      system below the first match*, see [grouping.md](grouping.md)). The rules are edited in the *Rules* panel on the
      left: the same rule set as in the tabs, so a change there is seen in them and the other way round. A compared
      process counts by its process and amount; its cut-off, expansion, merges and substitutions do not enter
      (`POST /api/compare` works on the matrices, each entry split exactly into the groups and *other*; the window warns
      when an entry has substitutions, or when the units differ).
    - *Explore*: the tree of each entry (`/api/rows` from its state: expansion, groups, merges, restored rows,
      substitutions, cut-off, at the comparison's method): its expanded rows are split, the others are bars. Bars are
      lined up by process (wherever it is in the tree; its direct emissions, flows and others row go with it); the
      process of each entry is the same bar whatever process it is. A process expanded in one and collapsed in another
      shows as its inputs on one side and as one bar on the other, so shape the trees alike.
    - *By flow*: the elementary flows of the whole inventory (`basis: "flows"`), one per substance, the largest *n* over
      all processes and *other* for the rest. *Each content*: own emissions and each input of the first tier.
    A row a process does not have shows as – in the table.
  - *Compare contributions*: one stacked bar per process, in the unit, as % of the baseline's total, or each as its own
    100 %; the table under it has a value and a share column per process (numbers right-aligned, the totals in the same
    columns) and the change against the baseline.
  - *Cascade*: a waterfall from the baseline's total to another one's, one step per group, row or flow (largest first;
    orange adds, green takes away; the steps add up to the difference exactly). The axis starts near the steps when the
    difference is under 25 % of the totals (the totals are then cut). With more than two processes, a menu chooses the
    one read against the baseline.
  - *Multi indicator matrix*: a heat map of processes × the methods ticked in the *Methods* panel (the models shown
    together; the family of the first method to begin with); the main model is the one of *Compare contributions* and
    *Cascade*. Each cell is the change against the baseline (the colour stops at ±100 %; values in the tooltip),
    optionally with the largest difference first.
  Decision (2026-12-01, by the user): a window with a list of its own. It was a **mode** of the whole page (*View /
  Compare*, a switch at the right of the top bar), which hid the workspace, with the compared tabs marked in the *Tabs*
  panel; then a window whose *Compare with* chose among the open process windows, so that closing one changed the
  comparison and a process could not be compared without a window. Now the list is the comparison's own and the windows
  are one of its three sources. A window of its own, not a panel of a process window: a process window shows one
  process, and a comparison needs several. Groups instead of tree rows so that processes with different product systems
  line up (`charts.md` has the same reasoning).
- **Compare window of flows and of impact models** (`ObjectCompareTab`, `js/object-compare.js`): the same compare
  icon and key **c** on a flow or impact model window; the same window, floating or docked, with its own comparison
  list (cycle marks, ✓ compared, ★ baseline; *Open windows ▾*, a search, ×), starting with the open windows of that
  kind, the one asked from the baseline. Its saved state is `{ compare: { kind: "flow" | "model", … } }`.
  - Flows: their *Factors* (one row per impact model, one column per flow) and *Information* (one row per field,
    the rows that differ in bold), nothing else. A column head gives the compartment (and location).
  - Impact models: what the impact model window's *Compare with* showed, for any number of models: *Organize by*,
    the factor of each, the ratio to the baseline (another unit than the baseline's is flagged), *only ref.* /
    *only comp.*, the factors on flows not in the models, CSV.
  Decision (by the user): impact models are compared as processes are, in a window; the *Compare with* select of
  the impact model window is gone.
- **Edit mode** is a window's own: the **pencil** of a process, flow or impact model window's header (`editButton`,
  `EditButton`; **e**).
  `App` keeps the keys of the windows being edited (`editingWindows`: a docked window's tab id, a floating one's key),
  carried over when a window is docked or undocked, kept while a floating window follows a link, and not saved with
  the workspace. A Brightway-built database is needed; a locked one disables the pencil. No sidebar panel,
  switch or badge turns it on. Decision (replaced): Edit as a mode of the whole app (the top bar's mode switch, then
  the left sidebar's *Edit* panel).
  - **Flows and impact models** (`js/flow-edit.js`, `js/model-edit.js`, `js/object-forms.js`): as processes, the
    same panels keep their rows and take fields, and changes are staged, listed in *Changes*, then previewed or written (*Update Brightway*).
    - A flow is written in its biosphere database, in place: name, compartments, CAS number, synonyms, formula and
      any other field; not its unit or type, which its factors and exchanges are in. A locked database disables the
      pencil. A rebuild is needed for the project to show it.
    - Impact models of the **methods library** are edited: name, unit, description, factors (change, remove, add).
      A factor of a library model can also be typed in the flow window (*Factors*).
    - Impact methods **of the Brightway project** are edited too, in the project (`project_methods.change_methods`):
      unit, description, factors; not the name. To leave a published method as it is, ⋯ *Edit a copy…* copies it into
      the library at once (not staged), adds it to the build and opens it. Their factors are read-only in the flow
      window.
  - **Only the window being edited changes colour** (`.window.process-window.editing`, its tab and its pane's frame:
    `--edit`, plum). Its impacts grey once the staged changes affect the open database (`.window.stale`). The trees
    are not touched: merges, names and replaced inputs stay in them.
  - **The panels of View, with fields** (`ProcessExchanges`, `ProcessInformation`, with `edit`; the window's other
    panels are hidden while it is edited): the same list and
    table, a `Field` where a value is typed, taking the room of the text so that no row moves or changes height. The
    rows of the dataset take the places of the built database's (`editedRows`, matched by what each exchange links
    to), sort and filter on what the project holds (typing moves nothing); added rows come last in their section,
    removed ones stay, struck. Amounts are the dataset's own (a multi-output process: the whole dataset's, whichever
    of its allocated processes the window shows). Chosen by the user: every row shows (i), ⇄ and × right after its
    name (`.row-actions`; a product's ⇄, and its × unless it is a co-product that can go, are disabled). ⇄, a double-click
    or Enter puts a search in the place of the name (`NodePicker` with `value`), its results as wide as the list, that
    opens filtered (`startingFilters`: *product contains* the current product; a flow: *name contains* its name);
    picking relinks the exchange. A product:
    a double-click types its name (`NameField`). A right-click or Space opens the window of the process or flow
    (`see`), and no gesture uses the row in the tab. The fields of the exchange (`ExchangeEditor`: uncertainty,
    pedigree, formula, variable, comment) open under a row only by its (i), or *i*, which goes into
    them; one frame around both. The keys of a row and of its fields are `rowFieldKeys` (→, ↑/↓, ←, Esc). The rows are
    a level further in than their section's header (`rowIndent`), the headers darker than the rows and further apart
    than in other lists, and the location of a process and the compartment of a flow are one thing, the secondary part
    of a name (`secondaryName`). Decisions (replaced, by the user): a list of the alternatives under the row (the same
    product and unit); a menu on the right-click; the name boxed as a field, typed on a click; details opened under the
    row that takes the focus.
    *add* is a line under the list. Until the dataset is read, the panel shows the built database's.
    Decision (replaced): a *replace* button opening a search in the row; every name an input at all times; SD² the one
    uncertainty typed. The exchange read under a row of the
    tree edits an amount while the tab is edited (`Editable`, `quickEdit`). Decision (replaced): a dialog form (`DatasetForm`), then tables of fields of their own
    (`DatasetExchanges`, `DatasetInformation`) whose layout differed from View's.
  - **Database-agnostic fields** (`information.js`, `fields.js`): the app names no field of any database, as
    Brightway does not. Besides what Brightway holds of every node (`sources.NODE_CORE`), whatever a dataset records is
    shown under its stored name, nested as stored: short values as rows, lists on one line, (name, value) pairs and
    objects as rows under their field (folded from nine parts), long texts under *Description*. Any of them is typed,
    emptied to take it away, or added by name. Only what changed is written, in the type it had
    (`editing._field_changes`). Decision (replaced, by the user): rows and texts named after ecoinvent's and SimaPro's
    fields (*Starts with*, *Type in dataset*, ISIC, authors, the documentation list), and a lognormal scale recomputed
    with ecoinvent's pedigree factors. Exchanges: uncertainty (`stats_arrays`), pedigree scores (whatever they are),
    formula and comment are typed as recorded, nothing computed; their other stored fields are kept, not shown.
  - **Activity type** is the one the dataset records, never guessed from its name: in *Information* it is a field like
    any other.
  - **Suggested values** (`suggest.js`, `GET /api/brightway/values`): units, locations and the values of fields the project uses, under the field (`SuggestField`, drawn on the page so a window does not clip
    it); any other text is taken. Units show their short form, grouped by what they measure (`quantityOf`), and are
    stored by their Brightway name. Decision: a list of the app's own, not `<datalist>`, which has no groups.
  - **Descriptions are Markdown** (`markdown.js`), read and typed (`MarkdownField`: rendered until clicked). Chosen by
    the user. A comment nested by name (a dict) shows as headings. The renderer is the app's (no
    library): it makes elements only (no HTML from the text is run), keeps line breaks, and leaves `*` and `_` inside
    words and formulas, since descriptions are mostly plain text.
  - **Staged by itself** (`editDraft` → `send`): each keystroke changes a *working copy* (`drafts`, in `edit.js`, so
    that typing draws only the panels), staged 600 ms later, one request at a time. A copy that cannot be staged
    (`problemsOf`) stays a draft, says why in its window and its row of the list, and disables *Preview* and *Update Brightway*; one equal to
    the project's dataset unstages (`diffForms` empty). Decision: no *Stage* button (git's second step): chosen by the
    user, who writes them from one list.
  - **The changes as git shows them** (`diffForms`): each dataset as lines of text (process fields, products,
    exchanges), compared with the form it was staged from (`base`, kept in the staged change; read again for a change
    staged before). The text is made by the page: nothing is a text file or a git repository on disk. The left
    sidebar's *Changes* panel (`ChangesPanel`) lists them, with *Preview* and *Update Brightway*; it only tracks changes.
    While it is hidden the status bar counts them (`.staged-notice`: a button there moves nothing of the page).
  - **Preview, then Update Brightway** (`js/preview.js`; decided by the user, 2026-12-03). *Preview* swaps the app
    served under `/db/<key>/` for one on a model with the staged amounts (`preview.py`; nothing written), then the page
    is loaded again, as every answer it holds may have changed (the workspace is restored; windows leave edit mode).
    `PreviewBanner`, under the title bar, stays as long as the app and Brightway differ: what is left out, *Preview
    again* once the changes are edited, *Update Brightway*, *Discard preview*. Rows (`.previewed`) and window headers
    mark the results that changed. After an update the same place says how the rebuild compares with the preview.
    Decision (rejected): writing SQLite and skipping `process()`, which leaves the project inconsistent.
  - **A new process** (`NewProcessDialog`: *+ New process* and *New from template…* in the *Changes* panel, or *New
    process from this one…* in a window's menu): a name, a location, a database and, optionally, a **template**, an
    existing process of the project it starts as a copy of (`formOf(read, true)`: no ids, no product codes). *Create*
    stages it and opens its window. Decision (replaced): a form in the left sidebar, then a button of the top bar.
  - **⋯ of a process window** (`datasetMenu`): while it is edited, *Delete* / *Undo delete*. A new process, and a
    change opened from the list (whose database may not be the one open), is a `DatasetWindow`: a floating process
    window with *Exchanges* and *Information* only, opened in edit mode. Decision (replaced, by the user): *New process
    from this one…* in the menu (*New from template…* of the *Changes* panel does it).
  - `EditorContext` carries what the windows, the panes and the sidebar need (project, staged changes, locked
    databases, which windows are edited, preview, open).
  - An exchange's source is changed on its row (its name, or **⇄** for an alternative: the exchange keeps its id,
    amount, comment and uncertainty; `editing._update_exchange` links it to the new process or flow). Decision
    (replaced, with the *Alternatives* panel of edit mode): *use instead* there, which staged that replacement in the
    dataset(s) of the process(es) above.
- **Rebuild required**: `/api/loaded` gives each Brightway-built project's `outdated` (what
  changed in the project since: `sources.changes`); the status bar shows the button, at its right, when it is set.
- **Reading exchanges…**: a database opens once its impacts are computed, while its build still reads the
  exchanges' comments, uncertainty and pedigree (`/api/info`'s `pending`; see
  [project-cache.md](project-cache.md#decision-opening-before-the-exchanges)). The status bar shows it with a spinner
  and asks `/api/info` again every 1.5 s; once read, the tabs ask their rows again and the Exchanges panel its
  exchanges (`exchangesStamp`). Until then the Exchanges panel and a flow's exchanges say they are being read, not
  that the model has none; *Exchanges not read* (the reason in its tooltip) when the build failed after opening.
  Decision: the jobs that build a project (*Build and open*, *Rebuild required*, *Update Brightway*) open it at
  `ready`, not when the job ends: the tree is there seconds earlier, the rest arrives in place. An update that follows
  a preview opens it at the end, once compared.
- **Search results** (2026-12-01; the pickers' too): a process is named by the name display, its main part on the
  first line and its secondary part in grey on a second one, nothing else. Its tooltip (`processTip`) says what tells
  two results apart, now that a search covers every database of the project: *Product*, *Process*, *Unit*, *Activity
  type*, *Location*, *Database*, those not recorded left out; a flow's, *Flow*, *Compartment*, *Unit*, *Database*.
- **Locks**: *Lock* in *Projects* (`POST /api/brightway/lock`, kept in `data/locks.json`);
  `/api/brightway` lists `locked` per database and `/api/brightway/dataset` says whether a process is
  locked, which disables the pencil and Delete.
- **Tabs and panes** (like a notes app such as Obsidian): each tab is one
  process with its own tree, method, cut-off, rules and merges. Tabs
  sit on top of their pane: **+** opens an empty tab and the **search**, whose
  result fills it (method, cut-off and tree-wide rules come from the tab it was
  opened from), × or middle-click closes, drag to reorder. Drag a tab onto
  another pane to move it there, or onto a pane's left, right, top or bottom
  quarter to split it (side by side or one above the other); the dividers
  between panes can be dragged. The two buttons at the right of a tab bar
  split right / down with a *copy* of the active tab, e.g. to compare one
  process under two methods. The dock icon of a floating process
  window makes it a tab. A tab is a window kept in the grid: the first
  line of a tab shows the **panels of the window** (*Explore*, the tree; *Exchanges*; *Characterisation*; *Used by*; *Alternatives*;
  *Description*; *Metadata*), and dragging a window by its header onto the grid makes it a tab.
  Decision: **no right sidebar for the results**: what the shared right sidebar showed for the tab in focus (the chart of
  the tree's rows, the process, flow, uncharacterised and rules contributions) is in each process tab's **window**
  (see **Panels of a process window**), so a split shows them for every pane at once and the panes keep the width
  the right sidebar took. It was one shared right sidebar on the right, showing the active tab of the pane clicked last,
  as in Obsidian's sidebars. That right sidebar then became Edit mode's, and is gone too: what it tracked is the left sidebar's
  *Changes* panel (**Edit mode**, above). The left sidebar is **fitted to the window** (`leftWidthFor`): the workspace keeps
  `WORKSPACE_MIN` (360 px) and the sidebar takes at most what is left, when dragged and when the window is resized. A
  width dragged is kept and shown fitted. A window too small squeezes the workspace, and `.body` clips (`overflow-x:
  clip`) rather than make the page wider than the window.
  Only process tabs fill the left sidebar's *Rules* (slots `groups-<id>`, a small portal per tab): while a
  **flow, model or compare window** is in focus it shows those of the **process tab last in focus** (`App` keeps them, last
  first, in `processFocus`; else the first process tab open), under a muted line *Showing ‹process›, the last process
  in focus* (`PanelsFollow`); with no process tab open, a note that it follows a process tab. Decision: rather than
  a blank panel (a first version left it empty), or panels of their own for flow tabs, which have their window's.
- **Title bar** (`TitleBar`, `js/titlebar.js`; 2026-12-02, by the user, "a thin global search bar as in VS Code"): a
  36 px strip across the page. At the left **LCA Explorer**, its version in the tooltip and in Settings › *About*
  (`info.version`; on the welcome page, `/api/version`). In the middle, as VS Code's command center: **←** and **→**,
  the **closed tabs** (a clock icon, the former *Open history* of the status bar) and the **search field**, a button
  that opens the search (it replaces the search icon on top of the left sidebar's panel bar). A press on the bar takes
  no focus, so the window in focus stays it and Esc in the search gives the keys back. With no project open it holds the
  name alone. Narrow, the middle takes the room the name leaves, and the keys of the field are dropped (under 560 px).
  Floating windows stay under it, so that a header is never hidden behind the bar.
  Decision (replaced, 2026-12-01): no top bar, its room given to the workspace; the search was then only called by key
  or an icon, and the closed tabs and the app's name were in the status bar.
  - **Back and forward** go through the **focus history** (`visitTrail`): the windows that had the focus, tabs and
    floating windows alike, in order, kept until the page is reloaded (the last 50). Choosing a window after going back
    drops those ahead, as in a browser. A **closed window is dropped** from it (the closed tabs bring it back). A window
    keeps its place when docked or undocked. A floating window is **one** entry whatever links were followed in it:
    those are its own **window history**, with its own ← (and Backspace). What a window showed before a double-click
    (Enter) replaced it is an entry too: back shows it again as it was left. Going to a floating window brings it to the
    front with the keys; going to a tab shows it in its pane. The sidebar's panels and dialogs are
    not windows and are not in it. The tooltips name the window each goes to; with none, the arrow is disabled. A press
    is taken once the pointer is up, so a click on a tab of another pane does not record the tab that pane showed.
    No keys of their own: Alt + ← → are the browser's.
  - No *Shut down* button: the app started on your own computer stops when its last tab closes (`lifetime.py`; the
    browser asks first), which is how it is shut down. Decision: one way to stop it, the one every browser user knows; a
    button did the same as closing the tab.
- **Search** (`GlobalSearch`, `js/search.js`; Ctrl/⌘ + K, **s**, or the search field of the title bar): a box hanging
  over that field, above the page, that finds **processes**, **elementary flows** and **impact models**, all kinds
  together (a few of each, once words are typed) or one (*Show more*, or its button), with the filters of that kind's
  fields. Enter or a click opens the result in a new tab of the pane in focus (an empty tab shown there takes it:
  `openInTab`), a right-click in a floating window; Esc or a press beside it closes it. What was typed, the kind and the
  filters are kept until the page is reloaded. Processes and flows are asked of `/api/search` (flows with
  `target: "flows"`, `query.search_flows`: words of the name, compartment, synonyms, CAS number or formula; the most
  exchanged first without words); impact models are searched in the page (`findModels`: all are in `/api/info`).
  Decision (by the user): the search of the former top bar found processes only, and its result became the process of
  the tab; the search opens, so it never changes a tab.
- **Status bar** (bottom of the page): at the left the **focus field**: the focused window, the active tab of the
  pane in focus or the floating window that has the focus (*Process · name (location)*, *Flow · name (compartment)*, *Model · method*; read from the
  tab's title, `focusLabel`, the name as the tab has it by the *Name display*, `tabTitleNames`; a long name ends in an ellipsis) as plain text (no click, no pointer), then the
  main model and the default rule set, each a grey field with its label, set apart by dividers (see *Look*). At the right: the
  notices of the project (*Rebuild required*, *Rebuild failed*, the staged changes, *Reading exchanges…* / *Exchanges
  not read*). On the welcome page the bar holds the *Settings* button. No icons: the Settings icon is in the left sidebar's foot, and the keys and the source code
  (`SOURCE_URL`, as the AGPL asks) are in Settings (*Shortcuts*, *About*): the status bar had an icon for each.
  Decision: the focused window's name is a label, not a button (it opened the window's window): it says what the tab in
  focus shows.
  The **view options** belong to each process tab: the **view options strip** at the top of its *Explore* panel
  (`ViewStrip`, `js/tree.js`), docked tab and floating process window alike. One line of icons, one per section and in
  this order: *Display* (its icon is the display shown: List / Graph / Sankey), *Cut-off* (with its value), *Section
  by*, *Group by*, *Color by*, *Rows* (a dot when something is chosen), and with the *Graph* and *Sankey* displays
  *Values* (what a box or bar writes for its impact: its share, or the amount in the unit of the main model; the gauges,
  band and edge widths stay shares; the list has both columns, so no *Values*); each icon's tip names the section and what it
  is set to. A click on an icon shows that section's choices under the line (*Display*: List, Graph, Sankey), one
  section at a time; a click again or Esc hides them. With the *List* display, *Display* also has *Columns ▾*: the
  tree's columns menu, as on a right-click of its headers; its *Default columns* shows those of Settings. *Reset* and *Save ▾* are icons at the end of the line (Save's
  arrow: Load, Copy, Default settings). The strip is always there: it had a button that collapsed it to a thin line
  (removed 2026-11-29). Key **v** shows *Explore* and puts the focus on the strip of **the tab in focus** (the one of
  the pane used last; `lca:custom-view`). Flow tabs have no
  view options. Decision: the options were the top of the right sidebar's first panel (those of the tab in focus only),
  then a tool window of their own (2026-11), which hid the tree it changed; in the strip they sit above the tree they
  change, and take one line. *Group by*: *Rules*, a switch that
  applies or not the rules of the rule set chosen beside it to the tree, which keep their place in the panel (adding a rule,
  or grouping rows, while it is off switches it on, since the group would not show); group by
  product, …: one grouping of the processes and one of the flows, since the first leaves nothing for the next), *Section
  by* (headings without grouping: the processes by type, location or a field the database records (activity type, ISIC
  division, CPC section, another classification), the direct emissions by compartment,
  subcompartment or type; none when grouped by the same field), *Color by* (one mode, like a switch: *Rules*, *Type*, or
  in *By…* location, those fields, compartment of the flows; under it the colours in use, a click on a swatch picks
  another, *Colours…* opens the Settings dialog), *Rows* (group flows, hide others, collapse singletons), columns). Decision: *Rules*
  is both in *Group by* and in *Color by*, two switches: rows can be grouped by the rules, coloured by them, or both. Each tab has its own options, so in a
  split the panes can show the same process in a list and as a Sankey; the options follow the
  pane clicked. A new tab starts with the **default view** of Settings (*View options*), or, if Settings says so, with
  the display and columns of the last tab changed. What changes the tree (grouping, *Rows*, cut-off, rule set)
  (and the section and colours) never comes from another tab; *Save ▾ › Copy view options from* takes those of another process window (a tab or a
  floating one), with its view options. The tabs have no header any more: the options were above each tree, and now
  are in one place. Settings › *Shortcuts* lists the keys. The main model and the rule set in use open the
  left sidebar; the status bar has no icon of its own for it any more (the sidebar's panel bar and Ctrl/⌘ + ← do it).
- **Settings** (a dialog; the Settings icon of the left sidebar's foot, or *Colours…* under *Color by*, which opens its *Colours*): the
  sections at the left, as in an editor's settings, the settings of the one chosen at the right, each with one muted
  line saying what it does. *View options*: whether a new process tab starts with the default view or with the
  last tab's, then three sections that fold: **Explore**, the default view of the tree (*Display*, *Cut-off*,
  *Section by*, *Group by*, *Steps panel* (right or bottom), *Color by*, *Rows*; `defaultView`, `defaultStart` in `js/rows.js`); **Columns**, those of
  the tree's *List* display, of the *Exchanges* panel, and of *Used by*, *Alternatives* and *Uncharacterised flows*
  (`SETTINGS_LISTS` in `js/dialogs.js`); and **Exchanges panel**, its sections. A list's columns there are no second default: they are the one choice the list keeps, so Settings
  and its columns menu change the same thing, and a list drawn follows at once; *Default settings* shows its columns of
  a first start again. Decision: a default apart from the list's own choice would have had no effect on a list once
  its columns had been changed. The other lists keep their columns menu only. (The name display has its section, *Name display*, with a part per panel of the left sidebar; it is also
  set in the panels of the left sidebar, see *Name display*; *Default settings (all)* resets it too.) *Methods*: the impact models (✓ shown together, ★ the main model, by name: the models of other databases are
  kept); *Rules*: the rule set (its name, and presets or the rules of a set copied there) — *Methods* and *Rules*
  are what a database opened with no picks yet starts with (`initPicks`, `defaultPicks` in `js/picks.js`, `defaultRuleSet` in `js/rules.js`), and
  what a tab's *Default settings* loads. *Take from this database* and *Apply to this database* go between these and
  the picks of the database open. *Colours*: the palette and the colours picked (of the database open). *Shortcuts*:
  the keys, read only (changing them is for later). *About*: the version (the server's `/api/info`), the licence, the
  source code. Kept in the browser (`loadSetting`, `saveSetting` in `js/prefs.js`), the same for every database;
  *Default settings* at the top of a section resets it, *Default settings (all)* at the foot every section and the
  name display.
  Decision: one place for what was spread over the status bar's icons (colours, shortcuts, source) and for the
  defaults that were the built-in ones only (or the last tab's).
- **First start** (nothing kept in the browser): the plain reading first, complexity when asked for. A tab is a list
  with *Amount*, *Impact* and *Share*, no cut-off, nothing grouped, flows under compartment headings, processes named by their product, no colours; the left
  sidebar's panel is hidden (its panel bar shown), a tab's window on *Explore* (the tree, under the view options strip, with no section shown). The left
  sidebar is 380 px, its panel bar included, until dragged. Constants `DEFAULT_VIEW`, `DEFAULT_CUTOFF` (`js/rows.js`) and `FIRST_PANELS`
  (`app.js`). Decision: a preference is written when the user changes it, not at the first render, so a default never
  chosen can still change in a later version; *Default settings* (save menu) restores all of it, panels included.
- **Left sidebar: Processes, Biosphere, Methods, Rules and Changes**. Its **panel bar stands vertically** at
  its left edge (`PanelBar` `vertical`), as VS Code's activity bar: the **search** icon on top (`lead`), then one icon
  per panel (the name and what it shows in the tooltip), ↑ ↓ between them; a click on an icon shows that panel beside
  the bar, a click on the icon of the panel shown hides the panel (as Ctrl/⌘ + ←), the bar staying: the sidebar is then
  the bar alone (`leftOpen`, kept with the panel shown, `leftTab`). The panel is resizable (the resizer sets the
  sidebar's width, the bar included), in every mode. The *Changes* panel tracks what is staged (see **Edit mode**
  above): its icon counts the changes. Its **foot**, at the bottom (`.sidebar-foot`, as Obsidian's vault switcher): the
  **project selector** (`ProjectSelector`: the name of the project open, a click lists every project of its Brightway
  data folder, *not built* or *outdated* said beside it, those that cannot be opened greyed with the reason, then what
  else is open; one open is switched to, another is opened, or its build asked for, in *Projects*; then, after a
  separator, **Browse projects…**, that dialog; the menu upward) and the **Settings** icon (a cog: the Settings
  dialog); while the panel is hidden, both are icons under the bar (`compact`: a project icon, its name in the
  tooltip). In a narrow window (under 900 px) the sidebar is above the workspace, its bar along its top and its foot on
  one line. Decision (2026-11-29): the panels were a horizontal panel bar at the top of the sidebar, with a hide
  button, and a button at the edge of the page reopened the hidden sidebar (`.sidebar-reopen.left`); the database
  selector was in the top bar and the Settings icon (a palette) in the status bar. (2026-12-01: it chose a database
  loaded, with *Open new…* last.) Now the panels are always one click away, and the project and the settings, which
  are the whole app's, sit together at the bottom left, where Obsidian puts the vault and its settings.
  **Columns resize** (`js/column-resize.js`, `ref=${resizable(key)}`): drag the right edge of a header, double-click
  it for the widths back; kept in the browser per table (`widths.<key>`). On every list (`ListView`), the tree, the
  tables of *By rule*, *Multi indicator*, the contributors, a group's members and a comparison's cascade. Not on tables
  with a header of two rows (*Compare contributions*), forms of label and value, and the short reports of dialogs.
  **The three panels that search** (Processes, Biosphere, Methods) have the same head (`PanelSearch`): the box
  of the words, under a title with the **filter funnel** and **Name display…** (a dialog: the name display of what
  the panel lists). The filters, the query builder with one condition shown, on *contains*, as every search starts
  (decision, by the user: it was *is*, which finds nothing until a whole value is typed), are hidden until the funnel
  shows them and filter nothing while hidden (as the filter box of *Projects*; `useFilterShown`, kept per panel).
  Decisions (by the user, 2026-12-02): *Name display…* in a title line, of four places tried for the former *Names*
  button; metadata as columns chosen from the headers, hidden at first; a row selected wraps to show all its text.
  Their lists take the same gestures (*Row clicks*): a click selects, a double-click (Enter) opens in
  a new tab, a right-click (Space) opens the floating window.
  - **Processes** (`js/processes.js`): all the processes of the project, by name (`/api/search`), until words or
    filters narrow them, 200 at most, the count above and what is left below. A double-click (Enter) opens a tab, a
    right-click (Space) a floating window, as for the flows. Decision (by the user): it replaced the *Process explorer*,
    a tree of one process of its own in the sidebar (2026-12-01), which repeated a tab's *Explore* in a narrow column;
    `TabTree` no longer has that mode, and what a workspace kept under the id `explorer` is dropped when read.
  - **Biosphere** (`js/biosphere.js`): the elementary flows of the project, the most exchanged first until words or
    filters narrow them (`/api/search`, `target: "flows"`: filters on substance, compartment, subcompartment, unit and,
    where known, the biosphere database, which the server reads from the Brightway project for caches that do not hold
    it). The **sources** of a flow are three columns among its metadata: *Used by* (the technosphere databases that
    exchange it, shown at first), *Biosphere* (its database) and *Methods* (the impact methods with a factor for it);
    several values show as `+n · first`, each on a line while the row is selected. *Used by database* and
    *characterised by* are filter fields too (`info.flow_search_fields`; the groups of the rules do not offer
    them), a flow matching if one of its values does (*is not*: if none is the value).
  - **Methods**: the impact models, searched in the page (words of their name or unit; filters on impact method, model
    name, indicator, unit), in one list with no section round it; the cycle chooses them (below). A double-click (Enter)
    opens a model in a new tab (it made it the main model, which the mark box does), a right-click a floating window
    whatever window is in focus. *Manage methods…* under it opens a dialog (`ManageMethodsDialog`, `js/manage.js`), below.
  - **Manage dialogs** (`js/manage.js`), one under the list of each of these panels, on the project open (decision, by
    the user, 2026-12-02: as the *Projects* dialog manages projects, limited to the one open).
    - *Manage methods*: every impact model of the Brightway project, and those of the methods library it was built
      with, in folders by their names. Selected as *Manage processes*: models are ticked (a folder's box ticks all it
      holds), then *Remove N models* in the footer asks once (a copy kept in the methods library unless unticked).
      Each row keeps its button: *Edit* on a model (name, unit, description, factors), *Rename* on a folder (the first
      parts of the names of all its models). *Add models* (library, CSV files, another project, empty). They **write
      into the Brightway project** at once
      (`lca_viewer/project_methods.py`, in a process of its own: `lca-viewer impact-methods`), which makes the build
      out of date. The names the next build takes are kept beside the project cache (`.wanted-methods.json`), so that a
      model renamed or added is in it whichever button builds. *Compute* reads and solves a model the project was not
      built with, without building (`/api/methods/add`). A model of the library in the build only is removed from the
      next build, and edited in *Settings › Methods library*.
    - *Manage processes* and *Manage flows*: the processes of a database, or the flows of a biosphere database, ticked
      and deleted as **staged changes** (kind `delete`, with `flow` for a flow): nothing is written until *Update Brightway*.
      Refused for what another process uses or exchanges, and in a locked database. Searched as the panels (`PanelSearch`; filters on what the project's file gives without opening the datasets;
      metadata columns chosen from the headers). Impact models keep their factor on
      a deleted flow, which counts for nothing.
  A side pane that is opened takes the focus, on its panel's tab, where ← and → switch panel. A process dragged
  from a row of a panel or of a window (the list of *Used by*, the direct contributions,
  the contributors of a rule or a flow) and dropped on a tab bar or on a pane opens in a new
  tab. Closing a tab shows a notice with *Undo*; the closed tabs (title bar) keep them. Decision: the impact
  methods and the group rules are chosen once for the workspace and **shared by all
  tabs**, not per tab and per panel as before (a method list in the header, another in the
  right sidebar's *Process* panel (now a window's *Impacts*) and a third in the former Compare mode; rules copied from tab to tab,
  which then drifted apart). A first version let a tab have its own (a link in its header);
  it is dropped for now, which keeps the page simpler, and can come back. *Methods* is one
  list nested by family (fold, filter box); the coverage of a method over the whole model (its factors on flows of the model
  and on flows that are **not in the model**, which the LCA drops without a word, recorded at build in
  `unlinked.pkl`; the flows processes exchange that it has no factor for) is served by
  `GET /api/methods/{k}/coverage?reference=&query=` (`analysis.method_coverage`), for the impact model window to come;
  a first version showed it in a dialog from an (i) on each method, dropped as not good enough. Each method has
  one box, clicked in turn: **✓** shown together (the *Several methods* chart, the *Multi indicator
  matrix*; default: the family of the method), then **★** (orange) the **main model** (tree, charts,
  totals, comparison; the one before stays ✓), then unticked (the first other ticked method becomes the active
  one; the main model alone cannot be unticked). A right-click on a method opens
  its impact model window; the family box ticks or
  unticks the family but the main model. Decision: one control in place of a tick and a radio at
  the right of the row, as the main model is always one of those shown. *Rules* lists the **rule sets** (*New*, *Copy*, *Rename*,
  *Delete*); one is edited, its rules built below the list, and one is the **default** (*Use by default*), where
  each tree and each *By rule* start (the form that was in
  the right sidebar's *Rules* panel, now here: it shows the rules of the tab in focus). The **Rule set** header and
  **Active rules** carry an (i) with what the texts said; a rule shows one line of its text, the whole
  rule in a tooltip. Rules limited to one row of a tree (from older views) mean
  nothing to other trees, so they stay in their tab (marked *this tab only*); new rules apply everywhere. *Reset view*
  clears a tab's own groups, merges and names, not the shared set. Loading a view file
  applies its tree, not its method or its set of rules (a notice says so). The tree
  inside a window takes the method of its tab, with rules of its own.
  **Name display** (`NameDisplay`, `js/picks.js`; *Name display…* in a panel of the left sidebar, and *Settings › Name display*: of the
  processes in *Processes*, of the flows in *Biosphere*, of the impact models in *Methods*; since 2026-12-01,
  by the user, so that each is set beside what it names; before, Settings › *Names*, and before that a fold of the
  former *Tabs* panel, kept per database): settings of the app, the same for every database (`settings.naming`, given to
  the picks as `naming`: `{ recipe }`), applied as it is typed, not per tab. The names a database had kept are moved
  to the setting once, by the first database opened (`migrateNames`). A builder
  (`RecipeEditor`), always shown: for **processes** a main part and a grey part made of the tokens `{product}`,
  `{name}`, `{location}`, `{unit}`, `{type}`, `{isic}`, `{cpc}`, `{database}`, for **flows** the same with
  `{substance}`, `{compartment}`, `{subcompartment}`; a token is inserted in the field last focused. An example line
  (a sample flow, in *Biosphere*); *Default names* (`DEFAULT_RECIPE`: `{product}` + `{location}`,
  `{substance}` + `{compartment}, {subcompartment}`) resets the kind.
  **Header line** (2026-12-01): a third part of the builder for processes and for flows (`header`, `flowHeader`, in the
  same recipe, so a name display saved before has the default ones), the line under the name of their windows
  (`processHeaderLine`, `flowHeaderLine`; by default `{type} · {product} · {unit}` and `Flow · {kind} · {unit}`, what
  the headers showed). Its tokens are every field the database records, listed by `/api/header-fields`: of a process
  the fields of its row of the table, of its dataset (`details` of `/api/activity/{index}`) and of its reference
  product exchange; of a flow those of the model and, read from its Brightway project, the other fields of its record
  (`fields` of `/api/flow/{index}`). The recipe is split at ·: a part whose tokens are all empty is dropped with its
  words, an empty token leaves no brackets or separator, and a field a process does not record is empty (no `{token}`
  left as typed, since fields differ from one dataset to the next). A dataset window keeps its own
  line. Decision: a recipe, as the names, rather than an ordered list of fields: one editor, and words and units
  can be written around the fields. Decision: the other fields of a flow are read from the project when asked for, not
  kept in the build: the databases built before have them too. Decision: the builder alone, no
  preset buttons (*Product / Activity / Custom*, *Full / Substance / Custom*): the presets were recipes the builder
  writes in a few clicks, and two rows of buttons above it made one setting look like three; Default gives back the
  decided names. A lens saved with the buttons (`{ process, flow, recipe }`) takes their recipe (`namingOf`:
  *Product*, *Activity*, *Full*, *Substance* as their parts, *Custom* its own recipe). The tree, the Sankey, the charts, the windows, the members windows, the tab titles, the rows
  of the panels and the labels of the compare windows follow it, and so do the titles of the process and flow window (the
  window or docked window's header, `processTitle`; `FlowHead`); a name given to a row (✎) still wins where it did.
  The tabs' views get it as `view.naming` / `view.recipe` (`viewNaming`: the recipe of activity names with full
  flows is the `full` naming of before, the rest a recipe), so the readers did not change. Decision: the names were a line of
  each tab's view options (*Full / Short / Custom*), so two tabs could name the same process two ways and the titles
  of tabs and windows did not follow; the product, more than the activity name, tells what a process makes. The old
  preference is read once: *Short* becomes the product with substance-only flows, *Custom* keeps its recipe, *Full*
  (the default then) takes the new default.
  The name format of the impact models (*Name display…* in *Methods*) sets how a method is named in the titles, the files, the
  several-methods chart and the matrix: parts (source, family, category, indicator, unit) or a
  custom format with the tokens `{source}`, `{family}`, `{category}`, `{indicator}` and `{unit}`. A method name is
  read as (family, category, indicator…), except the methods that come with an ecoinvent release, which have it first:
  ("ecoinvent-3.10.1", family, category, indicator). A first part `<name>-<version>` of a name of four parts or more is
  that **source** (`methodPath` in the app, `_method_family` on the server), as is `library` (or `library/<source>`,
  for one given a source of its own) for the methods of the methods library (*Settings*); the *Source* box shows only when a method has one, off by default. The method lists group by family and source ("EF v3.1 · ecoinvent-3.11"), and the methods
  shown together at first, like those a build offers, are the family of the default method (not the whole release).
  Kept per database in `localStorage` (by method name, so a rebuilt model finds them);
  a workspace saved before takes the method and rules of its first tab; rules that other
  tabs had of their own are dropped.
- **Filters of a search**: the words, then conditions built with the same query builder as grouping rules (location,
  product, the fields the database records, …, with value suggestions). Filters alone browse (e.g. everything located
  in `RER`, in the *Processes* panel or the search's *Processes*). Words match the name, the product or a location code
  of a process (`electricity low voltage fr`), ranked by `query.search`. Decision (replaced): the box of the former
  top bar filled a first filter, *activity name contains*; a search of three kinds needs words of its own.
  The **(i)** after the value of a
  condition (search filters and group rules alike, for processes and flows) opens the
  values of its field with how many activities have each (`GET /api/options/{field}`):
  for a *location*, the country or region of each code (`codes.py`: ISO 3166 countries,
  ecoinvent regions such as `RER`, states and provinces of the US, Canada, Brazil and
  China, searched by code or name: type "brazil" to find `BR`); for *ISIC* and *CPC*
  classes the names that the data writes after the code, for an *ISIC division* and a
  *CPC section* their standard names; for the others the values (product, activity
  name: with a box to search them). A short list (unit, activity type, product /
  waste, database, compartment) also shows when the pointer rests on the (i). A click
  on a row fills the value in (added to the list of *is one of*; for ISIC and CPC
  the code with *starts with*, since the data reads `0111:Growing of cereals …`).
  The menu is drawn on the page itself, outside the filter panel, which stays open.
  The filters are always shown under a panel's search box, and under the search's once one kind is chosen (there is no
  *Filters* button). The search of processes and flows of **editing**
  (adding an exchange, changing one, a new process's template) has the same filters, on the fields it can read without opening
  the datasets: location, reference product, name and database for processes;
  compartment, subcompartment, substance, unit and database for flows
  (`/api/brightway/search?filters=` takes a predicate as in [grouping.md](grouping.md),
  `/api/brightway/options` the values for the (i), from the project rather than from the open model).
  Results show the match count,
  highlighted words, the location in grey; ↑/↓/Enter to choose (Ctrl/⌘+Enter or
  Ctrl/⌘-click: in a new tab), Esc to close.
  Ranking (`query.search`, punctuation ignored): exact name, exact product,
  name/product starting with the text, text contained as a phrase; among those
  alike, the processes whose product most others take (so a market, which many
  take, comes before a producer, whatever its name), then name and product
  starting with the text, shorter names.
- **Left — tree**: expand/collapse (▸/▾), amount (waste shown as
  "x kg treated"), impact, share bar — the share **of the total** or **of
  the parent row**, following the cut-off basis switch (total | parent; the
  tree view's boxes too, while edge widths stay shares of the total). A "direct emissions" row
  expands into its elementary flows (substance, compartment, amount
  emitted), groupable by substance or compartment — see
  [grouping.md](grouping.md). Ctrl/⌘-click selects sibling
  rows; a selection bar at the bottom of the tree (so the rows
  do not move), shown when two or more rows are selected, offers **Group** (bundle them under one row,
  "ungroup" chip to undo; a group of processes, from any rule or "Group by
  product" (whose "ungroup" chip splits just that group back into its
  members, each of which then has a "regroup" chip that bundles them again;
  turning "Group by product" on again regroups all of them; a group made by a "group by"
  rule, which only its rule can undo, shows the "ungroup" chip greyed and unusable, its
  tooltip saying that the rule keeps the group), has a "merge" chip — or select it and click Merge — to turn it into a
  merged process), **Merge** (combine their inventories into one
  process, "merged ×" chip to undo — see [grouping.md](grouping.md)). The totals line at the foot of *Explore* sums the
  selected processes, merged processes and groups of processes, *Selected (4): impact · amounts* (a group or merged row
  counts its member processes): the impact, then the amounts per unit (units are not added together); a row inside
  another selected row is not counted again, its impact is in that one's.
  Every row has a **×** (on hover: at the right end of the name in the list,
  after the other row actions; at the box corner in the tree view) that moves
  it to its parent's **others** row; with several rows selected, the × of one of
  them (like **o**) moves all of them. Rows shown inside an expanded others row have **restore** instead
  (↑ in the tree view, **o** on the keyboard; with several selected, all of them):
  it moves them back from others to the main section, shown despite the cut-off ("restored ×" to
  undo), like ticking them in the others window. Row actions ("(i)", "✎", "merge", "merged ×", "ungroup",
  "restored ×", "×") show only on the hovered or selected row.
  **Rename** (✎, or **r** on the selected row): the name is edited in place
  (Enter or leaving the field saves, Esc cancels, **↺** or an empty name
  restores the original; the tree view asks in a dialog). It is a *display* name only,
  part of the tab's view like groups and merges: the database is not changed.
  A process or a flow is renamed wherever it appears (by activity / flow), a
  merged or group row where it is. The custom name replaces the main part of
  the label in the tree, the windows' titles and the chart (direct emissions
  and their flows follow their process's name); the grey qualifier and the
  tooltip (which gives the original name) are kept. Names are saved with the
  view and cleared by Reset view.
  Groups are purple, merged processes blue, direct emissions and others
  grey italic.
  **Every kind of row is explored the same way**: ▸ expands it in place
  (a process into its inputs, direct emissions into flows, a group into its
  members, a merged process into the union of its inputs, others into the
  rows it bundles — which then also replace it in the chart); click selects;
  a double-click or Enter uses a process or a flow (see *Row clicks*: it takes the place of what the tab shows; Ctrl/⌘ + double-click or Ctrl/⌘+Enter in a new tab);
  right-click or Space opens its **window** — the **(i)** shown on the hovered
  row, or **i**, opens its *exchange* (comment and uncertainty) under the row
  — a window whatever the kind: the activity window below for a process or direct
  emissions, the flow window for an elementary flow, and a **members window**
  for a bundle (others, group, merged; nothing opens on hover or on a plain
  click, which only selects). Members windows follow the *Name display*;
  their members take the row gestures: a click selects, a right-click opens its own window (← comes back), a
  double-click uses it in the tab.
  - *Others*: what the row contains and why (below cut-off / moved);
    ticking a member **restores** it: shown again in the tree and the chart
    ("restored ×" chip to undo; *Show all* / *Hide restored*) — also how to show
    exceptions to the cut-off. See [grouping.md](grouping.md).
  - *Group* and *merged*: each member's amount and impact (current method),
    absolute and as a share of the row (amount shares only when every member
    delivers the same product), with Merge / Ungroup / Unmerge.
  Decision: bundles first had a panel docked under the tree (opened on
  hover, then on click); it moved into the window so that every row shows its
  details the same way, with the same back navigation.
  **Reset view** goes back to the plain tree: collapsed, no pins or moved
  rows, no groups (every grouping rule, quick groups included, and *Group by
  product*), no merges and no custom names. Changing the cut-off clears pins and moved rows; a cut-off of 0 bundles no
  row in *others* (only the rows moved there by hand are in it).
  Both show a notice saying what they removed; Ctrl/⌘+Z brings it back.
  **Steps panel** (2026-11-29 as a breadcrumb at the foot of *Explore*; a panel since 2026-12-03): each change of the
  tree is a **step**, named by what it did (*Merge (2)*, *Group: …*, *Others: 3 rows*, *Cut-off 1 %*, *Group by
  location*, *Hide others on*, *Reset*…), listed from the process of the window, at the right of the tree or below it
  (the arrow at its head, or Settings › *View options*), folded until there is a step. Folded, it is a column (a row,
  below) of the steps' icons, with their names as tooltips; they go back, drag and remove (× on hover, or Delete) the
  same. **Every option applied is listed**: a tree that takes them all at once (a tab opened again, a saved view,
  *Default settings*, the options copied from another window, a new process) lists them as steps (`seedSteps`). A click goes back to
  the tree right after that step; the steps undone stay greyed ahead (a click redoes them) until the next change. A
  step can be **moved** (drag, or Alt + ↑ ↓ on its grip) or **removed** (×), not edited: the tree is made again as if
  the changes had been done that way (`replaySteps`, `js/steps.js`). The steps that group or cut rows apply in the
  order listed (see [grouping.md](grouping.md)). **Another process is no step**: it takes the place of the first line, the
  view options staying as steps (those made on rows go), and ← of the header goes back. Ctrl/⌘+Z also undoes
  the changes that are not of the tree (impact model, colours…): they are no step. A switch of the view options turned
  back cancels its step, and another choice among exclusive ones (a grouping of the processes, one of the flows, the
  rule set) takes its place. A tab opened again keeps the order its steps apply in; the states in between are not
  kept, so they are listed again from what is applied.
  **A change that undoes a step cancels it** (2026-12-01) instead of adding one: *ungroup* (the row's chip, g, the
  members window, or removing the tab's group in the *Rules* panel) cancels *Group*; *unmerge* cancels *Merge* (with
  the merges it had replaced, since it splits into the original processes, and the groups those removed are back); the
  original name (↺, an empty name) cancels the *Rename* steps of that row; *regroup* cancels *Ungroup product*, and the
  reverse. The step need not be the last one: the later steps stay, as if the cancelled one had never been made
  (`js/steps.js`), a step that only acted on what it made (a rename of that group, a row moved inside that merge) goes
  with it, and no click on a step nor Ctrl/⌘+Z brings it back. When no step made what is undone (a group of the rule set,
  one listed with no state of its own, a merge named in place and given its original name), the change is
  a step as before. There is **one cut-off step**: a new cut-off updates it where it is, for every state after it, so
  the rows pinned or moved to others since are reset (their steps go); the notice's *Undo* still restores them and the
  cut-off before. A cut-off back to the one the tree started with leaves no step, unless it had reset pins or moved rows.
  *Default settings* and a saved view that change the cut-off update that step too, without resetting pins or moved rows
  (theirs apply), and add a step only for what else they change.
  Decision: the breadcrumb says what the tree is made of, not each hesitation on the way.
  A group or merge (button, g, m) no longer takes a name typed before: its row opens in rename mode with a name
  proposed (the product's, or *group N*); the name validated (Enter, or Esc for the one proposed) ends the same step,
  *Group: name* or *Merge: name*, not a step *Rename* after it. A group's name is its rule's (the *Rules* panel and
  *By rule* show it); a merged row's is a custom name. In the Graph and Sankey displays the name proposed stays.
- **Keyboard** (the tree clicked last; not while typing in a field). The
  *Shortcuts* section of Settings lists these keys, those of the windows
  and those of the search fields (`SHORTCUTS` in `js/dialogs.js`); the panels
  themselves carry no key hints (what a sub-panel of *Impacts* shows is in a popover on its
  name). Four keys work anywhere (not while typing or in a
  dialog; **c** also in a floating window, the others not): **v** shows the view options strip of the tab in focus
  ; **Ctrl/⌘ + ←** hides or shows the left sidebar's panel;
  **e** turns the edit mode of the process, flow or impact model window in focus on or off (a Brightway-built
  database; the tree's **e** is below); **c** opens the compare window of that window, of its kind; **s** opens
  the search (as Ctrl/⌘ + K). The key of a
  row's exchange is **i** (info), which was **c** before.

  | Key | Action |
  |---|---|
  | ↓ / ↑ | select the row below / above (from the last position if nothing is selected) |
  | Shift + ↓ / ↑ | extend the selection over siblings (what Group and Merge act on) |
  | → | expand; if already expanded, go to the first child |
  | ← | collapse; if already collapsed, go to the parent |
  | ← → ↓ ↑ in the tree view with the root on top | the arrows are turned with the layout: ← → go across the processes (siblings), ↓ expands (then goes to the first child), ↑ collapses (then goes to the parent) |
  | Space | open (or close) the row's window (members window for a bundle) |
  | i | open (or close) the window of the row's exchange (info): comment and uncertainty |
  | o | move the selection to others (inside an expanded others row: restore it) |
  | m | merge the selection, or unmerge a selected merged row |
  | g | one group: ungroup it (a "group by product" becomes an exception, put back by its regroup chip or by g on one of its processes); one process: put back its ungrouped product group, else group its same-named siblings under the product name, else nothing; several rows: group them (named after the product when they all deliver one, else "group N") |
  | r | rename the selected row (display name only) |
  | Enter | make the selected process the process of the tab (a flow: open it in a flow tab); also a double-click |
  | e | open the window of the selected process in edit mode, on its exchanges (the tab's own process: its edit mode on or off) |
  | t / w | open a new tab like this one / close this tab |
  | Ctrl/⌘ + Enter | open the selected process as the process of a new tab (a flow: a flow tab); also Ctrl/⌘ + double-click |
  | Ctrl/⌘ + Z | undo the last change to the tree |
  | Esc | clear the selection |
  | Backspace | in a window: back to the previous one |

  After g / m the new group or merged row is selected (the same key undoes
  it); after o, unmerge or ungroup, the row now at the same position is, so
  the keys can be chained. The selected row is kept in view.
- **Left — tree graph** ("Tree" toggle next to "List"): the same visible
  tree drawn as nodes and edges, sharing all state with the list (expansion,
  selection, groups — the chart follows either). Root on the left (→) or on
  top (↓, SimaPro-like). Each box shows name, location, amount and a share
  bar; edge thickness ∝ share of the total, so the main supply paths stand
  out. ± handle to expand, click or Ctrl/⌘-click to select, right-click for the window, double-click as Enter
  (Ctrl/⌘ + double-click: in a new tab), drag to pan, wheel to zoom, *Fit view* for the whole tree. See below for the
  layout choice. Decision: a double-click on a box expanded it, unlike a double-click on any other row (Enter: use it
  in the tab); the ± handle expands, and the double-click is Enter everywhere (the Sankey too).
  The *Graph* draws the product system as a graph rather than a tree (it was a
  *Cycles* toggle of the graph controls, always on since 2026-11-29): a process used in several places is one node
  with an edge from each place (edges between the same two nodes are
  combined), and a loop — a process reached again inside its own supply
  chain, such as an electricity market through the ENTSO-E market group — is a
  dashed edge back to the node already shown. Direct emissions, flows,
  groups and others hang under their process's node. A node shown in
  several places reads "×N": its amount is the sum of its places, its
  impact counts a place inside another one's product system only once (the
  outer place's cumulative impact already includes it), and its share is of
  the total unless it has a single parent. ± expands it at its first place
  and collapses it everywhere; click, right-click and the row actions act on
  its first place.
- **Left — Sankey** ("Sankey" next to "List" and "Tree"): the same visible
  tree as a flowchart. Each row is a bar as tall as its |impact| (the root
  480 px at 100 %), joined to its parent by a band of the same thickness, so
  the bands leaving a process add up to its bar and the main supply paths
  are the widest. Bars and bands take the colour of the list's colour mode (see the view bar), else
  groups are purple, merged processes blue, direct emissions and others grey; the label beside
  each bar gives the name, qualifier, amount and share (of the total or of
  the parent, as in the other views). ▸ expands, click and
  Ctrl/⌘-click select, right-click opens the window, double-click as Enter, drag pans, wheel zooms;
  row actions are in the selection bar and the windows. Always a tree drawn
  left to right: the orientation controls are hidden here.
- **View bar** (the *Rows* of the view options): *Group by rules* (on by default), *Group by product*, *Split by flow type* (below each
  row, the rows in the sections of the form of a new process, as in the flow type colours, with a
  heading each: inputs from technosphere, inputs from nature, emissions, direct emissions, waste
  to treatment, avoided products (a negative input of a product, not a waste: the substitutions of consequential
  databases, also a colour of their own in *Flow type* colours); the others rows come last with no heading of their own; the order inside a section is kept), *Hide others* (the others
  rows, with the rows of an expanded one, and their boxes in the tree view and the Sankey, are left out; the chart keeps them), *Collapse singletons* (a process made of only one process, with no
  other input and no emissions of its own, such as a market of one supplier, shows as that process, and so on down
  the chain: the row is the last process, "via" the ones above it; same impacts, a shorter tree;
  `collapse_singletons` in `/api/rows`, each such row lists them as `chain`); the names, from the *Name display*,
  apply to the list, the tree view, the others panel and the chart; see
  [charts.md](charts.md); and the colours (*Color by*, see above). *Group by
  substance* and *Group by compartment* bundle the flows under direct emissions (they were quick
  groups of the Rules panel, which are gone); with *Color by Type* the colour bar at the left of a row names its type on hover.
  **Columns of the list**: right-click the column headers to choose them (the process is
  always there; remembered, saved with the view). *Amount*, *Impact* and *Share* are on by
  default; *Exchange data* columns, off by default, show what the exchange supplying
  each process records, in the dataset of the process above it (several datasets for a
  merged one; the whole text in the tooltip or with **i**): *Comment*, *Uncertainty*
  (distribution and parameters), *Pedigree* (the five scores), *Formula* and *Variable
  name*. A flow row shows those of its exchange in the dataset of the process emitting it (each member's, under a
  merged or grouped emitter): the comments of flows were missing, only technosphere exchanges had them.
  `/api/rows` sends the comment as the row's `comment` and the rest as its `exchanges`, for process and flow rows alike.

  **Amounts** never show more than three digits, in the list, tree view, windows and chart
  tables: from 0.01 to 1000 as `0.0101`, `1.00`, `123`; below and above in scientific notation
  (`5.29e-3`, `1.23e+3`), `fmtAmount` in `js/format.js`. Impacts keep `fmt`. The input of an edited
  amount always has the full value.

  ![View settings](img/view-settings.png)
- **Right-click a process** (list or tree view) or **Space**: the activity
  window, with panels *Explore*, *Exchanges*, *Characterisation*, *Used by*, *Alternatives* and *Information*. **i**, or the **(i)** of a row, opens instead its **exchange
  under the row** (`exchange-detail.js`): the amount and impact in this tree, the path from the root,
  and the comment, uncertainty and pedigree of the parent's input of this
  product. **Esc** closes it, before anything else takes the key (the window, the tree's selection), as **i** or
  the (i) again do. One is open at a time in a list (in the rows that expand, *Used by* and *Alternatives*, one per
  row); the *Graph* and *Sankey* displays, which have no rows, show none. Decision (by the user, replaced): the
  exchange had a floating window of its own; it now opens as the fields of an exchange do in edit mode. **Right-click is the same on every row of the process pane and of the windows**: it opens the window
  of the row's process or flow (the members window for a bundle), never a menu; the exchange the row stands for
  (comment, uncertainty, pedigree) is reached with its **(i)** (or **i**) only. Decision: a flow row of the tree
  offered a menu (*Flow…*, *Exchange…*) and an emitter of the flow window opened its exchange on a right-click,
  unlike every other row; one gesture per object is simpler to learn. Once open, a window has the keyboard: ←/→ switch panel, ↓ enters
  the panel. *Explore* is the main view's left sidebar itself (see below); the
  panels of processes *Used by* and *Alternatives* are lists of the windows (see *Lists of the windows* below) whose
  rows expand (`ProcessRow`): ↑/↓ move between the rows (↑ on the first goes back to the panels),
  → expands a row (or goes to its first child), ← collapses it (or goes to the row it
  hangs from; where a row does not use ←/→ they switch panel), Space opens the
  process's window, **i** the window of the exchange the row stands for, and **Enter**
  makes it the process of the tab (the window closes), **Ctrl/⌘+Enter** the one of a new tab. Expanding an
  exchange or an alternative lists its own inputs; expanding a user, all the activities
  using it, at every level as on the first (those of the tab's product system first, *In chain* telling them apart).
  Decision: a row below another lists all its users, not only those of the tab's product system: keeping only those
  (with a flow above 1e-12) said "No activity uses it." of a process outside the chain, or reached by a tiny flow,
  that its own window shows used. Esc or Space with no row selected closes the window; Backspace goes back.
  **Used by** (the activities consuming its product — or, for a waste
  treatment, generating the waste — with the amount per unit of their
  product and, largest first, the amount each takes in this functional
  unit's product system and its share; *go to*
  to open the tree at it), the description and the fields the dataset records,
  whatever they are. *Used by* has the amount per unit and its unit and, in a process of the tab's product system,
  the amount it takes in that chain, its unit and its share; its rows, like those of *Alternatives*, open with
  Space or a right-click and are used with Enter or a double-click (*Row clicks*). Their processes are named by the
  *Name display*, in the rows (the expanded ones too), the filter and the sort. The actions of the window (in edit mode,
  *Delete*) are in the **⋯** menu at the top right of the window, not at its foot, drawn only when it has entries; a
  floating window that can dock has the **dock icon** there too. In
  a tab, once its process was changed (a double-click or Enter on a row), **←** beside the pencil goes back
  to the process shown before, as it was (`goBack`, the processes visited in the window). The explorer of the
  *Explore* panel shows the plain tree, whatever the options of the view are: no options of its own,
  no cut-off, no grouping.
  **Alternatives** lists the other activities producing the same product (its first column is headed *Processing
  {product}*, the product of the window)
  with their cumulative impact per unit and its unit, lowest first, the current one on top whatever the order or
  the filter (rows like the others; below an expanded one, its inputs with their impact and share of it).
  **Exchanges** (second, after *Explore*, in a tab and in a window; `ProcessExchanges`): the process's exchanges as its
  dataset records them (`/api/activity/{index}/exchanges`), in **nested sections** (`exchangeSections`, 2026-11-29):
  *Technosphere*: *Products* (the reference product, co-products), *Inputs*, *Outputs (waste)* (waste to treatment),
  *Avoided products*; *Elementary*: *Inputs* (resources), *Outputs* (emissions), the emissions in one section, those to air, water and soil first
  (*Air*, *Water*, *Soil*, then the others by name). A section with nothing in it is not shown; a parent folds its
  children and counts their exchanges (← on a folded child goes to its parent, → on a parent to its first child).
  Settings › *View options* › *Exchanges panel* chooses instead the sections of the process form (*Products*, *Inputs
  from technosphere*, *Inputs from nature*, *Emissions*, *Waste to treatment*, *Avoided products*; the panel had only
  these before). Decision: avoided products are listed under *Technosphere*, apart from inputs and waste. An input is waste when its supplier is a waste treatment (`waste` in the API:
  its production is negative), an avoided product when it is a substitution or a negative input, as the tree reads
  it; both are shown positive, as in the form. A list of the windows with sections (header, foldable, the count while folded): name
  by the *Name display* (`processNames`, `flowTitleNames`: by default the product, the activity in the tooltip) with
  its grey part (the location; a flow: its compartment) after it, amount (`fmtAmount`), unit and the **comment**, in a column
  of its own on one line (`oneLine`; all of it in the cell's tooltip). Right-clicking the headers opens a **columns
  menu** (`ColumnMenu` with `options=EXCHANGE_PANEL_COLUMNS`, as the tree's) to show or hide the location /
  compartment, amount, unit, comment, uncertainty (`uncertaintyText`), pedigree (the five scores, their names in the
  tooltip) and formula, all read from `/api/activity/{index}/exchanges`; the choice is kept in the browser
  (`exchangeColumns`). There the right-click does not open the row of filter boxes of the other lists (`ListView`'s
  `onHeaderMenu`): the filter box above is enough for one dataset. A row's right-click (or Space) opens the window of
  its process or flow (in a tab: a window; in a window: in its place, ← comes back), its (i), right after the name
  (always shown), the exchange under the row (Esc closes it); its double-click (or Enter) makes a process the process of the tab and opens a
  flow in a flow tab (*Row clicks*). In edit mode these gestures are others (*Processes are edited in their windows*).
  Decisions (replaced): a last column *See details* for the (i); the (i) before the name, which moved the names of the
  rows without one (products) out of line.
  Its keys are those of the lists of the windows, in a window and in a tab: ↓ from the panel tabs enters it, ↑/↓ move
  between the rows (↑ on the first goes back to the tabs), Space opens the row's window, **i** its exchange, Enter
  uses the row in the tab, Ctrl/⌘ + Enter in a new tab. In a tab, the window itself has these keys
  (`dockedKeys`: `windowKeys` on its panels, `toTabs` for the way back) and the tree leaves them to it. Nothing is
  edited in this list but in edit mode, which types in it (see **Edit mode**). Decision: *Explore* is the
  product system, computed; *Exchanges* is the dataset, recorded: one reads what the process does, the other what was
  entered. A model built before exchanges were stored says to build it again.
  **Characterisation** (third, after *Exchanges*, in a window; in a tab's window, the first sub-panel of *Impacts*): the process's **total impacts** per unit of its product, one row
  per method — the main model (on top, "main") then the models shown together (ticked in the *Methods* panel) —
  with its total (cumulative, `G`), its direct score (`U`), their unit and the direct share; a method's right-click
  (or Space) opens its impact model window, its double-click (or Enter) a model tab. Read from `U` and `G`: no solve. Method names follow the *Name display* of the
  *Methods* panel (`methodTitle`, unit included), as in the flow's *Characterisation*. Decision: no list of the
  process's elementary flows here — they are in its *Exchanges*, and a flow's *Characterisation* leads on to the
  models. API: `GET /api/activity/{index}/characterisation?method=&limit=` (`totals`: `{direct, cumulative}`, one value
  per method of the model, in their order; also `direct`, `cumulative`, `count`, `uncharacterised` and `flows`, its
  exchanges with nature in `method`, which the panel no longer shows).
  In a **tab's window**, under the totals: the **multi indicator** chart and table of the tree's rows (`MultiIndicator`;
  it was the right sidebar's *Explore*, *Multi indicator*): the models shown together, each as 100 % stacked bars, the
  largest 11 rows and the rest in one; the table gives each row's share per method (its value in the method's unit in
  the tooltip) and each method's total at its foot. The button *n models shown together* opens the *Methods* panel;
  the export (↓) gives the chart as PNG or the table as CSV (`multi-indicator.csv`: value and share per method).
  Decision: here rather than in *Explore*, since the panel is already about the process in several methods; not in a
  window's *Characterisation*, which has no tree.
  Descriptions and fields are stored in the cached model (`details.pkl`, 108 MB for
  ecoinvent, loaded on first use).
  **Explore** (in a window) is an instance of the main view's left sidebar (header, list, bars
  and the keys of the list, ↑ on its top row unselects it so that ←/→ switch panel again), rooted at the window's process (amount 1, its
  inputs, direct emissions and waste below it, as in the tree) and with a state of
  its own: expanding, selection, cut-off (starting at the 500 largest rows, so that
  every input is listed), method, groups, merges, pins and names are not shared with
  the tab, nor with another pane, and are kept while the window stays on the
  process. Its defaults differ from the tab's: *Split by flow type* on, every input
  listed (cut-off); its options (above its list) are the header, Collapse, Reset view, *Group
  by product* and *Split by flow type* only. Space, **i** and the **(i)** of a
  process or flow row replace the window with that process's, or that flow's
  window (←/Backspace comes back, the explorer then starts afresh; an exchange opens under its row);
  **Enter** makes the process the process of the tab, **Ctrl/⌘+Enter** of a new tab. *Reference product exchange* (the other fields
  its database records of it, such as production volume or properties) is in *Information*; comments,
  uncertainty (distribution, σ with and without pedigree), pedigree scores, formula
  and variable name of an exchange are in the exchange read under its row. Exchanges are stored in the cached
  model (`exchanges.sqlite`, 105 MB for ecoinvent 3.9.1, read one activity
  at a time); a model built before this has none — rebuild it to see them.
  The activity window opens on *Explore*; *Information* (what the process is, its description and the reference product
  exchange) comes last; empty panels are not shown. **Information** starts with *Product*, *Unit* (the unit and
  what it measures: "kg · mass", "MJ · energy", "m2·a · land occupation", from `UNITS` and `QUANTITIES`),
  *Activity* and *Location* as plain text with its name ("FR · France", "RER · Europe", "GLO · Global": `location_name`
  of `/api/activity/{index}`, from `codes.py`, as the filter builder's names). Then *Fields of the dataset* and *Description*, whatever the database records.  Rows followed inside a window (a supplier, a user, an
  exchange, a flow's emitter) replace it and are kept in a
  history: **←** next to × (or **Backspace**) goes back; opening a window
  from outside, or closing it, starts a new history.
- **Floating windows** (all kinds). Drag the header to move a window and any
  edge or corner to resize it. A window stays open until it is closed: × or
  Esc while it has the focus (a click in it, or on its header, gives it the
  focus), so that several can be side by side. Backspace goes back in the one
  in focus. A window that opens takes the focus and comes to the front; one
  restored with the workspace does not. Decision (replaced, by the user): a
  *pin*, a window not pinned closing on a click outside or when another opened.
  A window clicked comes to the front. Dragging an activity's window onto a pane's
  tab list opens that activity as a new tab there; dragging it to within
  ~56 px of a pane's edge opens it in a new pane on that side (a hint shows
  where it would go before you drop). Windows belong to their tab and are
  not kept in saved views.
- **Impact model window** (a right-click on a model in the *Methods* panel or the search, with a process tab or a flow
  tab in focus; a model of the flow window's *Characterisation*). Words: an LCIA **method** (EF v3.1)
  groups **models**, its impact categories (climate change…); the code calls a model a method (an index of
  `info.methods`) and its window `ModelWindow`. The impact model window is a model seen from its elementary flows, in the
  whole database. **Cycle**: process → flow (*Characterisation* of the process window) → model (*Characterisation* of
  the flow window: a model's right-click) → flow (the model's rows) → process (*Emitted by*), each opened in
  place of the one before, in one history (← comes back). Decision: the "elementary flow
  database" of a method is this view, reached from the method, rather than a database of its own on the Projects
  page. The table lists the flows of the model with a factor ≠ 0: *factor*, *relative* (|factor| over the largest of
  the method among the flows of the same unit, as a bar: factors in kg and in kBq do not compare) and *emitters*
  (processes of the database with the flow in their own inventory), the largest relative factor first. Decision: not
  in the product system of the process of the tab, for now (a floating window would have to follow the focus of the tab;
  the API still takes `root`). **Organize by** *Factor* (one list), *Substance*, *Compartment*, *Subcompartment* or
  *Location*: every flow keeps its row, under a section header that folds (a substance's header gives the range of its
  factors); sections come in the order of their largest flow. *Location* gathers the flows by their location
  (regionalised flows, as LC-IMPACT or IMPACT World+ make), the flows without one under *no location*, last; a model
  built before the flows kept their location has none to give: the option is hidden and the bar says *Location:
  rebuild to see locations*. A flow with a location has it by its name. Decision: organize rather than group, since summing factors makes
  no sense. A filter box, the first 300 flows then *Show all*, *Export CSV* in its ⋯ menu. Beside the pencil, the
  compare icon (**c**) opens a compare window of impact models (**Compare window of flows and of impact models**;
  it replaced the window's *Compare with*). A flow's
  right-click (or Space) opens its window, with the factor of this model in its header, and ← comes back; its
  double-click (or Enter) opens it in a flow tab. The window
  has the amber colour of models (`--kind-model`: a top border and the list icon), apart from processes. **Factors on flows
  not in the model**, folded under the table: the factors of the method (in a compare window, of each compared one)
  that the calculation drops,
  recorded when the model is built (a model built before that has none: rebuild it), the largest first, each with
  what the model has under that name (*same flow*, *same name* and its compartment, or –). API: `POST /api/category`
  (`method`, `compare`, `root`, `amount`, `unlinked_limit`; one item per flow, with `top` and `sub` compartments;
  `unlinked`: per side, `count`, `same` and `items` as in the coverage API; `locations`: whether the flows of the
  model have a location, then each item has its `location` or null; `analysis.compare_methods`, `model_flows`,
  `unlinked_flows`). Bug fixed: the impact model window did not open from the *Methods* panel while a flow tab had the
  focus (only process tabs registered the opener; a flow tab now has a window stack of its own, `useWindowStack`).
- **Impact model tabs**: a impact model window becomes a tab with the dock icon of its header, **Ctrl/⌘+Enter**, or by dragging it to a tab
  list or the edge of a pane, as a flow window does, wherever it was opened (a process tab, a flow tab, another model
  tab). Words: the UI calls what the window and the tab show the **impact model window** (tooltips, menus), not a method window.
  A model tab (`ModelTab`) shows the impact model window in the pane, without the window chrome, and keeps its *Organize by*
  (its saved state: `{ model: { method, organize } }`; its title `{ name, model }`, the status
  bar's "Model · ‹title›"). Decision: one component, `ModelView`, draws the window for the window and the tab, each
  giving its own frame (a window, a pane), rather than two copies. A model tab has windows of its own, as a flow tab: a
  flow opened from its rows opens its window there, then the flow's process, model… in one history, and the impact model window
  of the *Methods* panel opens there while it has the focus. A model double-clicked (or Enter) in its windows (a flow's
  *Characterisation*) replaces the model of the tab, its *Organize by* kept; Ctrl/⌘ opens it in a new
  tab. The search opens a process in a new tab; a new tab (+) from a model tab starts with the default settings. A tab shows the
  icon and an amber top border. A method no longer in the database (another database opened with the same workspace)
  leaves the tab with a note.
- **Lists of the windows** (`ListView`): every list of a window or a flow tab — the process's *Characterisation*,
  *Used by* and *Alternatives*, the flow's *Characterisation*, *Emitted by* and *Same substance*, the model's flows and
  its factors on flows not in the model — is one component, so that they look and work alike: a filter box above the
  table at its left (all the words typed, in the text columns; shown when a list has more than 8 rows), a header that
  sorts (click; again: the other way) and filters by column (right-click: a row of boxes under the headers, text
  contained or `> 10`, `< 0.1` on numbers; Esc hides it), rows of one height (their gestures: *Row clicks*, below; the
  name is no link, its tooltip says what they do), numbers at the right with their unit in a column of their own,
  shares as bars with their percentage, foldable sections, and under it the empty state, how many rows the filters
  leave, *Show all*. The keys are those of the windows' rows (↑/↓, Space: its window, i: its exchange, Enter: used in
  the tab, Ctrl/⌘+Enter: in a new tab). In a list with sections (*Exchanges*, a model's flows by substance…) the
  section headers are rows of ↑/↓ too: → unfolds a section (on an unfolded one: goes to its first row), ← folds it,
  Space or Enter toggles it, and ← on a row goes to its section's header; there ←/→ do not switch panel (↑ to the
  panels' tabs, then ←/→, does). Decision: the headers take the keys of the expandable rows of *Used by*, so that a
  long *Exchanges* folds from the keyboard as a tree does. The *Exchanges* panel replaces the filter row by a columns menu
  (`onHeaderMenu`). A list keeps a minimum
  width: in a narrow pane it scrolls rather than squeezing the names. Decision: the *Explore* panel stays the main
  view's own list (the tree), which the others follow in row height and number style.
- **Row clicks**, the same on every row of a process, a flow or a model: in the tree (list, tree view, Sankey) and in
  the lists of the windows and of the windows (*Used by*, *Alternatives*, *Exchanges*, the *Characterisation* of a process
  and of a flow, *Emitted by*, *Same substance*, the model's flows). A **click** selects the row; a **right-click** is
  **Space**: its window; a **double-click** is **Enter**: it is used in the tab, **in place of what the tab shows**,
  whatever the kinds (a process in a process tab keeps the tree's view options; a flow or a model in a process tab makes
  it a flow or model tab): ← of the header and back of the title bar show what was there before, as it was left (not
  kept across a reload). A compare window and the left sidebar, which show no object, open a new tab. **Ctrl/⌘ +
  double-click** is **Ctrl/⌘+Enter**: in a new tab (a process tab, a flow tab or a model tab). A flow tab opened from
  a process tab keeps that process as its scope (*Emitted by* in its product system). The name of a row is no link (it opened the window on a click): its tooltip says what the gestures
  do, and Settings › *Shortcuts* lists them. Each tab gives its lists what Enter does there (`TabUseContext`:
  `process`, `flow`, `model`; `dblUse` on the rows). Decision: one gesture per action, the same on every row and as
  its key, rather than a name link here, a double-click that expands there and another that opens a window.
  Decision (2026-12-03, by the user: "consistent behaviour across panels when clicking similar objects"): the last rows
  that did otherwise take them too. The members of a bundle window (others, group, merged) opened their window on a
  click: a click selects them, a right-click opens it, a double-click uses them. In *Impacts*, a process of *By process*
  and a substance or flow of *By flow* are used by a double-click (they had none), the right-click of *By flow* opened a
  menu (*Flow…*, *Emitted by…*: the flow window does both), and the processes listed under a group (*By rule*) or a flow
  (*By flow*) opened their window on a click and a menu (*Go to in tree*, *Details…*, *Exchange…*) on a right-click,
  the tree on a double-click: they take the row gestures, *Go to in tree* became the **⌖** of the row selected or
  hovered (it shows *Explore*), *Exchange…* its **(i)** (`useContributorRows`). The comparison lists of a compare
  window open a process, flow or model in a new tab on a double-click (a compare window shows none itself:
  `useTabOpening`). The results of the search (Ctrl/⌘ + K) stay a picker: a click opens.
- **Where a window was scrolled is kept** (2026-12-03, asked by the user). A docked window behind another tab, a panel
  of the left sidebar not shown, are hidden by `display: none`, which loses their scroll: `useKeptScroll` notes it as
  they scroll and gives it back when they show again. The panels of a window share one scrolling body: each is shown
  where it was left, another process or flow starting them all from the top (`usePanelScroll`; before, every panel
  change went back to the top); a panel whose content comes later (*Impacts*) is scrolled back once it has come
  (`scrollBack`, 3 s at most, a wheel or a key of the user first stops it). The *Processes* and *Biosphere* panels
  keep their list while out of sight (`useFound(…, paused)`), not asked again nor drawn again.
- **Flows, exchanges and inventory flows.** Decision: three words for three objects, used in titles, menus and
  these docs. A **flow** is the elementary flow itself, a node of the biosphere database (name, compartment, unit,
  factors), with no quantity. An **exchange** is a flow in one dataset: the amount per unit of a process, with its
  comment, uncertainty, pedigree and formula. An **inventory flow** is a flow in a product system (B·s): not an object of
  its own, but a flow opened from a process tab, whose *Emitted by* panel then adds that product system's amounts (no
  line or chip says so: the columns do). Flows have an icon (a drop) in the one colour of flows (`--kind-flow`; the type in its tooltip) on their window
  header and their tab.
- **Keys on a flow row** (the tree, an others or group panel), as on a process row: **Space** opens the **flow window**,
  **i** its **exchange** only, in the dataset of the process emitting it: header *Exchange of ‹flow› in ‹process›* (the
  flow's name links to the flow), amount, comment, uncertainty, pedigree, formula; under a merged or grouped emitter, one
  exchange per member process; for a substance row over several compartments, one per flow. A right-click opens the
  flow window, as on a process row (the exchange: its (i)). On a substance or flow of the *Impacts* panel's *Flow*, which is summed over the
  product system and has no single exchange, the right-click opens the flow window (its *Emitted by* panel is in the
  scope of the tab); in its list of emitters, the (i) of a process is its exchange of that flow.
  A flow of the *Uncharacterised* tab or of the impact model window opens the same flow window (from the impact model window, with
  that model as the active one in its header).
- **Flow window** (no exchange data: that is **i**): header with the icon, the name and the compartment as plain text
  (they are what the flow is, as a process's name), a location only when the flow carries one (regionalised flows,
  as LC-IMPACT or IMPACT World+ make; the ecoinvent biosphere databases have none), and *Flow · emission · unit* under
  it; chips switch the compartments of a substance; then the panels, as the process's:
  - *Characterisation* (the process's *Exchanges*): the models that characterise the flow, with the factor and its
    unit; the main model highlighted. A model's right-click (or Space) opens its **impact model window** in place (← comes
    back to the flow), its double-click (or Enter) a model tab. Decision: no *rank* column ("1st of 5", the flow by
    |factor| among the flows of the model) any more: it said little that the impact model window, sorted by factor, does not;
    the API still gives `rank` and `of`.
  - *Emitted by* (*Taken by* for a resource; the process's *Used by*): the processes with an exchange of the flow, by
    amount per unit of their product (*Per unit*, then its *Unit*); opened from a process tab, also *In chain* (the amount
    in that product system, then its unit) and *Share*, and they are ranked by it. No count above the table: the panel's
    name has it. A process's right-click opens its window, its double-click makes it the process of the tab (from a
    flow tab: of a new tab), its (i) its exchange of this flow. Drag one to a tab
    list: it opens as a tab.
  - *Same substance* (the process's *Alternatives*): the flows of the same name and unit in the other compartments,
    with how many processes emit each and their factor in the main model only. A factor in one compartment and none
    in another often means a method that does not cover a compartment. A right-click opens the flow's window (in a flow
    window: in its place), a double-click makes it the flow of a flow tab (from a window of a process tab: a new one).
  - *Metadata*: name; substance and qualifiers read from the structure of the name ("Carbon dioxide · fossil": the parts
    after ", "); CAS number, formula, synonyms and comment as the biosphere record has them (ecoinvent: CAS for most
    flows, synonyms for about half); compartment, subcompartment, location, unit, type, database id. A model built since
    keeps them; for one built before, they are read from the record of the Brightway project the model was opened from
    (`folder` and `project` of `/api/flow`), and a model served from files alone has none.
  Decision: no *Supply-chain intensity* panel (the cumulative amount of the flow per unit of every product): it was hard
  to read (construction products first, by unit) and is left for later, if a use asks for it.
  API: `/api/flow/{index}?method=&activities=&folder=&project=` (the flow; with `activities`, their exchanges of it),
  `/api/flow/{index}/emitters?root=&amount=&limit=`, `/api/flow/{index}/same-substance?method=`.
- **Flow tabs**: a flow window becomes a tab with the dock icon of its header, **Ctrl/⌘+Enter**, or by dragging it to a tab list or the edge of a
  pane, as a process window does. A flow tab shows the flow's panels, not a tree; it keeps the process it was opened from. A flow
  tab has windows of its own, as a process tab: a process, an exchange or a model opened from its panels opens its
  window there (a floating process window's dock icon makes it a tab; it has no *Use in this tab*), and the model
  window of the *Methods* panel opens there while it has the focus. The search opens a process
  in a new tab. Decision: one shell for both kinds of tabs (a tab's saved state holds `root` for a
  process, `flow` for a flow), so saving, closing, *Undo* and the closed tabs work for both.
- **Panels of a process window** (a process tab; there is no right sidebar any more): *Explore* (the tree),
  *Exchanges*, **Impacts**, *Used by*, *Alternatives*, *Information*. What the former right
  sidebar held is there now:
  - the export of its *Explore* chart is on the window's **Explore**, at the right of the tree's foot (by *Total*;
    `TreeExport`): the tree's rows as CSV (`contributions.csv`, every method of the rows) and the **single indicator
    chart** as PNG, drawn off the page for the image (`offscreenImage`: the chart itself is not shown any more; the
    tree is the same rows). Its menu opens upward when the window has no room below it (`MenuButton`).
  - its *Multi indicator* chart, with a table of the same shares and their export, is in **Characterisation**
    (above, under *Characterisation*), the first sub-panel of **Impacts**.
  - its *Process*, *Flow*, *Uncharacterised* and *Rules* are the next sub-panels of **Impacts**
    (`IMPACTS_PANELS`, `ImpactsPanels`; what each shows is explained in a popover on its name), with the same
    computation, of the tab's process and amount. The sub-panel chosen is kept by the tab (as the right sidebar's tab
    was), *Characterisation* at first; ← → on the sub-panels' bar switch them (on the window's bar: the window's panels).
    Their processes and elementary flows are named by the *Name display* (`processLabel` on the charts' axes,
    `processCell` in the tables, `flowCell` for the flows, *Uncharacterised* included), as in the tree; the CSV exports
    keep the raw names, to find the dataset again.
  - Every sub-panel reads **table first, chart below**, each in a section that folds (*Table*, *Chart*; *Multi
    indicator* has *Totals* first), open at first, kept in the browser (`fold.impacts.…`). What opens for a row chosen
    is under its table. *Uncharacterised* has no chart (its amounts are in different units). A folded chart still
    exports as PNG, drawn off the page (`chartImage`). Decision (2026-11-29): the chart came first before.
  Decision: one *Impacts* panel with sub-panels rather than four more panels in the window's bar, which already has
  seven and scrolls in a narrow pane; *Characterisation* is its first sub-panel (it was a panel of the window, before
  *Impacts*), since both read the process's score (what it is, then what makes it); before *Used by* and
  *Alternatives*, which are about other processes. A window keeps *Characterisation* as a panel of its own. The right sidebar's
  *Explore* chart is dropped (the tree is its rows), only its export kept. The first column of the tree is
  **Product** (it was *Supply chain*): the rows are named by their product by default (*Name display*).
  Decision: a **window**'s process window has no *Impacts* (tabs only): its sub-panels need a tree and a functional
  unit (a cut-off, rules, the ⌖ of a process), which a window does not have; its *Characterisation* keeps the totals only.
  Before: the right sidebar's tabs were *Explore*, *Process*, *Flow*, *Uncharacterised*, *Rules* (`SIDE_PANELS`, icons
  in a narrow panel), once *Explore view*, *Process contribution*, *Flow contribution*, *Rules contributions*.
  - *Process* (formerly *Process contribution*): what each process contributes by its own emissions (direct contributions, wherever
    it is in the product system), as a chart and as the table of the same rows, largest first; a click on a bar or a row chooses
    it in both; the filter (*Top* n, *Cut-off* %, *Cumulative* %: click its name to change the type) leaves the rest in one row
    (`/api/global/contributors` with no group). See [charts.md](charts.md).
  - *Flow* (formerly *Flow contribution*): the score split by elementary flow: the whole
    inventory of the process (B·s) times the current method's
    characterisation factors, so it sums to the total. The panel's own buttons *Substance*, *Compartment* and
    *Subcompartment* (alone or together; none: one row per flow) group the rows: *Substance*
    sums the compartments of a substance (one row per name and unit). Bar chart of the 25 largest |impacts| (the filter
    is *Top*, *Cut-off* or *Cumulative*; the rest as *others*) and a table with amount, impact and share; click a
    substance or flow (bar or row) to list the processes emitting it in the
    product system, with their own amount and impact, with the row gestures (right-click: its window, double-click:
    the process of the tab), **⌖** to open the tree at it, **(i)** for its exchange of that flow.
    Right-click a substance or flow for its window (below), double-click it for a flow tab. API:
    `/api/flows`, `/api/flows/contributors` (`analysis.flow_contribution`,
    `flow_contributors`).
  - *Uncharacterised*: the flows of the same inventory that the main model has **no factor** for, which the
    score leaves out. A table like the tree's: one foldable row per unit, named by what it measures (*Mass (kg)*,
    *Radioactivity (kBq)*, *Land occupation (m2·a)*…; amounts in different units do not add up) with its number
    of flows and their total, the flows under it, largest amount first, with how many processes of the supply
    chain emit each one and how many methods of the model characterise it. Folded units stay folded from one
    process to the next (`localStorage`); while searching, every unit is open. **Search the flows** keeps the
    flows whose name or compartment has all the words typed (on the server, so the flows past the first 200 of
    a unit are found too). **Compare with** picks a reference method among those **ticked in the Methods
    panel** (e.g. the one a new method replaces; kept in `localStorage` by name, and back when it is ticked
    again): its factor is added as a column, and the flows it characterises,
    likely gaps of the main model, come first and are highlighted, with their count in the summary and on
    each unit's row. Right-click a flow for its window; *CSV* exports the list. API: `POST
    /api/flows/uncharacterised` (`analysis.uncharacterised`; `query` for the search). Decisions: a tab of its
    own rather than a switch in *Flow* (first version), as it answers another question (what the
    score leaves out, not what makes it); a reference among the ticked methods, which keeps the list short, and
    chosen by the user rather than matched by category name, which differs between method families.
  - **The query of a rule** (2026-12-01): *Conditions*, the flat builder, or *Manual*, a text:
    `field operator value` combined with `and`, `or` (`and` first), `not` and brackets, e.g.
    `cpc_section eq "5" or (cpc_section eq "4" and unit eq "unit")`. Fields and operators are those of `query.py` (also
    `<`, `<=`, `>`, `>=`, `=`, `!=`); values in quotes, a quote doubled, a backslash as it is; `in ("FR", "DE")`. A
    rule opens in *Conditions* when the builder can say it, else in *Manual* (*Infrastructure*); switching back is
    offered when the text is flat. A text that does not read, or that the server refuses, is not saved. Decision:
    groups nested in the builder were too heavy in the sidebar; the builder stays flat and the rest is typed.
  - *Rules* (in the **left sidebar**, *Rules*, not in the window): active rules (reorder, **edit** — the form below is filled in with
    the rule, with *Save rule* and *Cancel*; a group made from selected rows can only be
    renamed —, remove; the eye switches a rule off and on without losing
    it, crossed out while it is off; what rules do is in the **(i)** next to *Active rules*;
    the *merge* button of a rule is gone, a group is merged from its row), quick groups (transport,
    electricity, heat & fuels, infrastructure, waste treatment (the processes
    whose product is a waste, in any database), pesticides
    (CPC 3466 and "pesticide, unspecified"), fertilisers (CPC 3461–3465:
    mineral, organic and organo-mineral fertilisers, manure), agricultural
    machinery (tractors, harvesters, agricultural machinery and trailers, and
    the field operations using them: tillage, sowing, harvesting, spraying,
    fertilising, mowing, … — by product name, as ecoinvent names them; a preset
    that matches no process of the database is marked ⚠, on its button and on its
    rule), by location or a field the database records), and the shared query builder — the same component as the search
    filters, so a filter reads and behaves the same in both places — with a
    live "matches N activities, e.g. …" preview; scope everywhere or under
    the selected row. *Group elementary flows* makes the same kinds of rules
    on flows (substance, compartment, subcompartment, unit), which group the
    flows under direct emissions and split what the process groups leave in
    the *Rules* of a window's *Impacts*; "product / waste" (`flow_type`) is a field of
    processes, not of flows. The colours are settings of the workspace, the same in every tab, chart
    and comparison: Settings › *Colours* (the Settings icon of the left sidebar's foot, or *Colours…* under *Color by*) picks
    one palette for every mode (automatic hues, categorical, colour-blind safe, vivid, soft, earth), given in the order
    of the rules (a location, field or compartment: from its name; the exchange types: in their order, or
    their own colours with *Automatic*), and lists the rules, the types and the values given a colour, to pick
    another one (*reset* goes back to the palette's; choosing a palette clears them; kept in the picks's `ruleColors`,
    `type:…`, `location:…` for the others). Each rule
    of the Rules panel has its swatch too: click it to pick a colour, right-click resets it. They are kept with the
    rule sets (`lens.ruleColors`), not in the views. A group of the analyses (*Impacts* › *Rules*, a compare window) and a
    bar of a tab's tree in a comparison take the colour of their rule (`namedGroups(…).ruleOf`, the `rule` of the rows),
    whatever their name. A quick group in use is filled with its colour. The groups of a rule carry it in
    the tree, graph and Sankey, and the bars of the *Impacts* panel's *Process*,
    *Flow* (a substance in a named flow group) and *Rules* charts; *No colours* in the view bar switches all colours off. *Flow type
    colours* colour the rows (list, tree view, Sankey and charts) by the kind of exchange instead:
    product (the root), technosphere input, waste (output to treatment),
    resource (input from nature), emission (output to nature) and direct
    emissions rows; *Rules colours* goes back to the colours of groups. A row that a rule matches takes the colour of the rule even when it is not in a group (the page sends the rules
    to `/api/rows` as `colour_rules`; each row says which one matches it as `rule`), and what is below it inherits it. The groups of *Group by* product, substance, compartment or subcompartment are not rules: they have no colour of
    their own (they take the one of the row above).
  - *Rules* (formerly *Rules contributions*): global grouping with the named groups, direct
    (the default) or first-match attribution (see [grouping.md](grouping.md)),
    groups sorted by decreasing impact with *other* last.
    Named rules on elementary flows are **flow groups** ("flows" chip): process
    groups come first and keep every flow they reach first; flow groups split
    the rest (emissions of processes outside the groups);
    add one with *Add as a group* on a substance (or a flow) in the *Flow
    contribution* tab. Clicking a group
    lists the processes it is made of, with the row gestures (right-click: its window, double-click: the process of
    the tab); its **⌖** opens and highlights it in the tree along its largest supply path (*Explore* shown). Each group has the colour of its rule
    in *Rules* (a swatch next to the rule), and its rows carry the same
    colour in the tree.

## Shared components

Decision (2026-11-28): one component per concept of [glossary.md](glossary.md), so that what looks alike works
alike. Where an earlier part of this file describes a component of its own, the one below now draws it.

- **Windows** (`Window`): a process, flow or impact model window is one component, drawn floating
  (`FloatingWindow`: moved by its header, resized by its edges, ← back, docked by dragging it to a tab bar or
  the edge of a pane) or docked (`DockedWindow`: a tab). A docked window has the same header, keys and focus frame as
  a floating one, without ×: what opens from it opens floating, and its tab's × closes it.
  Decision: the docked process window shows its header (kind mark, name, subtitle) above its panel bar, as flow and
  model tabs did, one line more than before, so that every tab reads the same. **Tool windows** (`ToolWindow`:
  `MembersWindow`, the members of an others, group or merged row) float, move and resize, and do not dock (the
  view options were one: they are now the view options strip of *Explore*).
- **Floating windows belong to the workspace** (`App`: `floating`, `WindowsContext`), not to the tab they were opened
  from: they are drawn above the panes (`.floating-layer`) and stay when another tab is shown. A floating process,
  flow or impact model window has a state of its own, as a tab (`states`, `starts`), and is drawn by the component of
  a tab (`TabTree`, `FlowTab`, `ModelTab`) with ``float``: a floating process window has its tree, its view options and
  the *Impacts* panel with all its sub-panels, as a tab. A compare window is one too. Docking it (the **dock icon** of
  its header, or dragged to a tab bar or the edge of a pane) moves that window, with its state, into the pane. A link inside a floating window replaces it in
  place (← comes back); a link inside a tab opens a floating window. 
  A press in a floating window gives it the focus: the status bar, the keys, the search and the *Rules* panel act on
  it, and a floating process window can be compared like a tab. Floating windows are kept with the workspace.
  The tool windows stay with the tree they act on (`useWindowStack`), drawn on the page (`PagePortal`). Decision
  (2026-11-28): the floating process window of before had a small tree of its own (the *embedded* explorer of
  `TabTree`) and no *Impacts* sub-panels, and the windows were each tab's, hidden with it; one window, the same
  floating or docked, is what the glossary says a window is.
- **Panel bars** (`PanelBar`): every window's bar, the sub-panels of *Impacts* and the left sidebar. Too
  narrow for the names, a bar shows icons with counts (the name in the tooltip) and the names come back once there is
  room; ← → move between panels. The left sidebar's stands vertically, always as icons (↑ ↓ between them).
- **Filtering and columns of a list** (2026-11-29): a click on a column header sorts; a right-click is the columns
  menu (`ColumnMenu`: show or hide the columns, *Default columns*), the choice kept per list in the browser
  (`columnsKey`; the Exchanges panel keeps `exchangeColumns`). The first column (the name) is always shown; a column
  with `hidden: true` starts hidden.
- **The builder of a list** (2026-11-29, after Obsidian's *Bases*; `js/filters.js`): the filter box searches the words
  in the text columns, and beside it a toolbar: **Filter**, a tree of conditions (a column, also a hidden one, an
  operator, a value, with the **(i)** of its values) in groups that match *All*, *Any* or *None* of what they hold,
  nested as deep as needed; **Sort**, the sort keys in their order (a header click sorts by that column alone, or
  turns it round when it sorts already); **Columns** (the columns menu); **Default ▾**: *Save as default* keeps the
  conditions and sort keys as what this list shows when it opens (in the browser, `settings.default.list.<columnsKey>`,
  for every database), *Back to the default*, *Restore the app's default*. The box's words are never saved. The *By
  process* and *By flow* lists save their cut-off (and grouping) by the same menu. The app's defaults are what the
  lists showed before: no condition, the rows in their order, *Top* 20 processes, *Top* 25 flows by substance.
  *Default settings (all)* of Settings removes every saved default. The toolbar shows with the box (more than 8 rows),
  and when a default is saved or conditions are in use. A list filtered by the server (the coverage lists) sends it
  the box's words only; the conditions narrow what it lists. Decision: the one flat list of conditions, whose first was
  the box, could not say *a or b, but not c*, nor keep anything; the searches and the rules keep their
  flat builder (`QueryBuilder`).
- **Group and Merge in the contribution lists** (2026-12-01; *By process* and *By flow*, `ContributionList`): two
  buttons beside **Filter** make one row of the rows the filter (box and conditions) matches; disabled, their tooltip
  saying why, without a filter or under two rows. The row is named after the filter (`electricity`, `Share < 5 %`),
  renamed with **✎** or its menu; it sums impact and share, and the amount when the units agree; it sorts with the
  others; the filter is then cleared. A **group row** folds and unfolds (a click, → ←, Enter) to its rows, which keep
  their gestures; a **merged row** does not, and choosing it shows what it is made of as any row: the elementary flows
  of its processes (`activities` of `/api/flows/of-process`), or the processes emitting its flows (no amount column
  when its units differ). **Ungroup** / **Unmerge** on the row; a row is in one at most. Chart and CSV file have the
  list's rows (the rows of an unfolded group under it, marked *in group*). Decisions: they change that list only, not
  the tree or the rule set; only listed rows are taken, as the filter shows them (the buttons' tooltips say so), and
  once taken they stay whole whatever the cut-off (all the rows are then asked of the server, and *others* loses
  them); they are kept with the process of the window while the impact model and *Group by* stay (so ← to a process
  shows its own again), never saved. *Uncharacterised* has none: its amounts in different units do not add up and it
  has no impact. `ListView` offers both as options (`combine`, `nested`) that no other list uses.
- **Tabs dragged out float** (2026-11-29): a tab dragged in the workspace docks on a tab bar, or on a pane's edge (a new
  pane on that side). Dropped anywhere else (inside a pane, at an edge of its own pane when it is the only tab there,
  or over a floating window) it is undocked: the same window, with its state, floats there, in focus; a
  *Float here* box shows where it goes. An empty tab moves rather than floats; a pane left empty closes. Decision: the
  split buttons of the tab bar left (splitting is a tab dragged to a pane's edge).
- **Long names** (2026-12-01): a name never pushes a control out of reach. On a tab the title is cut first, then the
  grey part (a short location stays whole); the focused tab wraps its title on three lines at most and leaves room for
  the **+**; the icon and × keep their size. A tab bar with more tabs than it holds scrolls (wheel, thin scroll bar),
  the **+** staying at its right and the active tab brought into view. In a pane under 160 px the tabs shrink and drop
  their grey part. In a window header the name and the header line are cut after three lines (`.clamped`), whole in
  their tooltips, the location and other chips outside what is cut; in a header too narrow for both, the icons go
  below the name. Decision: the focused tab no longer shows a name of any length in full: an unbounded one pushed its ×
  and the **+** off the pane.
- **Multi indicator** (2026-11-29): the totals of the impact models shown, each named with its unit per unit of the
  product (`[kg CO2-Eq / kWh]`), no Direct, Unit or share columns, no text above the list. The sub-panels of *Impacts*:
  *Multi indicator*, *By process*, *By flow*, *By rule*, *Uncharacterised* (last: what the score leaves out). The
  *Methods* panel's impact models are its list, under its search (no section round it).
- **Lists** (`ListView`): every list of rows, with its filter box, sorting headers, sections and, where something is
  chosen, a **mark** column: a tick (on, off; – partly; a section header ticks all its rows) or a cycle (off, ✓, ★;
  key x). The impact models are one list (`ImpactModelList`), sections by impact method: the cycle in the *Methods*
  panel (✓ shown together, ★ main; right-click or Space: the impact model window; double-click or Enter: a model
  tab), the tick in the pickers of a build, a copy or an addition. *Compare with* of a compare window has the cycle
  too (✓ compared, ★ baseline; its header ticks them all). The storage tables are lists without selection or
  row gestures. Decision: the list icon at the right of a model left: the row gestures say the same.
- **Sections** (`Fold`, the sections of `ListView`): the projects of *Projects* and the unlinked flows of an impact
  model fold like any section (see *Look*). The folders of the methods library are a tree in a list (`FolderTree`):
  a folder row folds on a click, → ← or Enter.
- **Menus** (`MenuList`, opened by `MenuButton`, `ContextMenu` or `MenuSelect`): ticks, headings, separators, keys ↑ ↓
  Home End; Esc closes the menu only. A native list stays only inside a form. The rule set is chosen from a menu.
- **Dialogs** (`Modal`, `DialogHeader`, a footer for the buttons): Esc closes the top dialog only (Storage over
  Projects) and the focus goes back where it was. The welcome page is the *Projects* dialog drawn as the page.
- **Notices, status, empty state**: `Notice`, at the bottom of the page (a tab or a pane closed) or above the tree (a
  cut-off change, a *Reset view* that removed something, a supplier put back), with *Undo*; it goes away after 12 s
  and waits while the pointer is on it. `Status`: the status bar's busy (*Reading exchanges…*) and failed states.
  `EmptyState`: what a panel or list shows when it has nothing, or while it is read.
- **Exports** (`ExportMenu`): PNG and CSV on every chart and list; the tree's export draws its chart off the page.

## Look: kinds, folds, focus

- **One colour per kind of object** (`--kind-process`, `--kind-flow`, `--kind-model` of `style.css`, light and dark):
  processes and products green, flows blue, methods and models (impact categories, impact model window) amber. A window's kind
  (`--kind`, set by `.kind-process` / `.kind-flow` / `.kind-model` and the window classes `flow-window`,
  `model-window`) colours the line on top of its tab (`kindOfTitle`), the top border of its window and its frame
  while in focus; the process icon (a works, plum while its window is edited), the flow icon (a drop) and the model mark
  take their kind's colour too, on tabs and window headers.
  `--category` is the kind of models. Decision: every flow has the one colour of flows, whatever its type (a
  resource or an emission is said in its subtitle and in the icon's tooltip), and the kinds keep their colour but for
  a process window being edited, which turns plum.
- **One disclosure style** for every section that folds (`Fold`, the sections of `ListView`, the *Factors on
  flows not in the model* of a impact model window, and the fold buttons `.fold-caret` of the method families, the projects
  and the *Methods library*): the header is a bar like a button (a light fill `--btn-bg`, a border `--btn-border`,
  darker on hover), its **title first, then a chevron** (`Chevron`: down while open, right while folded; the fold
  buttons draw it from their `aria-expanded`), and the open content sits in a box joined to the bar (`.fold-body`;
  in a list, the section's rows are framed under its header). A section of a list shows its count only while
  folded (open, its rows count themselves). Decision: "▸ Header" did not read as a button that opens below; a
  GitHub-like bar with the arrow after the title does, and the box shows what belongs to it.
- **The focused window** is framed in its kind's colour: the active tab of the window in focus (`window-focus` of
  `PaneView`: its tab outlined and the window under it framed), or the window that has the focus (`:focus-within`; a
  window takes the focus when it opens or is clicked), in which case the window's frame goes. The active tab of the
  window in focus wraps its title on up to three lines rather than ending in an ellipsis (the other tabs shrink first).
  Decision: the frame is the kind's colour rather than the accent, so that it also says what the focused window is.
- **Status bar fields**: the focused window, the method and the rules are grey, each with its label (*Process* /
  *Flow* / *Model*, *Method*, *Rules*) and set apart by a divider (`status-field`, `status-label`).

## Tree graph layout

Decision: own tidy-tree layout and SVG rendering instead of a graph library
(ECharts `tree` series, d3-hierarchy, …). The layout is ~40 lines (a parent
is centred on its children, depth sets the other axis), and owning the SVG gives full control over boxes with impact
bars, per-edge widths, selection and grouping interactions — which the
ECharts tree series does not offer. Opening a process zooms to a
readable 60 % centred on the root rather than fitting a large tree into an
unreadable thumbnail; *Fit view* shows everything. The view does not re-fit on
each expansion, so the user keeps their place.

The layout is compact: a subtree is pushed along the slot axis only as far as
needed not to meet a node of the subtrees before it at the same depth (a
contour per depth, as in Reingold–Tilford). So several processes can share a
row in the horizontal display (a column in the vertical one) when they are at
different depths, while a depth never holds two nodes in one slot. Decision:
compactness over a strict one-node-per-row reading; edges stay readable
because, at each depth, the order of the nodes along the slot axis is the
order of their subtrees, so edges between two adjacent depths never cross.

In the *Graph* display (each process once) the same tidy layout is applied to a breadth-first spanning
tree of the graph (each node at its shortest distance from the root, under
the first node reaching it); the other edges are drawn on top, those going
to a node at the same depth or nearer the root (loops) curving round from
the far side of the source box to the near side of the target. Decision:
no force-directed or layered (Sugiyama) layout, which keeps the familiar
left-to-right reading of the tree.

The Sankey has its own layout in the same SVG shell (pan, zoom, *Fit view*), not
the ECharts sankey series: ECharts lays out nodes itself, which would move
every bar on each expansion, and has no expand, selection or window
interactions. A column per depth; a subtree takes the height of its bar, of
its children stacked, or of two label lines, whichever is largest, with the
bar centred on it; bands leave the parent stacked in row order. A row too
small to see keeps a 1.5 px bar.

Display choice (list / graph / Sankey) and orientation are per-browser
preferences (`localStorage`).

## State

The client owns the view state (`root`, `amount`, `method`, `cutoff`,
`expanded`, `rules`, pins, moved rows, merges) and posts it to `/api/rows` on
every change (~70 ms on ecoinvent). Each tab's state, the pane layout and
the focused pane are kept in `localStorage` per browser (convenience only),
so tabs and splits come back on reload; a view saved before tabs existed
opens as the first tab. A tab moved to another pane is rebuilt from its
saved state (selection and undo are not kept).

**Save ▾** (at the end of the view options strip) downloads the view as JSON; the arrow menu offers *Load view…*
and *Copy view as JSON*. Files are `version` 2: `cutoff` is a fraction, as in
`/api/rows` (0.05 for the 5 % shown in the page); version 1 files stored the
percentage and still load. The `labels` of a file (`p:<activity>`, `f:<flow>`,
`r:<row id>`) can be sent to `/api/rows` too: the rows they name come back with
the name as `custom`. Saved files record the model (title, size), the
process's name and location, method names and the naming settings (not applied on load: the names are the
workspace's *Name display*),
besides positions. Node ids are positions in the model, so on load, if the
process is not at the same position (view saved from another model
or database version), it is found by name and location and only the
position-free parts are applied (process, amount, method, cut-off,
rules scoped everywhere, names); expansions, pins, moved rows and merges are
dropped, and the notice says so. Loading can be undone with Ctrl/⌘+Z.

**Undo** (Ctrl/⌘+Z): each change of the tree — groups,
ungroups, merges, pins, moved rows, names, cut-off, amount, method, display
settings — is a step, and undo goes back one step
at a time. Expanding and collapsing are not steps of their own: they are kept
with the step they fall in. A tab's first process has nothing to go
back to. Steps are kept per window; a change of process is none (← of the header).

Expansion semantics: a group that hides an expanded member opens by itself,
so adding a group-by rule does not hide the branch being explored; collapsing
it on purpose is remembered as `!<group id>` in `expanded`.

## Verification

Screenshots are taken headless with Playwright (`chromium-headless-shell`).
The container lacks `libnss3`/`libnspr4`; they are installed from
conda-forge in `~/.cache/lca_viewer_browser_libs` and passed with
`LD_LIBRARY_PATH` (no root needed).
