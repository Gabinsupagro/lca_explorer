# Glossary

The names to use for what the user sees and for the objects behind it, in the page, the code, these docs, and when
we talk about the app. When a request uses another word for one of these things, the word here is the one to use
(and Claude says so). Words that are no longer used are listed in each section under *Retired*, with the word that
replaces them.

Status (2026-11-28): the names are decided, and the page and the code use them ([Renames](#5-renames)). The objects
of [Unification](#2-unification) are being made one each.

1. [Front end](#1-front-end): the concepts of the page, fewer than before.
2. [Unification](#2-unification): objects that are alike but built apart, and the one object each should become.
3. [LCA objects](#3-lca-objects)
4. [Data engineering objects](#4-data-engineering-objects)
5. [Renames](#5-renames)
6. [Decided questions](#6-decided-questions)

---

## 1. Front end

Twenty concepts, in six groups. Everything on the page is one of them.

### 1.1 Page

| Term | What it is |
|---|---|
| **Top bar** | The strip at the top: the title, the database selector, *Projects*, the search, the mode switch. |
| **Status bar** | The strip at the bottom: the **focus field** (the focused window: *Process · name*, *Flow · name*, *Model · name*), the active impact model, the rule set; the Settings, Shortcuts and Source icons. |
| **Sidebar** | A region at the edge of the page that you show, hide and resize. The **left sidebar** has the panels *Tabs*, *Methods* and *Rules*: what the whole workspace shares. The **right sidebar** shows in Edit mode only: the process in focus, the staged changes, *Apply and rebuild*. |
| **Workspace** | The space between the sidebars. It is cut into panes by splits. |
| **Pane** | A part of the workspace with a **tab bar** and its docked windows. A **split** puts panes side by side or one above the other; the **divider** between them is dragged. |

### 1.2 Windows

| Term | What it is |
|---|---|
| **Window** | What shows one object: a process, a flow, an impact model, an exchange. A window is **floating** (over the page: moved by its header, resized by its edges, pinned, closed) or **docked** (in a pane). Dragging a floating window onto a tab bar or a pane's edge docks it. |
| **Tab** | A docked window, by its handle in the pane's tab bar: dragged to reorder or to move it to another pane, × to close. |
| **Object window** | A window of one object: **process window**, **flow window**, **impact model window** (short: *model window*), **exchange window**. The kind gives its colour (green, blue, amber). |
| **Tool window** | A floating window that shows settings or a part of a row, not an object: **view options**, **members** (of an others, group or merged row). It does not dock. |
| **Focused window** | The window the keys act on: the active tab of the pane used last, or the floating window that has the focus. It is framed in its kind's colour, and named in the focus field. |
| **Pinned** | A floating window that stays open when another opens or when you click elsewhere. Only one unpinned floating window is open at a time. |
| **Window history** | The objects opened one from another in the same window (process → flow → model …). ← goes back. |
| **Window header** | A window's title lines: its kind mark, its name, its subtitle, and its icons (pin, ←, ⋯, ×). |

### 1.3 Inside a window or a sidebar

| Term | What it is |
|---|---|
| **Panel** | One named section of a window or of a sidebar. The **panel bar** switches between them; when it is too narrow it shows icons. |
| **Sub-panel** | A section of a panel, with its own panel bar (the sub-panels of *Impacts*). |
| **Panels of a process window** | *Explore* (the tree), *Exchanges*, *Impacts*, *Used by* / *Treats*, *Alternatives*, *Information*. *Impacts* has the sub-panels *Multi indicator*, *By process*, *By flow*, *Uncharacterised*, *By rule*; a floating process window has no tree, so its *Impacts* has *Multi indicator* only. |
| **Panels of a flow window** | *Factors*, *Emitted by* / *Taken by*, *Same substance*, *Information*. |
| **Impact model window** | One list: the flows of the model, their factors and emitters, then the section *Unlinked flows*. |

### 1.4 Content

| Term | What it is |
|---|---|
| **List** | Rows under column headers, the same everywhere: a **filter box** above it (more than 8 rows), headers that sort (click) and filter (right-click), numbers at the right with their unit, shares as gauges, sections, an empty state, *Show all*. |
| **Row** | One line of a list or of the tree. Its gestures are the same everywhere: click selects; right-click or Space opens its window; double-click or Enter uses it in the tab; Ctrl/⌘ + double-click or Ctrl/⌘ + Enter opens it in a new tab. Kinds: **process row**, **direct emissions row**, **flow row**, **group row**, **merged row**, **others row**, **heading**. |
| **Section** | A part of a list or a panel that folds: a header bar, its title, then a chevron (down: open), its count while folded, its content in a box joined to the bar. In a list, its header is a row for ↑/↓, → unfolds, ← folds. |
| **Mark** | The box at the left of a row that chooses it. **Tick**: on or off, and on a section header ticks all its rows (partly ticked: –). **Cycle**: off → ✓ → ★ → off (the impact models: ✓ shown together, ★ main; the compared tabs: ✓ compared, ★ baseline). |
| **Tree** | The product system of a tab's process, unfolded from it. Its **displays** are **List** (indented rows), **Graph** (the tree drawn as a graph) and **Sankey**. |
| **Chart** | A chart with its export menu (PNG, CSV). |

### 1.5 Overlays and feedback

| Term | What it is |
|---|---|
| **Dialog** | A window that blocks the page until it is closed (Esc, ×, a click beside it): *Projects*, *Storage*, *Settings*, *Shortcuts*, the process form, the attribution help. |
| **Menu** | A list of actions that opens from a button (▾, ⋯) or a right-click. |
| **Popover** | A small box anchored to a control that explains it or lists its values: the **(i)**, the values of a search field. A **tooltip** is the browser's own hint on hover. |
| **Notice** | A message with an action (*Undo*) that goes away by itself: at the bottom of the page (a tab or a pane closed), or above the tree (a cut-off change, *Reset view*). |

### 1.6 Controls and modes

| Term | What it is |
|---|---|
| **Search** | The box of the top bar, with its filters below it: finds a process to show in the tab in focus (Enter) or in a new tab (Ctrl/⌘ + Enter). A **picker** is a search that adds a process or a flow to a form. A filter box (above a list) only narrows the list. |
| **View options** | The settings of one process tab: *Display*, *Cut-off*, *Organise by*, *Group by*, *Color by*, *Rows*. A tool window, opened from the sliders icon of the tab in the *Tabs* panel, or with v. |
| **Chip** | A small tag next to a name: a location, a path, the *merge* action of a group. The **kind mark** is the icon of a window's kind (a drop for flows, the model mark). |
| **Mode** | *View* (explore), *Compare* (the compared tabs side by side: *Compare contributions*, *Cascade*, *Multi indicator matrix*, split *By rule*, *By tree* or *By flow*), *Edit* (stage changes, apply them, rebuild). The **mode switch** is at the right of the top bar. |

### Retired front-end words

| Retired | Use instead | Why |
|---|---|---|
| card, process card, docked card | window, process window, docked window | A card was the content of a window; there is no need for two words. |
| focused card | focused window; *focus field* for its name in the status bar | |
| pop-up, popup | floating window; or dialog, menu, popover | *Pop-up* named four things. |
| window (for a pane), window frame, *a new window* | pane | *Window* now means a floating or docked window. |
| anchored window | docked window | One word for it. |
| left panel, side panel, right panel, edit panel, lens | left sidebar, right sidebar | *Panel* is a section of a window or sidebar only. |
| tab (for a panel), tabs of a panel | panel, panel bar | *Tab* is a docked window only. |
| *Processes* panel | *Tabs* panel | It lists the tabs of every pane, flow and model tabs included. |
| Tree (display), tree view, tree graph | Graph | *Tree* is the object; its displays are List, Graph, Sankey. |
| Contribution (panel) | Impacts | |
| Characterisation (sub-panel, process panel) | Multi indicator | |
| Characterisation (flow panel) | Factors | It lists the flow's characterisation factors. |
| Metadata (flow panel) | Information | As the process window's. |
| Process, Flow, Rules (sub-panels); Rules, Flows (Compare's split) | By process, By flow, By rule | The same choice, named the same in both places. |
| toast | notice | One object, two places. |
| fold, fold caret | section | |
| share bar | share gauge | A *bar* is a strip of controls. |
| others pop-up, bundle pop-up | members (tool window) | |
| *Method* (status bar field), active method, main method | active impact model, main model | What is chosen is an impact model (see 3.2). |

---

## 2. Unification

Objects that the page should show as one, but that are built by separate code today. Each target is one of the
concepts of section 1.

### U1. The impact model list (*Methods* panel) is not a list

**Why it does not follow the section rules.** The *Methods* panel is `MethodTree` (2026-10-30). The one list
component, `ListView`, got its sections on 2026-11-27, and the one look for sections on 2026-11-28. That pass
restyled the arrow of the method families (`.fold-caret`) but did not move the panel onto the list. So it differs:

- the family header is a caret **before** a checkbox and the title, with no bar and no box, and its count *n/m* is
  always shown (the rule: a bar, the title then the chevron, the count only while folded, the content in a box);
- the rows take no keys (↑/↓, → / ← on a family) and do not follow the row gestures: a click on the name **steps
  the mark** instead of selecting the row, a double-click does nothing, and the model window opens from a list icon
  of its own (`model-open`) as well as from a right-click;
- the filter is its own box (`.method-filter`), not the list's filter box, and there are no columns (unit) or sorting;
- the family's tick (a checkbox, partly ticked) and the row's mark (✓ / ★ cycle) exist only here.

The same code is copied into `MethodPicker` (the impact models chosen at a build, in *Projects* and the methods
library), with checkboxes instead of the cycle, and the impact models are chosen a third way in `MethodSelect` (a
native list grouped by family, *Compare with*).

**Target.** The impact model list is a **list** whose sections are the impact methods and whose rows are the impact
models, with a **mark** column: the cycle in the *Methods* panel, the tick in the build's picker. That needs two
things the list does not have yet: a mark column, and a tick on a section header. Then the rows take the row
gestures (right-click: the model window; double-click: make it the main model), the list icon goes, and
`MethodTree` and `MethodPicker` are removed.

### U2. Sections

Four kinds today: `Fold` (in panels), the sections of `ListView`, the bare `.fold-caret` buttons placed before
the title (impact method families, the projects of *Projects*, the methods library), and the hand-made toggle of
*Unlinked flows* (`.model-unlinked`). Target: one **section**. The projects table and the methods library become
sections; the families come with U1.

### U3. Lists

`ListView` is the list. Built apart: `CoverageTable`, `ContributionList`, the *Tabs* panel (rows `.tab-row`),
the rules of the *Rules* panel (`GroupPanel`), the projects table of *Projects*, the storage table
(`.storage-table`), the impact model lists (U1). Target: one **list**; a list that has no rows of objects (storage)
keeps the look, filter and sorting without the row gestures.

### U4. Windows

Floating object windows use `FloatingWindow` (move, resize, pin, ←, dock). The members of an others, group or merged
row (`OthersWindow`, `MembersWindow`) use only `WindowFrame`: no move, no pin. Docked windows are three components:
the process tab (`ObjectWindow` with the tree), `FlowTab`, and `ModelTab`, which draws the model with its own frame
(`.model-window-body`) and empty keys. Target: one **window** frame, floating or docked, for every kind; the members
become a tool window.

### U5. Panel bars

Five bars: the process window's (`.panel-bar` in `ProcessWindow`, icons when narrow), `FlowPanelBar` (flow window), `.sub-panel-bar`
(sub-panels of *Impacts*), the left sidebar's bar, Compare's bar. Target: one **panel bar**, with icons when narrow
everywhere.

### U6. Marks

`.method-mark` and `CompareMark` share the cycle; the build's picker, the family header, the others members and the
tree's selection use checkboxes. Target: one **mark**, *tick* or *cycle*.

### U7. Menus

`MenuButton` is the menu. Built apart: `SaveMenu`, `ColumnMenu`, `SetMenu`, `PaletteSwitch` (a section used as a
menu), and native lists (`MethodSelect`, `DatabaseSelect`, `ProjectSelect`). Target: one **menu**; a native list
stays only inside forms.

### U8. Dialogs

`Modal` is the dialog. Built apart: the attribution help (its own backdrop), the process form (`DatasetForm`), and
*Projects* (`ProjectsDialog`, which is also the welcome page). Target: one **dialog**; the welcome page shows the
*Projects* dialog's content.

### U9. Notices and states

`.toast` (bottom of the page), `.notice` (above the tree), `.error-inline` and `.arriving` (top bar), `PanelsFollow`
(a muted line), `.empty` and `Waiting`. Target: **notice** (with an action, goes away), **status** (busy or failed,
in the top bar), **empty state** (inside a list or panel).

### U10. Searches

The search of the top bar (`ProcessSearch`), the pickers (`NodePicker`), the flow search of the coverage lists
(`FlowSearch`), the list's filter box, the method filter (U1). Target: **search** (finds something to open),
**picker** (finds something to add), **filter box** (narrows a list). `FlowSearch` is a filter box.

### U11. Headers

`.info-head`, `.flow-tab-head`, `.model-tab-head`, `.pane-head`, `.dialog-head`, `.details-head`, `.method-head`,
`.column-menu-head`, `.fold-head`. Target: **window header**, **dialog header**, **section header**.

### U12. Exports

`ExportMenu` (PNG, CSV), the tree's own export (`TreeExport`), and the CSV buttons of Compare mode. Target: one
**export menu** on every chart and list.

---

## 3. LCA objects

### 3.1 The system

| Term | What it is | Notes |
|---|---|---|
| **Process** | A unit process: one dataset that turns inputs into a reference product and emissions; a column of `A`. | Brightway and ecoinvent say *activity*; the app says *process* everywhere, and *activity* only for their own fields (`activity_type`). |
| **Product** (**reference product**) | What a process delivers, in its unit; a row of `A`. The tree's nodes and the rows of `G` are products. | |
| **Co-product** | One more product of a multi-output process; it has an allocation % in the process form. | The matrices are single-output. |
| **Link** | An entry of `A` between two processes: the amount of a product one process takes from another. A link is material supply, a waste treatment, an avoided product (substitution), or, in consequential models, any other mechanism that makes one process respond to another. | Group rules on *exchange* fields match links. |
| **Exchange** | One amount recorded in one dataset, per unit of the process: an input, an avoided product, a waste to treatment, a resource, an emission, with its comment, uncertainty, pedigree and formula. Kinds: technosphere, avoided, waste, resource, emission. | A link sums the exchanges of one input. |
| **Product system** | Everything a product draws on through links, as far as they go. The tree unfolds it from a tab's process. | ISO 14040 word. **Supply chain** is kept for its material links only (O2). |
| **Elementary flow** (**flow**) | A substance exchanged with nature: a node of the biosphere database, a row of `B`. It has a name, a compartment and a unit, no quantity. **Resource**: taken from nature; **emission**: given to it. | |
| **Compartment** | Where a flow goes or comes from, as a path of one or more levels: *air*, *air / urban air close to ground*, *soil / agricultural*. The first level is the **compartment**, the next ones the **subcompartment**. | Brightway stores it in `categories`, a tuple: nested, and the same word Brightway and ISO use for impact categories. The app never says *category* for it. |
| **Substance** | The name of a flow across its compartments (*Same substance*, *By flow* in Compare). | |
| **Inventory flow** | A flow in a product system (the entries of `B·s`): a flow opened from a process tab, whose *Emitted by* adds up that product system. | Not an object of its own. |
| **Location** | The geography of a process (*FR*, *RER*, *GLO*). | |
| **Activity type** | The kind of an ecoinvent process (market, transformation…). | An ecoinvent field: kept. |
| **ISIC**, **CPC** | The classifications of a process and of a product. | |
| **System model** | How a database allocates and links: *cut-off*, *APOS*, *consequential*. | Never shortened to *cut-off*, which is the display cut-off (3.4). |
| **Waste treatment** | A process whose product has a negative amount (−1 kg treated); shown as an amount treated. | |
| **Market** | An ecoinvent process that mixes the suppliers of a product (*market for …*). | |

### 3.2 Impact assessment

| Term | What it is | Notes |
|---|---|---|
| **Impact method** (**method**) | A pack of impact models released together: *EF v3.1*, *ReCiPe 2016*. The sections of the *Methods* panel. | |
| **Impact model** (**model**) | One indicator of an impact method, with its unit and its characterisation factors: *EF v3.1 · climate change · GWP100*. One column of `G`. Chosen in the *Methods* panel (★ main, ✓ shown together); opened in an impact model window. | Brightway: a `Method` (a tuple of names). ISO 14044 and Activity Browser: an *impact category*. The data layer and the API keep Brightway's `method` for it (section 5). |
| **Main model** (**active impact model**) | The impact model of the scores shown (★): the tree, the charts, the comparison. | |
| **Models shown together** | The impact models ticked ✓: the columns of *Multi indicator* and of the *Multi indicator matrix*. | |
| **Characterisation factor** (**factor**) | The impact of one unit of a flow in one impact model. | |
| **Coverage** | For an impact model, its factors on flows of the database, and its unlinked flows. | |
| **Unlinked flows** | The flows an impact model has a factor for but that no process of the database exchanges: their factors are dropped without a word. | Different from an *unlinked exchange* (4.2). |
| **Uncharacterised flows** | The flows of an inventory that the impact model has no factor for. | |
| **Library model** | An impact model of the methods library (4.4). | |
| **Name display** | Which parts of the name are shown, for impact models and processes, everywhere. | |

### 3.3 Results

| Term | What it is |
|---|---|
| **Root** | A tab's process and its amount (1 unit of its product), the top of the tree. |
| **Score** (**total**) | The impact of the root, in one impact model. |
| **Impact** | The part of the score a row carries (its cumulative impact). |
| **Direct impact** | The impact of a process's own emissions per unit of operation (`U`). |
| **Cumulative impact** | The impact of one unit of a product, its whole product system included (`G`). |
| **Share** | A row's impact over the score, as a % and a gauge. |
| **Tree** | The product system of the root, unfolded on demand. A node is a path of products from the root; children plus direct emissions add up to the parent exactly. |
| **Frontier** | The rows shown, the tree cut where it is folded: a complete split of the score. The charts draw it. |
| **Contribution** | What makes a score: by process, by flow, by rule (the sub-panels of *Impacts*). |
| **Main path** | The path from the root to a product that carries the most impact (*Go to in tree*). |

### 3.4 Shaping the tree

| Term | What it is |
|---|---|
| **Cut-off** | The share under which siblings go into the others row, % of the total or of the parent. A display setting. |
| **Others** | The row of the siblings not shown on their own: below the cut-off, or **moved** there by hand. **Pin** shows a row below the cut-off. One concept: the code's *rest* is the others row (R2). |
| **Rule** | A group rule: a **named group** (a name and a condition) or a **group by** (a field). A **process rule** or a **flow rule**; it can test the link (an **exchange group**), and be disabled. |
| **Rule set** | A named list of rules, shared by every tab. The *Rules* panel edits the current one. |
| **Tree grouping** | Rules applied to the siblings of the tree: rows bundled, numbers unchanged. |
| **Rule contribution** | Rules applied to the whole product system: what each group weighs anywhere in it (*By rule* in *Impacts* and in Compare). Called *global grouping* in `grouping.md`. |
| **Attribution** | How a rule contribution splits the score between nested groups: **first match** (the whole product system below the first match) or **own emissions**. |
| **Merge** | Combines sibling processes into one process whose inventory is the union of theirs. |
| **Organise by** | Headings over the siblings, without grouping them. |
| **Substitution** | A product of the tree replaced by another (*use instead*, from *Alternatives*), in the tab only. |
| **Alternatives**, **Used by** / **Treats**, **Emitted by** / **Taken by** | Other processes of the same product; the processes that use the product (or whose waste it treats); the processes that emit the flow (or take the resource). |

### Retired LCA words

| Retired | Use instead |
|---|---|
| activity | process (except Brightway's and ecoinvent's fields) |
| method (for one indicator), category, impact category (in the app) | impact model |
| method family, LCIA method | impact method |
| categories (of a flow) | compartment |
| cut-off (for ecoinvent's) | system model |
| unlinked factors, factors on flows not in the model | unlinked flows |
| rest | others |
| functional unit (for the search) | search; *root* for the tab's process and amount |
| supply chain (for the whole tree) | product system |
| edge (of `A`) | link |

---

## 4. Data engineering objects

### 4.1 Brightway

| Term | What it is |
|---|---|
| **Brightway data folder** | The folder of the Brightway projects (`BRIGHTWAY2_DIR`, else Brightway's default). |
| **Project** | A Brightway project: its databases, its elementary flows and its impact methods. Managed in *Projects*. |
| **Database** | One collection of datasets of a project (ecoinvent, Agribalyse, a foreground database): what the app opens. **Foreground** (the user's, small) and **background** (the one it uses, ecoinvent). |
| **Biosphere database** | The database of the elementary flows; it has no processes. |
| **Dataset** | The full record of one process: its exchanges, documentation and products. |
| **Key** | The identity of a node: `(database, code)`. |
| **Lock** | A database marked read-only in *Projects* (`data/locks.json`). |

### 4.2 Import

| Term | What it is |
|---|---|
| **Import** | Writing a source into a project: an ecoinvent release (with credentials), ecoSpold2 files, a SimaPro CSV (Agribalyse), a project archive (restore). |
| **Linking** | Matching the exchanges of an imported database to the products and flows of the project. |
| **Unlinked exchange** | An exchange that linking did not match; listed in a report. |
| **Adapter file** (**migration**) | A table of renames applied while linking. |
| **Remote project** | A ready-made project downloaded into the data folder. |

### 4.3 Build and cache

| Term | What it is |
|---|---|
| **Build** | Reading a database and every database it uses into matrices, and solving `G`, in a process of its own. |
| **Built database** | What a build makes: `A`, `B`, the factors and the metadata (`BuiltDatabase`). It does not depend on Brightway. |
| **Rebuild**, **outdated** | A database changed since its build has to be built again (*Rebuild required*). The **methods stamp** of a project marks its databases outdated when its impact methods change. |
| **Project cache** | The cache of one project, made of **segments**: the matrices and `G` rows of one database, or of databases that use each other. Opening a database joins its segment with those it uses. |
| **Database graph** | Which database uses which, read from the exchanges. |
| **`A`, `B`, `CF`, `U`, `G`, `s`** | Technosphere matrix (links), biosphere matrix, factors, direct impacts (`CF·B`), cumulative impacts per unit of product (`(Aᵀ)⁻¹Uᵀ`), supply vector. |
| **Reading exchanges** | The end of a build, which reads comments, uncertainty and pedigree; a database opens before it ends. |
| **Storage** | The disk the caches and projects take, and the dialog that clears it. |

### 4.4 App data

| Term | What it is |
|---|---|
| **App data folder** | `data/`: the catalog (`catalog.json`), `cache/`, `uploads/`, `methods/`, `locks.json`. |
| **Catalog** | The list of built databases the app knows. |
| **Methods library** | Impact methods of the user's own, one JSON file per impact model in `data/methods/`, chosen at a build next to the project's. A library model has a **source** and **former names**; the **matcher** finds its flows in a project. |
| **Staged change** | An edit collected in Edit mode, not yet written. **Apply** writes the staged changes in one transaction, then rebuilds. A **draft** is a new process kept in the browser until it is staged. |
| **View state** | What a tab sends with each request: its root, expanded nodes, rules, merges, cut-off, pins. The server keeps no state. A **saved view** is a view state in a file. |
| **Settings** | Preferences kept in the browser (colours, widths, sidebars). *Default settings* resets them. |

---

## 5. Renames

**Done (2026-11-28).** The page text, the front-end names and the back-end names that are the app's own follow this
glossary:

| Concept | Names now |
|---|---|
| Windows | `FloatingWindow`, `WindowFrame`, `ObjectWindow`, `ProcessWindow`, `FlowWindow`, `ModelWindow`, `ModelView`, `FlowExchangeWindow`, `OthersWindow`, `MembersWindow`, `ViewOptionsWindow`, `useWindowStack`, `windowKeys`; classes `.process-window`, `.flow-window`, `.model-window`, `.others-window`, `.view-options-window`, `.window-dock`, `.window-resize`, `.window-focus` |
| Focus | `FocusField`, `focusLabel`, `.focus-field` |
| Panes | `.pane-group`, `.pane-head`, `.pane-new`; `paneApi` (what the *Tabs* panel is given of the panes) |
| Sidebars | `LeftSidebar`, `EditSidebar`, `TabsPanel`, `SidebarIcon`; `rightOpen`, `rightWidth`, `rightWidthFor`; classes `.left-sidebar`, `.right-sidebar`, `.sidebar-resizer`, `.sidebar-reopen`, `.sidebar-menu`, `.edit-sidebar`, `.tab-row` |
| What the left sidebar chooses for every tab | `picks`, `setPicks`, `picksApi`, `PicksContext` (it was `lens`) |
| Panels | `IMPACTS_PANELS`, `ImpactsPanels`, `FlowPanelBar`, `flowPanelsOf`, `.panel-bar`, `.sub-panel-bar`, `.impacts-panel`, `.multi-indicator` |
| Lists, menus, popovers, dialogs | `ListView` (`.list-view`), `MenuButton` (`.menu-button`), `Popover`, `ProjectsDialog`, `projectsOpen`, `.dialog`, `.dialog-head` |
| Others | `ProcessSearch`, `TabTree`, `GraphDisplay`, `ShareGauge` (`.share-gauge`), `UnlinkedFlows`, `ModelIcon`, `.kind-mark.model` |
| Back end | `BuiltDatabase`, `create_server`, `unlinked_flows`, `model_flows`, `ModelRequest`, `StagedRequest`, row kind `"others"`, `/api/brightway/staged`, `data/staged/`, `data/catalog.json` |

**Kept on purpose.**

- **Brightway's words in the data layer and the JSON API**: `methods` (the impact models of a built database,
  `info.methods`, `Method`), `activities`, `categories` (compartments), `/api/activity/…`. They are read from and
  written to Brightway under those names; the page shows them with the glossary's words.
- **What is already on disk or in the browser**: the browser storage keys (`….lens`, `sideOpen`, `sideWidth`), the
  saved views, the cache files (`unlinked.pkl`…). A `data/models.json` is copied to `data/catalog.json`, and a staged
  change in `data/pending/` to `data/staged/`, when the app first reads them (the former files stay, for older versions).

**Left to the unification (section 2).** Local variable names inside the code that U1–U12 rewrite (`card`, `popup`,
`side-<id>` slots), and the prose of `ui.md`, which still tells the history in the former words.

---

## 6. Decided questions

**O1. A built database** (decided 2026-11-28). *Model* is the impact model. What a build makes is a **built
database**: the page says *database* (*Opening the database…*, *the database has to be built again*), the code
`BuiltDatabase`, and its list is `data/catalog.json`.

**O2. Product system and link** (decided 2026-11-28). **Product system** for what the tree unfolds, **link** for an
entry of `A` whatever its mechanism (material supply, waste treatment, substitution, a consequential mechanism),
*supply chain* only for material supply links.
