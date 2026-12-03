# Changelog

All notable changes to LCA Explorer. Versions follow [semantic versioning](https://semver.org/):
a patch (1.0.x) fixes bugs, a minor (1.x.0) adds features without breaking your projects, a major (x.0.0)
may need you to do something when you update. Each version is a git tag; the latest release is the stable
version, `main` can be ahead of it with work in progress.

## Unreleased

Changes on `dev`, not released yet.

- ***Preview*** of staged changes: the results with the changed amounts in a few seconds, in the app only; the
  Brightway project is not written. A banner says what is not in Brightway and what the preview leaves out (anything
  but amounts and allocation percentages of existing datasets), and the results that changed are marked ◆.
- ***Update Brightway*** replaces *Apply* and *Apply and rebuild*: it writes the staged changes, processes and rebuilds,
  then says whether the results match the preview. A dataset changed by another program since it was staged is not
  written over.
- **An exchange opens under its row** (**i** or the (i)), no longer in a floating window; **Esc** closes it.

- **The same clicks on every row**: click selects, right-click opens the window, double-click uses it in the tab
  (Ctrl/⌘: a new tab), now also in *Impacts* (*By process*, *By flow*, the processes of a group or flow), the members
  window and the comparison lists. *Go to in tree* is the **⌖** of a process listed in *Impacts*, and shows *Explore*.
- **Windows remember where you scrolled**: a tab shown again, a panel of a window or of the left sidebar shown again,
  is where you left it, no longer back at the top.
- **The breadcrumb is now a *Steps* panel**, at the right of the tree or below it: steps can be **moved** and
  **removed**, and those that group or cut rows apply in their order. Grouping and *Rows* switches are steps too: turned
  back, a switch removes its step; another choice takes its place.
- The *Steps* panel lists **every option applied to the tree**, those kept from the last visit, a saved view or
  *Settings* included. Folded, it is a column of the steps' icons, which go back, move and remove as well.
- **A new tab or window takes no steps** from another (no more cut-off of the tab it was opened from); *Save ▾ › Copy
  view options from* takes those of another process window.
- ***Color by* and *Section by* are steps** too; the rule set of *Explore* is the arrow joined to its *Rules* button.
- **A double-click (Enter) always replaces what the tab or window shows**, with a process, a flow or an impact model
  alike (Ctrl/⌘: a new tab); ← of the header and back and forward of the title bar go through what it showed.
- **Another process in a window is no step**: it takes the place of the first one, the view options staying; ← of the
  header goes back to the process before.
- *Organise by* is now **Section by**.
- ***Group flows*** (*Rows*): off, the elementary flows of a process are rows beside its inputs.
- **A rule set for each place that applies rules** (*Explore*, *Impacts › By rule*, compare windows), the default one
  until you choose; the *Rules* panel sets the default. A tree is always attributed *first match*; the attribution is
  chosen in *Impacts › By rule* and in compare windows.
- A named rule makes its group even of a single process or flow, so it shows wherever it matches.
- Fixed: with *First match* attribution, **flow rules group the direct emissions** also below a process that a rule
  took (they showed nowhere under it).
- Fixed: the ***Rules* panel went blank** with a floating window in focus.
- **The *Processes* panel** of the left sidebar lists all the processes of the project, as *Biosphere* lists the flows;
  words and filters narrow it. A double-click (Enter) opens a process in a new tab, on *Explore*; a right-click (Space)
  in a floating window. The sidebar has no tree of its own any more.
- **Searches start on *contains***, not *is*.
- **Impact models are opened as flows are**: a right-click in *Methods* always opens a floating window (it replaced the
  content of a floating window in focus).
- ***Manage methods…*** (*Methods*, in place of *Add impact methods*): a dialog on the impact methods of the project.
  Add models from the methods library, CSV files, another project or empty; rename a method or a model; edit a model's
  unit and factors; remove them (a copy kept in the library unless unticked). **These write into the Brightway
  project**; *Rebuild and reopen* shows them, and *Compute* shows a model the project was not built with.
- ***Manage processes…*** and ***Manage flows…***: delete processes, or elementary flows of a biosphere database. The
  deletions are staged changes, written by *Update Brightway*; what a process uses or exchanges cannot be deleted.
  They are searched as the panels are: filter funnel, *Name display…*, columns chosen from the headers.
- The *Information* panel of a flow names its **biosphere database**.
- **Panels of the left sidebar**: a title with a **filter funnel** (the filters are hidden until then, and filter
  nothing while hidden) and **Name display…**, which opens a dialog. It replaces *Names*.
- ***Settings › Name display*** is back, with a part for *Processes*, *Biosphere* and *Methods*.
- **Metadata as columns**: right-click the headers of *Processes* (location, product, activity name and type, ISIC,
  CPC, database, code…), *Biosphere* (used by database, biosphere database, characterised by, compartment, CAS,
  formula, synonyms…) or *Methods* (impact method, source, category, indicator). A click on a row shows all its text.
  *Biosphere* has the filters *used by database* and *characterised by* too.
- **Columns resize**: drag the edge of a header, in the lists, the tree and the result tables; double-click the edge
  to have the widths back. They are kept in the browser.
- **Compare flows and impact models** as processes: the compare icon beside the pencil (key **c**) opens a compare
  window with its own comparison list. Flows show their factors and information side by side; impact models their
  factors and ratios to the baseline. The *Compare with* select of the impact model window is gone.
- **Edit mode for flows and impact models** (the pencil, key **e**), staged and applied with the processes. Impact
  models of the methods library and impact methods of the project are edited; ⋯ *Edit a copy…* leaves a method of
  the project as it is.
- **Choose default columns in *Settings › View options*:** those of the tree's *List* display for a new tab, and those
  of the *Exchanges* panel, *Used by*, *Alternatives* and *Uncharacterised flows* (the same choice as each list's own
  columns menu). *Default settings* resets them. The page is in three sections: *Explore*, *Columns* and *Exchanges panel*.
- **The tree's columns are in its view options too:** *Columns ▾* under *Display*, and *Default columns* in that menu
  and in the headers' right-click menu.
- **Title bar**, a thin bar across the top: *LCA Explorer* at the left (its version in the tooltip and in Settings ›
  *About*); in the middle **← →**, back and forward through the tabs and floating windows you were on, the **closed
  tabs** (a clock icon, formerly *Open history*) and the **search field**. The status bar keeps the notices of the
  project (*Rebuild required*, *Rebuild failed*, the staged changes, *Reading exchanges…*); on the welcome page, the
  *Settings* button. Floating windows stay under the title bar.
- **Search everything** (Ctrl/⌘ + K, **s**, or the search field of the title bar): processes, elementary flows and
  impact models, all together or one kind with its filters. Enter or a click opens a result in a new tab, a right-click
  in a floating window.
- **Biosphere**, a new panel of the left sidebar: the elementary flows of the project, the most used first, searched by
  name, compartment or CAS number and filtered by compartment, subcompartment, unit or biosphere database.
- **Processes, Biosphere and Methods search alike**: the same clicks in their lists (a click selects, a double-click opens
  in a new tab, a right-click in a floating window). In *Methods*, a double-click now opens the model (its box makes it
  the main model) and the *Impact models* section is gone.
- **Header line of process and flow windows** (*Name display…*, in *Processes* and *Biosphere*): choose what the line
  under the name shows, from any field the database records (classifications, comment, production volume, CAS number,
  synonyms…); empty ones are left out. By default it reads as before.
- **Impact methods in the databases graph** (*Projects*, a project's ⋯, *Databases graph…*): each connected to the
  biosphere databases its factors are on, unfolding to its impact models, with its linked, unlinked and
  uncharacterised flows. A table under the graph counts them by impact model; its filter chooses what the graph draws,
  and a number of *No factor* lists those flows. The explanations are in the **i** beside the title; *Close* is above
  the graph.
- **Rename and remove impact methods and impact models** in *Projects* (their ⋯, the project closed first). They change
  the Brightway project, for Activity Browser too.
- *Projects*: a folded project's header counts its technosphere databases, biosphere databases and impact methods as icons and numbers.
- **Processes have an icon** on their tabs and window headers, as flows and impact models do.
- **Fixed**: a very long process or flow name could push the × of its tab, the **+** or the icons of a window out of
  reach. Names are now cut short (whole in the tooltip), and a tab bar with many tabs scrolls.
- ***Projects* lists each project's resources by type**, in collapsible subsections: **Processes** (the databases with
  processes), **Flows** (the biosphere databases, apart: their flows, lock, rename, remove) and **Impact methods** (the
  project's impact models by impact method; each opens its impact model window, the project opened first if need be).
  **+** on a subsection adds a database, or the repository's biosphere and
  impact methods.
- *Projects*: *Refresh* is on the line of the Brightway data folder; the list's **filter box** is hidden until the
  funnel beside *Projects* shows it, and filters nothing while hidden.
- **Write the query of a rule by hand** (*Manual*, beside *Conditions*): `and`, `or`, `not` and brackets. Rules with
  nested queries, such as the *Infrastructure* quick rule, open there and can be edited: they could only be renamed.
- **Database graph**: the biosphere databases (diamonds) are alone in the bottom row, the technosphere databases
  (circles) above them; an arrow that passes a row bows aside instead of running through a database; the arrows have
  their heads again.

- **Steps of the tree**: undoing a step cancels it instead of adding one: *ungroup* removes the *Group* step,
  *unmerge* the *Merge* step (the groups it had replaced are back), the original name the *Rename* steps, *regroup* the
  *Ungroup product* step, wherever they are in the breadcrumb. There is one cut-off step, which a new cut-off updates.
- **A cut-off of 0 hides nothing**: processes and flows without impact for the method are rows like the others, no
  longer bundled in *others*, which then holds only the rows moved there by hand. Above 0, they go to *others* as
  before.
- The totals of the selected rows, at the foot of *Explore*, are shorter: *Selected (4): impact · amounts*.
- **Fixed**: the members window of an *others*, group or merged row did not open.
- **Compare is a window**, no longer a mode of the page, floating or docked in a tab, kept with the workspace: a new,
  empty one from the **scales icon** of the left sidebar, or from the **compare icon** beside the pencil of a process
  window (key **c**), which starts it with the open processes. Each has its own **comparison list** (✓ compared, ★ the
  baseline), added to from the open process windows, a search of all processes, or the **alternatives** of a process of
  the list; **closing a process window does not change it**. Its panels are *Compare contributions*, *Cascade* and
  *Multi indicator matrix*. Several can be open. The *View / Compare* switch is gone, as are
  the compare marks of the list of tabs.
- **Dock icon**: a floating process, flow, impact model or compare window docks into a tab with an icon of its header,
  which replaces *Open in new tab* in the ⋯ menu (Ctrl/⌘ + Enter on a row still opens in a new tab).
- *Used by* and *Alternatives* name processes as the *Name display* says (rows, filter, sort).
- **Projects are opened, not single databases.** A project is built and opened whole: all its databases together, so
  the search, the trees, *Alternatives* and the rules cover them all.
  - The selector at the foot of the left sidebar chooses a **project**: every project of the Brightway folder is listed
    (*not built*, *outdated*), then **Browse projects…**. *Projects* has one button per project.
  - A database added, changed or removed marks the project as to rebuild; only what changed is read again.
    **If you opened databases one by one before**, the first opening of a project builds those not built yet. Rule sets
    and impact model choices follow; the tabs of the former databases are not restored.
  - **Search results** are named as *Settings › Names* says (main part, then the secondary part on a second line); hover
    one for its product, process, unit, activity type, location and database. The same in the searches of Edit mode.
  - `lca-viewer build --cache` builds the whole project (`--database`: one database and those it uses). The app's own
    API: `/api/databases` is now `/api/loaded`, and `/api/load` takes a project.

- **Any Brightway database, not only ecoinvent's conventions.** *Build a database again* to read the new fields.
  - A process with a separate product node shows its product's name and unit (it showed *None*, and *Alternatives*
    failed). The filters of the search of an exchange find it by that product, so **⇄** lists the other processes
    making it.
  - The **activity type** is the one the dataset records (ecoinvent: *market activity*, *ordinary transforming
    activity*…), no longer guessed from names: blank, and not offered, where a database records none.
  - Every **classification** a database records is a field (filters, grouping, *Organise by*, colours, names), not only
    ISIC and CPC.
  - The *Waste treatment* quick rule takes the processes whose product is a waste (waste markets included); saved
    rules follow. A quick rule that matches no process is marked ⚠.
  - The search ranks the processes whose product is used most, instead of names starting with *market*.
  - *Waste to treatment* offers only processes that treat a waste; a treatment sold as a service is an input from
    technosphere.
  - Resources and emissions are told apart one way everywhere: by the flow's type, else its compartment.
  - The flow window shows a flow's name as it is, without splitting it into substance and qualifiers.

- **Installed with [uv](https://docs.astral.sh/uv/), no longer conda**: `lca_explorer` offers to install uv (no admin
  rights), which downloads Python and installs the packages in the folder's own `.venv`, at the versions the tests pass
  with (`uv.lock`); an update needs no setup. **If you installed with conda**, start the app as before: it sets itself
  up again once, leaving your Brightway projects, `data` folder and conda environment as they are.
  `lca_explorer setup --python <path>` uses an environment of yours instead. For development, `uv run` in any clone or
  worktree runs that folder's code, with nothing to activate.

- **The methods library is in Settings** ([docs/methods-library.md](docs/methods-library.md)), no longer a section under
  the projects. *Library*: the app's impact models in folders by the parts of their names, a folder moved or renamed at
  once. *In projects*: every impact model of all the Brightway projects in the same folders, with the projects that
  have and use it, copied to the library by model or by folder. **Coverage on a database**: for each model, the factors
  that find an elementary flow and the flows the database exchanges that get a factor, with the factors that find none
  and the database's flows the model has no factor for (likely gaps marked).
- **Database flows** (*Settings › Methods library*): how much of the elementary flows a database exchanges an impact
  method captures, all its models together, in total and by biosphere database, and the flows it misses despite the
  mapping files chosen (CSV).
- **Mapping files** (`data/mappings/`): correspondences between elementary flows, from a CSV file, a randonneur
  datapackage or randonneur_data, chosen in a menu when building a database, adding impact methods or importing CSV
  factors. They give factors to flows left without one; a project remembers the files of its builds, and a file changed
  or deleted marks its databases as to rebuild.
- **Processes are edited in their windows** ([docs/user-guide.md](docs/user-guide.md), *Editing processes*). The
  **pencil** at the top right of a process window (**e**) turns its edit mode on: it shows its *Exchanges* and
  *Information* panels, which keep their rows and take fields, and only that window changes colour. The *Edit* button of the top bar, the
  right sidebar and the process form dialog are gone. Each change is staged as it is typed; the left sidebar's
  *Changes* panel tracks them as a diff, with *Apply* and *Apply and rebuild*. *Delete* is in the **⋯** menu of a
  process window.
- **Exchanges**: the **(i)** follows the name, and the names of all the rows line up. In edit mode every row also
  shows **⇄** and **×** there: **⇄** (or a double-click) searches another process or flow, filtered on the current
  product to start with; a right-click opens the process or flow in a window; the details (**(i)**) open in a
  frame around their row, and the rows and fields are reached from the keyboard. The rows are indented under their
  section, whose headers stand out more, and the compartment of a flow is written as the location of a process. *use
  instead*, in the *Alternatives* panel, is gone: **⇄** swaps the exchange. The **?** of a filter works in the search
  of an exchange.
- **Floating windows stay open** until closed (× or Esc while in focus): the pin is gone. In a tab, **←** goes back to
  the process shown before. *Use in this tab* and *New process from this one…* are no longer in the **⋯** menu.
- **Every field can be edited**, whatever the database: *Information* shows the fields a dataset records under their
  own names, nested as stored (the app expects none of ecoinvent's or SimaPro's), long texts under *Description*, and
  any can be typed, taken away or added. Exchanges: type of uncertainty and its parameters, pedigree, formula, comment.
  The process or flow of an exchange is searched in its name. Units, locations and the values of fields are suggested
  from the project. Build a database again to see all its fields outside edit mode.
- **Descriptions are shown as Markdown.**
- **New process** and **New from template…** are in the *Changes* panel. The new process opens in a window in edit
  mode.
- **Locations and compartments** after a name are plain grey text, no longer chips.
- **Lists have a builder, as Obsidian's Bases** ([docs/ui.md](docs/ui.md), *The builder of a list*): **Filter** (conditions
  in nested groups: all, any or none), **Sort** (several keys), **Columns** and **Default ▾**, which saves what is shown
  as the list's default (the cut-off and grouping of *By process* and *By flow* too). The app's defaults are what the
  lists showed before. It replaces the *+ condition* button.
- **Group and Merge in *By process* and *By flow*** (*Impacts*): **Group** and **Merge**, beside **Filter**, make one
  row of the listed rows matching the filter, named after it, with their impact and share summed. A group row unfolds to
  its rows; a merged row shows what it is made of when chosen. This list only: the tree and the rules stay as they are,
  and nothing is saved. `/api/flows/of-process` also takes several processes (`activities`).
- **Exchanges in nested sections**: *Technosphere* (products, inputs, waste, avoided products); *Elementary* (inputs;
  outputs). Settings › *View options* brings back the sections of the process form.
- **Impacts read table first, chart below**, each in a section that folds. Elementary flows are named by the name
  display there too (*Uncharacterised*, *By flow*).
- **Names are set in Settings › *Names* only**, for every database, and applied at once; the *Name display* sections of
  the *Tabs* and *Methods* panels are gone. The names a database had kept move to the setting once.
- **Projects opens from the database selector** (**Open new…**, under the databases loaded), no longer from the top bar.
- The view options strip is always shown (its hide button is gone). *Quick groups* is renamed **Quick rules**.
- **Graph and Sankey**: the *100 %* button is gone and *Fit* is **Fit view**. The *Graph* always shows each process
  once, loops as cycles (the *Cycles* button is gone).

- **Settings are the app's settings** ([docs/ui.md](docs/ui.md), *Settings*): a dialog of sections, as in an editor.
  *View options*: the default view a new process tab starts with (display, cut-off, organise by, group by, color by,
  rows), or the last tab's as before; *Names*, *Methods*, *Rules*: the name display, the impact models and the rule set
  a database opened with no picks yet starts with (and a tab's *Default settings*), with *Take from this database* and
  *Apply to this database*; *Colours* (what the dialog had); *Shortcuts*, the keys (read only); *About*, the version,
  licence and source code. Each section has its *Default settings*, and the foot one for all. The *Shortcuts* dialog
  and the status bar's Shortcuts and Source icons are gone: they are sections of Settings. `/api/info` gives the
  app's `version`.
- **One vocabulary** ([docs/glossary.md](docs/glossary.md)): the page, the code and the docs name things the same.
  Windows are *floating* or *docked* (a tab); a pane holds docked windows (the page said *window* for it); the
  sidebars are the *left sidebar* and the *right sidebar*; a process tab's *Contribution* is *Impacts*, with the
  sub-panels *Multi indicator*, *By process*, *By flow*, *By rule* and *Uncharacterised*; a flow's *Characterisation*
  is *Factors* and its *Metadata* *Information*; the left sidebar's *Processes* is *Tabs*; the *Tree* display is
  *Graph*; an impact method is a pack of impact *models* (the status bar's *Method* is *Model*; *main model*,
  *models shown together*); *Unlinked flows*; *product system* for what the tree unfolds. In the code: the others
  row is `kind: "others"` (it was `"rest"`), the built database `BuiltDatabase` (it was `LCAModel`), the catalog
  `data/catalog.json` (a `models.json` is copied to it at the first start), the staged changes
  `/api/brightway/staged` and `data/staged/` (a `data/pending/` file is copied when read). Saved views and browser settings are
  kept.
- **What looks alike works alike** (docs/ui.md, *Shared components*):
  - a tab is its window docked: flow and impact model tabs take the keys and the focus frame of a process tab, and
    every docked window shows its header (one line more on a process tab);
  - the members of an others, group or merged row open in one window that moves, resizes and pins;
  - the *Methods* panel is a list: its impact models are grouped by impact method, a right-click (or Space) opens a
    model's window and a double-click (or Enter) makes it the main model; the list icon is gone; the pickers of a
    build, a copy or an addition are the same list with ticks;
  - the *Tabs* panel, the coverage lists, the contributions, the rules, the projects and the storage tables are lists
    with the same filter box and sorting headers; the projects and the methods library fold as sections;
  - every panel bar shows icons when it is narrow; every menu has the same keys, Esc closing the menu only; the rule
    set is chosen from a menu; Esc closes only the top dialog;
  - a notice (Undo) waits while the pointer is on it; *Projects* counts impact models.
- **Lists: one filter, columns on a right-click**: a right-click on the column headers of any list chooses its columns
  (kept per list); the row of filter boxes under the headers is gone; the filter box above a list adds conditions on
  its columns, as the search does (numbers, units, shares, each column's values in its (i)).
- **Tabs dragged out float**: a tab dropped where it would not dock (inside its pane, over a floating window) becomes a
  floating window there, pinned, with its state. The split buttons of the tab bar are gone: drag a tab to a pane's
  edge to split.
- **Multi indicator** shows the totals only, each impact model named with its unit; no text above it. *Uncharacterised*
  is the last sub-panel of *Impacts*. The *Methods* panel's impact models are a section.
- **The page's script in modules**: `static/app.js` (10 000 lines) is now `App` and the render, and imports 35 ES
  modules in `static/js/`, one per concept of the glossary (`list.js`, `windows.js`, `impacts.js`…); which holds what:
  `static/CLAUDE.md`. Nothing changes on the page. `SOURCE_URL` is now at the top of `static/js/api.js`.
- **The left sidebar's panels are a column of icons** at its left edge, as in VS Code: a click on *Tabs*, *Methods*
  or *Rules* shows that panel, a click on the icon of the panel shown hides it (as Ctrl/⌘ + ←); the column stays, so
  the button that reopened the sidebar is gone. At the bottom of the sidebar, as Obsidian's vault switcher, the
  **database selector** (it was in the top bar) and a **Settings** cog (it was the palette icon of the status bar);
  icons only while the panel is hidden. The sidebar's first width is 380 px, the column included.
- **Floating windows are the workspace's**: they stay above the panes when another tab is shown, and a floating process
  window is the window of a tab: its tree, its view options and *Impacts* with all its sub-panels. A press in a
  floating window gives it the focus (status bar, keys, search, *Rules* panel); a floating process window can be
  compared; the *Tabs* panel lists the floating windows in a group *Floating*; pinned ones are there again after a
  reload; *Open in new tab* (or a drag to a tab bar) docks the window as it is.
- **Databases open sooner**: a first build of ecoinvent 3.12 opens in about 14 s (it took 79 s), Agribalyse 3.1 in
  about 12 s (191 s). The tree and the impacts come first; the comments, uncertainty and pedigree of the exchanges
  are read meanwhile by several processes (*Reading exchanges…* in the top bar) and show in place when read (15 s and
  28 s for the whole build). Opening a database already built takes 0.4 to 0.7 s (1.7 to 1.9 s).
- **Sections of a card's lists from the keyboard**: in *Exchanges* (and any list of a card with sections), the
  section headers are stops of ↑/↓; → unfolds a section (unfolded: goes to its first row), ← folds it, Space or Enter
  toggles it, ← on a row goes to its header. In the *Shortcuts* dialog.
- **Used by, expanded several levels deep**: a row below another said "No activity uses it." of a process outside the
  tab's supply chain (or reached by a flow under 1e-12) though its own card lists its users; every level now lists all
  the users, as the first one does, those of the supply chain first.
- **Alternatives**: the first column is headed *Processing {product}* (the product of the card) instead of *Process*.
- **Characterisation inside Contribution**: in a process tab's card, *Characterisation* (the totals per method, the
  multi indicator chart and table) is the first sub-panel of *Contribution*, before *Process*, *Flow*,
  *Uncharacterised* and *Rules*; a pop-up keeps it as a panel. The processes of the Contribution charts and tables are
  named by the *Name display*, as in the tree.
- **No right panel in View mode: its panels are in each process card.** A process tab's card has a new
  **Contribution** panel (after *Characterisation*) with sub-panels *Process*, *Flow*, *Uncharacterised* and *Rules*,
  the side panel's contributions of before. The side panel's *Explore* chart is gone (the tree shows the same rows);
  its export is at the foot of the card's *Explore* (the rows as CSV, their chart as PNG). The card's
  *Characterisation* has the *Multi indicator* chart, with a table of the same shares and its export. The right
  panel is Edit mode's (the Edit panel); Ctrl/⌘ + → shows or hides it there only. The tree's first column is
  named **Product** (it was *Supply chain*). A pop-up's card has no *Contribution*.
- **One look for the cards**: every section that folds (panel folds, list sections, method families, projects, the
  methods library) has its title then a chevron (down: open) on a button-like bar, its open content in a box joined
  to it; list sections count their rows only while folded. One colour per kind of object on tabs, pop-ups, pins and
  icons: processes green, flows blue (every flow, whatever its type), models amber (CSS tokens `--kind-*`, light and
  dark). The focused card (the active tab of the window in focus, or the pop-up in focus) is framed in its kind's
  colour and its tab title is shown in full; a pinned pop-up has no green border any more, its filled pin says it.
  The status bar's fields (card, method, rules) are grey, labelled and set apart by dividers. See docs/ui.md, *Look*.
- **View options on each process**: the sliders icon of a process in the left panel's *Processes* panel opens the
  view options of that tab in a pop-up (*Display*, *Cut-off*, *Organise by*, *Group by*, *Color by*, *Rows*,
  with *Reset* and *Save ▾*); the tab is shown in its window first. Key **v** in View mode opens those of the tab in
  focus. Flow tabs have none.
- **Side panel tabs renamed**: *Explore* (the chart of the tree's rows; it was *Explore view*, formerly *Custom view*,
  and keeps only that chart), *Process*, *Flow*, *Uncharacterised* and *Rules* (they were *Process contribution*,
  *Flow contribution* and *Rules contributions*). When the panel is too narrow for the names, the tab bar shows an icon
  per panel instead, its name in the tooltip.
- **Side panel and Rules with a flow or model tab in focus**: they showed nothing; they now show those of the process
  tab last in focus, with a muted line *Showing ‹process›, the last process in focus*, or, with no process tab open, a
  note that they follow a process tab.
- **Fixed**: dragging the side panel wider (above all with the left panel open) made the page wider than the window
  and pushed the panel past its right edge. The two panels are now fitted to the window, leaving the workspace
  360 px, when dragged, when the other panel opens and when the window is resized.
- **Name display as a builder**: the *Name display* fold shows the name recipe for processes and for flows at all
  times (a main part and a grey part, with tokens), without the *Product / Activity / Custom* and *Full / Substance /
  Custom* buttons; **Default** sets processes to their reference product with the location in grey and flows to their
  substance with the compartments in grey. A workspace saved with the buttons keeps the names it had.
- **Methods library, copying all methods of a project**: with a library of hundreds of methods (all those of an
  ecoinvent release), the build form, *Add impact methods* and the copy form took a minute or more to list the
  methods (the library was read again, and the project's flows indexed again, for every method). The library is now
  read once and the flows indexed once: a fraction of a second. A copy of many methods shows its progress (*n of N
  copied*) and can be stopped.
- **Library methods of another ecoinvent release**: the build form (and *Add impact methods*) says, for the library
  methods ticked, how many factors find an elementary flow of the project and how many are dropped, and which methods
  lose some; the user guide explains when a method of one release is fine on a database of another (3.10 to 3.12) and
  when it loses impacts (3.9 and older).
- **Name display of processes and flows**, one setting for the workspace: a fold at the top of the *Processes*
  panel, as *Methods* has for method names, with a process format (*Product*, *Activity* or *Custom*) and a flow
  format (*Full*, *Substance* or *Custom*), the custom ones a recipe with tokens (`{product}`, `{name}`,
  `{location}`…, `{substance}`, `{compartment}`…). Processes are now named by their **reference product**, the
  location in grey, by default. The tree, the Sankey, the charts, the pop-ups, the tab titles, the *Processes* panel,
  Compare mode, the headers of process and flow cards, the rows of the *Exchanges* panel and the focused card of the status bar follow it; a row's own name (✎) still wins. *Names* left the
  view options of each tab; the old choice is carried over once (*Short* → *Product* with *Substance* flows, *Custom*
  keeps its recipe, *Full* takes the new default).
- **Compare and baseline in one box**: in the *Processes* panel, each tab has one box clicked in turn, as the methods
  of the *Methods* panel: ✓ compared, ★ the baseline, then unticked (the first other compared tab becomes the
  baseline; the baseline alone cannot be unticked). It replaces the tick and the baseline radio.
- **Process cards: Explore and Exchanges.** The first panel of a process tab (the tree) and of a process pop-up (its
  explorer) is now called *Explore*. A new *Exchanges* panel, second, lists the exchanges as the dataset records them,
  in the sections of the process form (products, inputs from technosphere, inputs from nature, emissions, waste to
  treatment, avoided products) with their location or compartment, amount, unit and comment (a column of its own,
  on one line, all of it in its tooltip). A row's name or right-click opens its process or flow pop-up, its (i) the
  exchange pop-up.
- **Exchanges panel: keys and columns.** The panel works with the keyboard as the other lists of the pop-ups, in a tab
  and in a pop-up: ↓ from the panel tabs enters it, ↑/↓ move between the rows, Space opens a row's pop-up, `i` its
  exchange, Enter makes a process the process of the tab and Ctrl/⌘ + Enter opens it in a new tab. Right-clicking
  its column headers opens a columns menu (location / compartment, amount, unit, comment, uncertainty, pedigree,
  formula), kept in the browser.
- **Information panel**: a *Unit* row with what it measures ("kg · mass", "m2·a · land occupation") and the location
  with its name ("FR · France", "RER · Europe"). API: `/api/activity/{index}` gives `location_name`, and each input
  of `/api/activity/{index}/exchanges` whether it is `waste`.
- **Status bar**: it names the **focused card**, the object of the tab in focus (*Process · name (location)*, *Flow ·
  name (compartment)*, *Model · method*), as plain text. The **Source** link of the top bar is now an
  icon (`</>`) at its right. Its left-panel icon is gone: the method and the rule set still open the panel, and so
  do the edge of the page and Ctrl/⌘ + ←.
- **Storage** moved from the top bar into the Projects dialog, as an icon next to *+ New project*.
- **No Shut down button**: closing the app's last tab stops it, as before (the browser asks first). The
  `/api/shutdown` route is gone.
- **Model tabs**: a model card (the model pop-up: a model's elementary flows, their factors and emitters) opens as a
  tab with *Open in new tab* in its ⋯ menu, Ctrl/⌘+Enter, or by dragging it by its header to a tab list or the edge
  of a pane, from a process tab, a flow tab or the *Methods* panel. The tab keeps its *Organize by* and *Compare with*
  across reloads, has pop-ups of its own (a flow of its rows, then the flow's processes…), and is listed in the
  *Processes* panel with the model icon; it is not compared. The UI calls these cards *model cards*.
- **Methods library** (in *Projects*): impact methods of your own, kept by the app (`data/methods`) rather than by a
  Brightway project. Copy a method of a project to edit it, make an empty one, or import a CSV file of factors (flow
  name, compartment, subcompartment, unit, factor) matched to the elementary flows of a project, with the rows of no
  flow listed. The method editor changes, removes and adds factors (searching the project's flows), renames,
  duplicates, deletes and exports a method as CSV. Building a database (and *Add impact methods*) offers the
  library's methods next to the project's, under the source *library*; a database built with a method edited since
  is shown as to rebuild. API under `/api/library/methods…`; see `docs/methods-library.md`.
- **Methods library, several at once**: *Copy methods of a project…* picks many methods in one go (filter, folding
  families, a family ticked at once) and *Import CSV files…* takes several files, and files of several methods (a
  `method` column, or `source`, `family`, `impact category` and `indicator` columns, and a `method unit`); one method
  per method found. A report lists what was added, what was skipped (a name the library has: added with a suffix, or
  left out) and the rows of no flow. API: `/api/library/methods/copy` takes `methods` (a list) and returns
  `{added, skipped}`; `/import` takes `paths` and returns `methods`, `skipped`, `unmatched`.
- **Curate names** (methods library): copies and imports keep the names they come with (a copy no longer gets
  *(copy)* after its family; an ecoinvent release first in its name is its source); a table of every library
  method's name parts (source, family, category, indicator, more parts, unit) edits them in place or several at once
  (set a part, find and replace, split a part in two, merge two parts), previews how the method lists will group
  them, and applies them in one go (`POST /api/library/methods/names`). A library method may have a **source** of its
  own: in a model it is named `["library/<source>", family, …]`, and the lists read "EF v3.1 ·
  library/ecoinvent-3.12". A renamed method keeps its former names: databases built with it find it and are shown as
  to rebuild.
- The flow and process search of the dataset form (`NodePicker`) searches the words typed again, not only the
  filters.
- **Row clicks, the same everywhere**: on a row of a process, a flow or a model, in the tree (list, tree view,
  Sankey) and in the lists of the pop-ups and cards, a click selects it, a right-click opens its pop-up (as Space),
  a double-click uses it in the tab (as Enter: a process becomes the process of the tab, a flow the flow of a flow
  tab, a model the model of a model tab; otherwise it opens in a new tab), and Ctrl/⌘ + double-click opens it in a
  new tab (as Ctrl/⌘+Enter). Row names are no longer links (their click opened the pop-up); their tooltip says what
  the gestures do, and the *Shortcuts* dialog lists them. In the tree view and the Sankey a double-click no longer
  expands a box: ± and ▸ do. Enter on a flow of the tree opens it in a flow tab.
- **Pin** is an icon in the header of a pop-up, beside ×, filled while pinned; it left the ⋯ menu.
- A right-click on a method of the **Methods** panel opens its model pop-up, as the list icon at its right.
- The flow's *Characterisation* panel has no *Rank* column any more (the API still gives `rank` and `of`).

## 1.6.0 - 2026-11-27

Large databases: one built with hundreds of thousands of processes opens, and every database is solved faster, with
one cache per project. Impact methods get their coverage and a view of their own, elementary flows and models their
pop-ups and tabs, and the first start is made simple.

- **One cache per Brightway project**: each database is built once, into a *segment* of its project's cache
  (databases that use each other are built together), and opening a database puts its segment and those it uses
  together. A foreground database on ecoinvent no longer stores and solves ecoinvent again: the AESA project takes
  1.3 GB instead of 3 GB. A database changed is built again alone, and the results of the databases that use
  it solved again (no new reading from Brightway). The results (`G`) are solved in the build, not at the first open:
  opening ecoinvent 3.12 takes 2 s and 0.4 GB instead of 6 s and 1.3 GB, and the build's peak memory is halved (a
  sixth on the AESA project). A foreground database rebuilt on a built background takes seconds. The caches of the former layout are listed as *obsolete* in *Storage*: delete them
  there, their databases are built again when next opened.
- **Impact methods: one list per project**, for all its databases: methods chosen at a build, or added to an open
  database, are computed for each of them.
- **Storage** lists each project's cache with its segments: *Rebuild*, *Drop results*, *Delete* (with the databases
  that use it).
- **Less memory when open**: the direct impacts per process (`U`, as large as the results) are no longer kept, but
  computed for the process shown or the methods an analysis uses.

- **Impact methods chosen before a build**: *Build and open…* first lists the impact methods of the project, by
  family, those of the previous build (or the family of the default method) ticked. Only their impacts are
  computed and kept: the fewer, the faster and the lighter. A rebuild keeps them.
- **Add impact methods** to an open database, in its *Methods* panel: their factors are read from the project and
  only their impacts computed (seconds), without building the database again.
- **New solver**: the processes are ordered suppliers first, so that only the loops of the technosphere (the
  processes that supply each other) need a full factorisation, and the rest is solved step by step. One
  factorisation serves the tree and the contributions alike. On a database of 300 000 processes on top of
  ecoinvent it takes 2 s, where the previous solver ran out of time and memory; without Pardiso (macOS on
  Apple silicon) ecoinvent is factorised in 4 s instead of 2 minutes.
- **Fixed**: building a database of more than about 30 000 processes failed with "too many SQL variables".
- **Fixed**: when the browser closed the app's last tab without saying so (it quit, crashed, or closed the tab without
  unloading it), the app kept running for about 2½ minutes. A tab on screen now counts as closed after 30 s of
  silence (a hidden one, which browsers slow down, still after 2½ minutes), so the app stops within about 40 s; its
  pings come from a worker, so a dialog or a long calculation on the page no longer holds them up, and one ping that
  fails (on waking up) no longer silences the tab for good.
- Impact methods are read from the project directly when a database is built: the same factors as before, faster.
- **Process information in one place**: the *Description* and *Metadata* tabs of a process (pop-up or tab) are one
  *Information* tab, which also shows what the process is: its product and unit, activity, location, activity type
  (market, production…), ISIC and CPC classes and code, then its description.
- **Characterisation panel** in the process pop-up (and tab), after *Exchanges*: the process's total (with its supply
  chain) and direct impact per unit of its product in the main method and in every method shown together, with the
  direct share; a method opens its model pop-up. The method names there and in a flow's *Characterisation* follow
  the *Name display* of the *Methods* panel, unit included. API: `GET /api/activity/{index}/characterisation`.
- **Fixed**: the impact methods that come with an ecoinvent release (3.10 and later: "ecoinvent-3.10.1 | EF v3.1 |
  climate change | …") were named and grouped by the release instead of their family, and a database built with them
  showed and offered all of the release's methods at first instead of the family of the default one. The release is
  now a *Source* part of *Name display* (off by default) and the token `{source}`.
- **Fixed**: at a cut-off of 0 the processes without impact for the method were all shown, with no *others* row;
  they now go to *others* ("no impact"), as flows did. The cut-off can no longer be set under 0, and a saved view with one
  that is not a number opens at 0.
- **First start made simple**: the tree has the room, with its *Amount*, *Impact* and *Share* columns (*Comment* and the
  others in the columns menu) and the direct emissions organised by compartment; the left panel (processes, methods,
  rules) is closed and the side panel opens on the chart, its *Options* folded. The panels' widths follow the window
  (the side panel leaves the tree at least 720 px) until you drag them. Only what you change is remembered, so these
  defaults reach you where you never chose otherwise; *Default settings* (save menu) brings them all back, panels included.
- **Organise by**: headings in the list, without grouping anything: the processes by *Type* (what *Split by type* did),
  *Location* or *Activity type*, and the direct emissions by *Compartment* (the default), *Subcompartment* or *Type*.
  *Hide others* and *Collapse singletons* are under *Rows*.
- **Custom view** in one order: *Display*, *Cut-off*, *Names*, *Organise by*, *Group by*, *Color by*, then *Rows*.
- **Color by** replaces *Colours*: a switch like *Group by* (*Rules*, *Type*, and *By…* location, activity type or
  compartment), with the colours in use under it, each a swatch to click for another colour. The *Settings* pop-up
  (*Colours…*) has one palette for every mode and lists the rules, the exchange types and the values given a colour.
- **Fixed**: *Group by* let several groupings be chosen, but only the first applied (it leaves nothing for the next). It
  now takes one for the processes (*Product*, or a field of *By…*) and one for the flows (*Substance*, *Compartment*,
  *Subcompartment*), choosing one replaces the other, and *By…* names what it applies.
- **Coverage of an impact method**: does a method characterise your model well, and which flows does it miss?
  - A new **Uncharacterised** tab in the side panel: the flows of a process's inventory that the active method
    has no factor for, in a table like the tree's, one foldable row per unit named by what it measures
    (*Mass (kg)*, *Radioactivity (kBq)*…), largest amount first, with a search by name and compartment.
    **Compare with** one of the methods ticked in the *Methods* panel (e.g. the one a new method replaces) adds
    its factors, and puts the flows it characterises, likely gaps, first.
  - Models record, when they are built, the factors of each method on flows that are not in the model (which
    the calculation drops), for a method's coverage over the whole model (API only for now): **rebuild** a
    model to record them (*Projects*, *Options ▾* → *Rebuild and open*, now offered for a model that is up to
    date too).

- **Method selection**: one box per method instead of a tick and a round mark. Click it in turn: ✓ shown
  together, ★ the main method (the one before stays ✓), then unticked.
- **Impact category view** (elementary flows, phase 4 of the roadmap): the list icon of a method in the *Methods*
  panel opens a pop-up of the flows of the model that it characterises, in the whole database: factor, factor relative
  to the largest of the same unit and the processes emitting each flow directly. Organize by substance, compartment or
  subcompartment (foldable sections), filter, export as CSV. **Compare with** another method (the same category of other families first) lines up the
  factors of both, their ratio and the flows only one of them characterises. Right-click a flow for its pop-up.
  Under the table, the factors of the methods on flows that are not in the model (recorded at build), with what
  the model has under that name.
  API: `POST /api/category`.
- **Model pop-up**: the impact category pop-up is now called the pop-up of a *model* (an impact category of a method,
  e.g. the climate change of EF v3.1). Open a model from the *Characterisation* panel of a flow pop-up, and from it
  a flow, then the processes emitting it: process → flow → model → flow → process in one pop-up, ← going back.
- **Organize by location** in the model pop-up: the flows by their location (regionalised flows), those without one
  under *no location*. A model built before the flows kept their location says *rebuild to see locations*.
- **One list for every pop-up**: *Used by*, *Alternatives*, *Characterisation*, *Emitted by*, *Same substance* and the
  model's flows look and work alike: filter box above, a header that sorts (right-click: filter by column), rows of one
  height whose name opens their pop-up, numbers with their unit in a column of its own, shares as bars.
- **Right-click opens the pop-up of the row's process or flow**, everywhere (the tree's flow rows offered a menu, and
  the emitters of a flow opened their exchange): the exchange (comment, uncertainty, pedigree) is the row's (i).
- **Flow tabs** have pop-ups of their own: a process, an exchange or a model opened from a flow tab opens its pop-up
  there (a process clicked in a flow tab used to open a new tab).
- **Fixed**: the model pop-up did not open from the *Methods* panel while a flow tab had the focus.
- **Fixed**: the *Comment* column (and the other exchange columns) stayed empty on the flows of the direct emissions:
  a flow row now shows the comment of its exchange in the dataset of the process emitting it.

## 1.5.1 - 2026-11-24

LCA Explorer becomes free and open-source software, under the GNU AGPL 3.0 or later.

- **New licence: GNU AGPL 3.0 or later** instead of the PolyForm Strict License. LCA Explorer is now free and
  open-source software: anyone may use, change and share it, for any purpose, as long as what they share (or run
  for others over a network) stays under the AGPL with its source. Each source file carries its licence
  (`SPDX-License-Identifier: AGPL-3.0-or-later`), and a **Source** link in the top bar leads to the code.

## 1.5.0 - 2026-11-06

Avoided products set apart, rules on the exchanges themselves (their type and amount), and projects that open at once.

- **Avoided products** in *Split by flow type*: a negative input of a product (not a waste), as the substitutions of
  consequential databases, has a section of its own instead of being among the inputs from technosphere, and a
  colour of its own in the *Flow type* colours.
- **Rules on exchanges**: a rule can test the exchange that brings a row in, its *exchange type* (technosphere,
  avoided, waste; resource or emission for a flow) and its *exchange amount* (as recorded in the dataset of the
  process above, with <, ≤, >, ≥), alone or with conditions on the process; *Group by* offers the exchange type.
  These rules group and colour the tree, and in *Rules contributions* (and Compare by groups) they take what goes
  through the exchanges they match: under first match the whole supply chain of what they bring in (an avoided
  product with everything it avoids), under own emissions the emissions of that share.
- **Projects open at once**: the projects and databases are read once and kept (the node counts of each project
  too, in `data/cache`, counted again only when the project is written); *↻ Refresh* reads them again, for
  changes made outside the app. A job that changes a project lists them again.
- **Feedback on every job**: a button starting a job shows it under way at once, under the button, with what it is
  doing (MB downloaded, impact methods installed) and for how long; a greyed-out button says why.
- **Lock icon** on each database of the Projects page: shown when the database is locked (a click unlocks it), on
  the row's hover otherwise (a click locks it); a greyed-out database says why it cannot be opened.
- Fixed: *Add database → ecoinvent* stayed greyed out in a project without a biosphere.
- Fixed: *Add database → Brightway repository* seemed to do nothing: the server read every project before starting
  the job (up to 30 s), and the download said nothing until done.
- Files uploaded for an import that failed or was abandoned are deleted when the app starts.

## 1.4.0 - 2026-11-03

Rules on the emissions of some processes, colours that follow the rules everywhere, filters and exports on every list, and a shorter tree with *Collapse singletons*.

- **Collapse singletons** (Custom view, *Organize*): a process made of only one process (a market of one supplier, a
  chain of them) shows as the last process of the chain, "via" those above it, with the same impacts.
- **Rules on emissions of some processes**: a rule on elementary flows can have an *Owning process* query (e.g. the
  N2O only of processes of CPC section 1); it applies in the tree, *Rules contributions* and Compare.
- Fixed: *Colours: Rules* only coloured the rows inside a group, so nothing was coloured with *Group by rules* off (the
  default), and a process a rule matches but that has no sibling to group with stayed grey. A row a rule matches now takes
  its colour, grouped or not, and what is below it inherits it.
- Fixed: the groups of *Group by* product, substance, compartment and subcompartment were coloured with colours that no rule
  has (and, with a palette, with the colour of another rule). Only the groups a rule makes, and rows a rule matches,
  have a rule's colour.
- **Group by**: *Rules*, *Product*, *Substance* and a **By…** menu (location, activity type, ISIC division, CPC section,
  compartment, subcompartment…) replace the *Compartment* and *Subcompartment* buttons and the quick groups *By location*,
  *By activity type*, *By ISIC division*.
- **First match**: with this attribution rule the rules stop grouping below the first row a rule takes (the supply
  chain below it is the rule's); with *Direct* they group all the way down, as before.
- **Custom view**: the single indicator chart has a legend of its colours (the rules, or the flow types), in the PNG too;
  a flow in it no longer says "direct: <process>" unless the rows are split by type; *Reset* is an icon next to *Save*;
  *Split by type* has no heading for the others rows.
- **Process tab**: ↑ on the top row of the tree goes to the panel selection (Process, Used by…), ↓ comes back.
- **Methods**: the legend of the selection is the (i) of the *Method selection* header; *Name in results* is *Name display*, without
  the symbols option (removed).
- **Rules**: the palette (*Colours*) is under the attribution rule, above *Active rules*; *Fertilisers* also takes the packaging for fertilisers.
- **Projects**: rename and copy a project (its menu is now an icon of three dots); the tooltips are above the window.
- **Pages wait with a moving mark**; an (i) tells on hover, a (?) acts when clicked.
- **Filters of the lists** (process and flow contribution, Compare): the *Top* field names its type: click it to choose
  *Top*, *Cut-off* (rows under a share of the total go to others) or *Cumulative* (the largest rows until a share).
- **Process contribution**: a click on a bar or a row chooses it in both (the others fade, the row is shown).
- **Flow contribution**: its own *Substance / Compartment / Subcompartment* buttons; rows no longer coloured by rules.
- The chart legend no longer thins the bars; the Methods list fills the pane; the arrows of the folds are bigger and as
  strong as their header; a tooltip starts under the start of its header.
- **Projects**: the (i) of a form (add a database, rename, copy…) is next to its title, not floating under the fields.
- **Compare**: the *Activity* breakdown is *Each content*: the own emissions of each product and each of its inputs
  with their supply chain, the first tier only (it used to list every process of the supply chain by its own emissions).
- **Export**: one icon in each panel: the chart as a PNG (legend included) and the table as a CSV file; the chart's
  own toolbox is gone. The several-indicator chart has the legend of the single one, every key shown.
- **Process contribution**: a click on a row opens the elementary flows its contribution is made of.
- Rules tooltip: "Group processes by your own criteria, beyond how individual flow or process contribute."
- **Settings** (a palette icon in the status bar): the colours of the rules, a palette and a colour picked per rule, kept
  with the rule sets of the workspace, the same in every tab, chart and comparison (they were a setting of each tab's
  view, and Compare did not follow a change). The palette left the Rules panel.
- The filters of the lists (*Top*, *Cut-off*, *Cumulative*) are applied by the server as the cut-off of the tree: the
  shares are of all the rows, and a single row under the cut-off is shown as itself. The API's list endpoints take a
  `cut` (`{mode, value}`) instead of `limit`.
- Groups and bars take the colour of their rule, not of a rule found in their name (a rule named "Transport: road" was
  coloured as "Transport").
- The comparison of the tabs' trees groups by product as each tab does (it took the preference of the last tab).
- The analyses check what they are asked for: a negative process index (it was an activity from the end) or an
  unknown attribution rule (it was taken as first match) is refused.
- Removed: rules that merge their groups (no control made them any more), `/api/lookup`, `/api/direct` and
  `/api/brightway/dataset/delete` (datasets are deleted through the staged changes), and code nothing used.
- Chart axes drop labels that would overlap.
- README: use the latest release for a stable version; screenshots and wording follow the current interface.

## 1.3.0 - 2026-11-02

A process and its pop-up are one thing, the options sit in the side panel, and the rules and methods can be tuned.

- **Compare**: the number of bars (*Top*) is a field you type in, as in View mode.
- **View options**: headers *Group by* (rules, product, substance, compartment) and *Organize* (split by type,
  hide others), with one-word buttons.
- **Projects**: the last one opened first, its databases folded (a click shows them).
- **Processes panel**: drag the processes between windows, to a new window, or before another; close a window from
  its header. Drag a process from any row (explorer, panels, pop-ups) onto a window, a tab list or the panel to
  open it in a new tab. Closing a tab or a window can be undone (a notice, and *Reopen what I closed*).
- **Edit mode**: the pop-up no longer renames a process; the explanations moved into tooltips (*Stage*, *Products*,
  *Edit mode*) and the *used by* text is gone.
- **Attribution** (first match by default) is one choice for *Rules contributions* and Compare.
- **Compare**: the breakdown is *Rules*, *Flows* or *Processes* (the rows of each tab's *Current view*, or each
  process's *Activity content*), and the scale has its own header.
- **Rules panel**: its sections fold (rule set, quick groups, new rule), and a rule has an icon to edit it.
- **Rules panel**: *Active rules* first, then the attribution (a picture of *Direct* and *First match*
  side by side opens from its (i)), the rule set, quick groups and a new rule; a new rule is a named group
  from a query, applied everywhere.
- **Compare**: no method and rules header; the difference panel has no zoom option (the axis zooms by itself).
- **Charts**: the axes use the numbers' rule of the tree (scientific from 10 000 and below 0.001).
- **Side panel**: a first panel, *Custom view*, holds the view options (they left the pane above the status
  bar) and the chart of the tree's rows; *Process contribution* charts what its table lists; the process and flow
  panels have a **Top** field.
- **Method names**: *Name in results* has a *category* part and a *Custom* format (`{family} {category} {indicator}
  {unit}`, as the custom process names); the name applies to the titles, files, and the several-methods chart and matrix.
- **Defaults**: a first start shows a list with no cut-off, nothing grouped, full names, no colours and the comments;
  climate change is the main method, its family shown together, with five default rules (*Default settings* in the
  save menu brings them back). Loading a view file applies its settings, rules and methods.
- **Custom view**: one line per setting, folded when the chart needs the room, a save icon; no *Collapse* button.
- **Rules panel**: the *Attribution rule* at the top; *Active rules* folds; Esc leaves a change; right-click a rule to
  change it; a rule that exists comes as a copy (*transport 2*); the palette is *Custom* once a colour is picked, and
  *Add palette…* makes your own.
- **Flow contribution** follows *Group by* (*Substance*, *Compartment*, new *Subcompartment*).
- **Compare**: one breakdown switch (*None*, *Rules*, *Flows*, *Custom view*, *Activity*); the answers of the
  calculations are kept, so a panel opened again, or the Custom view breakdown of what a tab shows, does not calculate again.
- Shorter hover texts on the settings; the tree's header is *Supply chain* and its status line gives the unit only;
  the Projects options are an icon.
- **Rule colours**: a palette to choose (*Colours* in the Rules panel); quick groups in use are filled with their colour.
- **Processes panel**: *Open history* at the top of the list replaces *Reopen what I closed*: pick any closed tab or window.
- **Tabs and pop-ups are one**: the first line of a tab shows the panels of the pop-up (Process, Used by, Alternatives,
  Description, Metadata), the tree being the first.
- **Method names**: *Name in results* (Methods panel) sets how a method appears: family, indicator, unit, and the unit
  with symbols (CO₂ eq, m³).
- **Compare**: the panels are *Compare contributions*, *Cascade* and *Multi indicator matrix*; the breakdown of
  *Compare contributions* can be *None* (one bar of the total for each tab).
- Explanations are tooltips, not text on the page; one caret for every list or section that folds;
  the actions of a row never cover its name, and a label never runs into its buttons.
- Shorter descriptions in the app's own words.

- **Projects** (it was *Load database*): one list of projects and their databases. A database has **Open** and an
  **Options** menu: close, lock, rename, add a database, remove; a project has *Add database* and *Delete project*.
- New: **rename a database**, and **add a database from another project** (or a copy of one of the same project).

- **Pop-up**: its explorer is the plain tree, with no options; the actions (use in this tab, open in new tab) and
  *Pin* are in a **⋯** menu at the top right; *Used by* and *Alternatives* lose their headers and texts, *Used by*
  keeps one column, and their rows open with Space or a right-click.
- **Processes panel**: no amounts and no text (tooltips instead); a right-click opens the pop-up of a process.
- **Process contribution**: *Single indicator* and *Multi indicator*, and under the chart the whole list of direct
  contributions of the processes. The Methods panel legend says what the round and the square mark are, and
  the methods show their category and, in grey, their indicator.
- **View options**: the buttons are in groups (*Groups*, *Names*, *Colours*), *Group colours* is *Rules colours*,
  and *Group by substance* and *Group by compartment* replace the quick groups of the Rules panel. The colour
  bar of a row names its flow type on hover.
- A side pane that opens takes the focus; ← and → switch its panel. Buttons with a shortcut show it in their
  tooltip, and View, Compare and Edit underline its letter on hover.

- Fixed: *Hide others* left the rows of an expanded others row on screen (list, tree and Sankey).
- Fixed: a selection kept rows that were no longer shown (hidden, collapsed, grouped away), so the selection bar and
  the totals counted them.
- Fixed: a rule added, or rows grouped, while *Group by rules* was off showed nothing; it is switched on.

## 1.2.0 - 2026-11-01

- The *Groups* panel is now *Rules*, and *Group contributions* is *Rules contributions*.
- A *Group by rules* switch in the view options turns the grouping of the tree by the rules on or off, without
  touching the rules.
- Fixed: in 1.1.0 the Exchanges panel of a process pop-up stayed empty and the pop-up could not be closed
  (the explorer inside it had no impact method). 1.1.0 should be skipped.

## 1.1.0 - 2026-10-30

A new layout, and a much faster start.

- **Left panel**: *Processes* (the processes open, grouped by window, with their amount, a close button, and
  what to compare), *Methods* and *Groups*. The impact methods and the group rules are chosen once and shared by
  all tabs, instead of per tab and per panel; the group rules are built there, in named rule sets.
- **Status bar**: the view options (a pane of the tab in focus, also with the key `v`) and the shortcuts moved
  from the top bar; Ctrl/⌘ + ← and → hide or show the left and the right panel.
- **Search** is a filter: what is typed fills a first *activity name contains* filter, to which others are added.
- **Compare mode** takes its processes, baseline, methods and rules from the left panel.
- The tool speaks of **processes**, no longer of functional units.
- **Faster start**: the cumulative impacts of every process (what took about 10 s at each start on ecoinvent) are
  kept next to the model files and read back in a fraction of a second; they are computed in the background the
  first time. The first start after updating still takes as long as before.

## 1.0.0 - 2026-10-30

First stable release.

- Explore process trees as a list, a tree or a Sankey diagram, with cut-off, reverse "Used by" tree and
  alternative suppliers.
- Contribution analysis by process, by flow and by group, with grouping rules (reorder by drag and drop,
  colours, flow groups) and merging of processes into abstract processes.
- Compare several processes: contribution by group, difference waterfall, impact categories heat map.
- Edit mode: copy, edit and delete processes, replace sources, adapter files.
- Manage Brightway 2.5 projects and databases: ecoSpold2, SimaPro CSV, ecoinvent (with your account),
  Agribalyse, the Brightway repository (BAFU).
- One launcher, `lca_explorer.cmd`, that sets up conda and the environment on the first run.
