# Glossary

The names to use for what the user sees and for the objects behind it, in the page, the code, these docs, and when
we talk about the app. When a request uses another word for one of these things, the word here is the one to use
(and Claude says so). Words that are no longer used are listed in each section under *Retired*, with the word that
replaces them.

Status (2026-12-01): the names are decided, the page and the code use them ([Renames](#5-renames)), and the objects
that were built apart are one component each ([Unification](#2-unification)).

1. [Front end](#1-front-end): the concepts of the page, fewer than before.
2. [Unification](#2-unification): the one component behind each concept, and what is left.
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
| **Title bar** | The thin strip across the top. At its left the app's name, **LCA Explorer** (its version in the tooltip and in Settings › *About*). In the middle, as VS Code's command center: **back** and **forward** (← →) through the **focus history**, the **closed tabs** (a clock: the tabs closed, the last first: bring one back) and the **search field**, which opens the search. With no project open, the name alone. |
| **Focus history** | The windows (tabs and floating windows) that had the focus, in order, and what each showed, which back and forward of the title bar go through; closed windows are dropped from it. ← of a window's header goes back in what that window showed. Not the **window history** of one floating window. |
| **Status bar** | The strip at the bottom. At its left: the **focus field** (the focused window: *Process · name*, *Flow · name*, *Model · name*, *Compare · name*), the active impact model, the default rule set. At its right: the notices of the project (*Rebuild required*, the staged changes, *Reading exchanges…*). With no project open, the *Settings* button. |
| **Sidebar** | A region at the edge of the page that you show, hide and resize. The **left sidebar** has the panels **Processes** (see 1.3), **Biosphere** (the search of the elementary flows), *Methods* (the search of the impact models, which are chosen there), *Rules* and *Changes* (what is staged). Its panel bar stands vertically at its left edge, as icons (as VS Code's activity bar): a click on an icon shows that panel, a click on the icon of the panel shown hides the panel, the bar staying. Its **foot**, at the bottom (as Obsidian's vault switcher), holds the **project selector** (the name of the project open; a click lists all the projects, to choose one, or **Browse projects…**: the *Projects* dialog) and the Settings icon; icons only while the panel is hidden. |
| **Workspace** | The space between the sidebars. It is cut into panes by splits. |
| **Pane** | A part of the workspace with a **tab bar** and its docked windows. A **split** puts panes side by side or one above the other (a tab dragged to a pane's edge); the **divider** between them is dragged. |

### 1.2 Windows

| Term | What it is |
|---|---|
| **Window** | What shows one object: a process, a flow, an impact model. A window is **floating** (over the panes: moved by its header, resized by its edges, closed) or **docked** (in a pane). A floating window is the workspace's, not a tab's: it stays when another tab is shown, and a floating process window has the same tree and panels as a tab. The **dock icon** of its header, or dragging it onto a tab bar or a pane's edge, docks it with its state. |
| **Tab** | A docked window, by its handle in the pane's tab bar (its **kind mark**, its name, ×; a long name is cut short, whole in the tooltip; a tab bar with more tabs than it holds scrolls): dragged to reorder, to another tab bar, or to a pane's edge (a new pane there); dropped anywhere else it **floats** (undocked: the same window, where it is dropped). × closes it. |
| **Object window** | A window of one object: **process window**, **flow window**, **impact model window** (short: *model window*), **compare window**. The kind gives its colour (green, blue, amber; compare: indigo). |
| **Compare window** | Processes, flows or impact models side by side (one kind per window), from its own **comparison list**. A compare window of flows (*Factors*, *Information*) or of impact models (factors and ratios to the baseline) opens by the compare icon of such a window (c). Of processes: opened empty by the **new comparison** icon under the panels in the left sidebar's panel bar, or by the **compare icon** beside the pencil of a process window (key c), its list then starting with the open process windows, that one as the baseline. It behaves as an object window (floats, docks, is kept with the workspace), has no tree and is not compared itself; several can be open. Its panels, under the list, are *Compare contributions*, *Cascade* and *Multi indicator matrix*, split *By rule*, *By flow*, *Explore* or *Each content*. |
| **Comparison list** | The processes (or flows, or impact models) of one compare window, apart from the open windows: added from the open process windows (*Open windows ▾*), by a search of all processes, or from the **alternatives** of one of its entries, and taken out with ×. Each **entry** keeps a process, its amount and its tree (what *Explore* compares): while the process window it came from is open it follows it, and closing that window changes nothing; an entry added by a search or from alternatives takes the default view. Its **cycle** mark: ✓ compared, ★ **baseline**; nothing is compared until two entries are ticked. |
| **Tool window** | A floating window that shows a part of a row, not an object: **members** (of an others, group or merged row). It belongs to the tree it acts on and does not dock. The view options are no tool window any more: they are the **view options strip**. |
| **Focused window** | The window the keys act on: the floating window pressed last, else the active tab of the pane used last. It is framed in its kind's colour, named in the focus field, and the *Rules* panel and the search act on it. |
| **Window history** | The objects opened one from another in the same floating window (process → flow → model …): a link inside a floating window replaces it in place, ← goes back. A link inside a tab opens a floating window. |
| **Window header** | A window's title lines: its kind mark, its name, its **header line**, and its icons (←, compare, the pencil, ⋯ when it has entries, the **dock icon** of a floating window that can dock, ×). A long name or header line is cut after three lines (whole in its tooltip). |
| **Header line** | The line under the name in a window header. Of a process window and a flow window, it is a part of the **name display** (*Name display…* in *Processes* and *Biosphere*, and *Settings*): any fields the database records, separated by ·, those left empty not shown; by default the activity type, reference product and unit of a process, and *Flow*, resource or emission, and unit of a flow. |

### 1.3 Inside a window or a sidebar

| Term | What it is |
|---|---|
| **Panel** | One named section of a window or of a sidebar. The **panel bar** switches between them; when it is too narrow it shows icons. |
| **Processes** (panel) | The panel of the left sidebar that lists all the processes of the project, by name, until words or filters narrow them: a panel search over the list, as *Biosphere* for the flows. It reads nothing itself: a process is read in the tab (*Explore*) or floating window opened from it. |
| **Sub-panel** | A section of a panel, with its own panel bar (the sub-panels of *Impacts*). |
| **Panels of a process window** | *Explore* (the tree), *Exchanges*, *Impacts*, *Used by* / *Treats*, *Alternatives*, *Information*. *Impacts* has the sub-panels *Multi indicator* (the total of each impact model shown, the unit in its name), *By process*, *By flow*, *By rule*, *Uncharacterised*; the same floating or docked. |
| **Panels of a flow window** | *Factors*, *Emitted by* / *Taken by*, *Same substance*, *Information*. |
| **Impact model window** | One list: the flows of the model, their factors and emitters, then the section *Unlinked flows*. |

### 1.4 Content

| Term | What it is |
|---|---|
| **List** | Rows under column headers, the same everywhere: a **filter box** above it (more than 8 rows) with its toolbar: **Filter** (**conditions** on the columns, in groups matching all, any or none), **Sort** (the sort keys), **Columns**, **Default ▾** (save what is shown as the list's **default**); headers that sort (click) and choose the **columns** shown (right-click: the columns menu, kept per list), their widths changed by dragging a header's edge (double-click: back), as in the tree and the result tables; numbers at the right with their unit, shares as gauges, sections, an empty state, *Show all*. |
| **Row** | One line of a list or of the tree. Its **(i)** (or i) opens its **exchange** under it (amount, comment, uncertainty, pedigree); Esc closes it. Its gestures are the same everywhere: click selects; right-click or Space opens its window; double-click or Enter uses it in the tab (it takes the place of what the tab shows, whatever its kind); Ctrl/⌘ + double-click or Ctrl/⌘ + Enter opens it in a new tab. In a panel of the left sidebar or a compare window, which show no such object, *use* opens it in a new tab. The rows of *Impacts* and of a members window take them too; the results of the search stay a picker (a click opens). A row of *Exchanges* in Edit mode: right-click or Space opens its window, double-click or Enter swaps it (⇄). Kinds: **process row**, **direct emissions row**, **flow row**, **group row**, **merged row**, **others row**, **heading**. |
| **Section** | A part of a list or a panel that folds: a header bar, its title, then a chevron (down: open), its count while folded, its content in a box joined to the bar. In a list, its header is a row for ↑/↓, → unfolds, ← folds. |
| **Mark** | The box at the left of a row that chooses it. **Tick**: on or off, and on a section header ticks all its rows (partly ticked: –). **Cycle**: off → ✓ → ★ → off (the impact models: ✓ shown together, ★ main; the processes of a compare window: ✓ compared, ★ baseline). |
| **Tree** | The product system of a tab's process, unfolded from it. Its **displays** are **List** (indented rows), **Graph** (the tree drawn as a graph) and **Sankey**. |
| **Chart** | A chart with its export menu (PNG, CSV). |

### 1.5 Overlays and feedback

| Term | What it is |
|---|---|
| **Dialog** | A window that blocks the page until it is closed (Esc, ×, a click beside it): *Projects*, *New process*, *Storage*, *Settings*, *Manage methods*, *Manage processes*, *Manage flows*, the attribution help. |
| **Menu** | A list of actions that opens from a button (▾, ⋯) or a right-click. |
| **Popover** | A small box anchored to a control that explains it or lists its values: the **(i)**, the values of a search field. A **tooltip** is the browser's own hint on hover. |
| **Step** | One change of a tab's tree (a merge, a group or rule, rows moved to others or pinned, a cut-off, a replaced input, a rename, a *Section by*, *Group by*, *Color by* or *Rows* choice of the view options, a rule set, a reset), named by what it did. The steps that group or cut rows apply **in their order**. A switch turned back **cancels** its step; another choice among exclusive ones (one grouping of the processes, one of the flows, one cut-off, one rule set) **takes its place**; so does a change that undoes a step (ungroup, unmerge, original name, regroup). Steps are those of one window; the process it shows is none (its **start**). Ctrl/⌘+Z undoes the last change. |
| **Steps panel** (breadcrumb) | At the right of the tree or below it: the process of the window (its start), then every step applied to its tree. A click goes back (or forward) to the tree right after one; those undone are **ahead** (greyed) until the next change. A step can be **moved** or **removed**, not edited. **Folded**, a column (a row, below) of the steps' icons, named by their tooltips, with the same gestures. Folded until there is a step. |
| **Group flows** | A switch of *Rows*. On, the elementary flows of a process are below one *direct emissions* row, before any step; off, they are rows beside its inputs, and the groupings and *others* apply to both. |
| **Notice** | A message with an action (*Undo*) that goes away by itself: at the bottom of the page (a tab or a pane closed), or above the tree (a cut-off change, *Reset view*). |

### 1.6 Controls

| Term | What it is |
|---|---|
| **Search** | The box over the page (Ctrl/⌘ + K, s, the search field of the title bar): finds processes, elementary flows and impact models of the project, all kinds or one, with the filters of that kind. Enter or a click opens a result in a new tab (an empty tab shown takes it), a right-click in a floating window. A result is named by the *Name display*, its tooltip saying what tells it apart. A **panel search** is the head of a panel of the left sidebar (*Processes*, *Biosphere*, *Methods*): a title with the **filter funnel** and **Name display…**, words, and filters (shown by the funnel, filtering nothing while hidden; the first condition on *contains*), the results in the panel, with the gestures of a **row**; the row selected shows all its text. The metadata of what is listed are columns chosen from the headers; the **sources** of a flow are three of them (*Used by* the databases that exchange it, its **biosphere database**, the impact methods it is **characterised by**), and filter fields. A **picker** is a search that adds a process or a flow to a form. A filter box (above a list) only narrows the list. |
| **View options** | The settings of one tree (a process tab, a floating process window): *Display*, *Cut-off*, *Section by*, *Group by*, *Color by*, *Rows*, and with the list its columns (*Columns ▾*, under *Display*). They are the **view options strip** at the top of *Explore*: one line of icons, one per section, a click showing that section's choices under it. v shows it. |
| **Chip** | A small tag next to a name: a kind, a path, the *merge* action of a group. A location or compartment is no chip: it is the grey **secondary** part of a name (see *Name display*). The **kind mark** is the icon of a window's kind (a works for processes, a drop for flows, the model mark, the scales of a compare window). |
| **Edit mode** | The own mode of a process, flow or impact model window, turned on by the **pencil** of its header (e). Its panels (of a process: *Exchanges* and *Information*) keep their rows and take fields, and it turns plum. It is the only mode: the page has none. |

### Retired front-end words

| Retired | Use instead | Why |
|---|---|---|
| card, process card, docked card | window, process window, docked window | A card was the content of a window; there is no need for two words. |
| focused card | focused window; *focus field* for its name in the status bar | |
| pop-up, popup | floating window; or dialog, menu, popover | *Pop-up* named four things. |
| window (for a pane), window frame, *a new window* | pane | *Window* now means a floating or docked window. |
| anchored window | docked window | One word for it. |
| left panel, side panel, lens | left sidebar | *Panel* is a section of a window or sidebar only. |
| mode (*View*, *Compare*), mode switch, Compare mode | compare window | A comparison is a window beside what it compares. |
| *Compare with* (of a compare window) | comparison list | It is a list of its own, not a choice among the open windows. The impact model window has no *Compare with* any more: its compare icon. |
| *Open in new tab* (in a window's ⋯) | dock icon | The one thing it did, as an icon; Ctrl/⌘ + Enter on a row still opens in a new tab. |
| right sidebar, right panel, process form, *Edit* panel | a process window in edit mode; the *Changes* panel | Edit mode has no sidebar or dialog of its own. |
| tab (for a panel), tabs of a panel | panel, panel bar | *Tab* is a docked window only. |
| *Tabs* panel (once also called *Processes*) | the tab bars; closed tabs | The list of tabs repeated the tab bars. |
| Process explorer | the *Processes* panel; a tab's *Explore* | The panel lists the processes; a process is explored in its tab or window. |
| top bar, header, toolbar (of the page) | title bar | One word for the strip across the top. It holds navigation and the search; the notices are the status bar's. |
| *Open history* | closed tabs | An icon of the title bar; *history* alone would be mistaken for back and forward. |
| *Names* (the button, the Settings section) | *Name display…* in a panel; *Settings › Name display* | One name for it. |
| Tree (display), tree view, tree graph | Graph | *Tree* is the object; its displays are List, Graph, Sankey. |
| Contribution (panel) | Impacts | |
| Characterisation (sub-panel, process panel) | Multi indicator | |
| Characterisation (flow panel) | Factors | It lists the flow's characterisation factors. |
| Metadata (flow panel) | Information | As the process window's. |
| Process, Flow, Rules (sub-panels); Rules, Flows (Compare's split) | By process, By flow, By rule | The same choice, named the same in both places. |
| toast | notice | One object, two places. |
| database selector, *Open new…* | project selector, *Browse projects…* | What is opened is a project, with all its databases. |
| fold, fold caret | section | |
| share bar | share gauge | A *bar* is a strip of controls. |
| others pop-up, bundle pop-up | members (tool window) | |
| *Method* (status bar field), active method, main method | active impact model, main model | What is chosen is an impact model (see 3.2). |

---

## 2. Unification

Objects that the page showed alike but that were built apart. Each is now one component (2026-11-28); what was
built apart before is in the git history (merge of `glossary-unify`).

| # | Concept | One component now | What it replaced | Left |
|---|---|---|---|---|
| U1 | Impact model list | `ImpactModelList` on `ListView`: sections = impact methods, rows = impact models, a mark column (the cycle in the *Methods* panel, the tick in the build's, copy's and addition's pickers). Rows take the row gestures: right-click or Space opens the impact model window, double-click or Enter opens it in a new tab (the *Methods* panel). | `MethodTree`, `MethodPicker`, the list icon, `.method-filter`; `MethodSelect` became a menu (`ReferenceMenu`) | The impact model window's *Compare with* is still a native select. |
| U2 | Section | `Fold` and the sections of `ListView`: a header bar, the title then the chevron, the count only while folded. | The `.fold-caret` buttons before titles (method families, projects, methods library), the toggle of *Unlinked flows* | In-dialog `h3.dialog-head` headings are not sections yet. |
| U3 | List | `ListView`, also for the coverage lists (`CoverageList`), `ContributionList`, the results of the panel searches, the rules of the *Rules* panel, the projects table, the storage tables (no selection, no row gestures), `CurateNames`, `MethodEditor`'s factors. | `CoverageTable`, `.tab-row`/`.process-row` rows, `<ul class="rules">`, `.storage-table`, `.load-table` | `CurateNames` and `MethodEditor` were not checked in a browser (no library model on the test machine). |
| U4 | Window | `Window` draws an object window floating (`FloatingWindow`) or docked (`DockedWindow`): `ProcessWindow`, `FlowWindow`, `ModelWindow` are each one component; a tab is that window docked (`TabTree`, `FlowTab`, `ModelTab` draw it). `ToolWindow`: `MembersWindow` (the members of an others, group or merged row): it floats, moves, resizes, pins, and does not dock. | `ObjectWindow`, `WindowFrame`, `OthersWindow`, the model tab's own frame | |
| U5 | Panel bar | `PanelBar` (with `PanelIcon`): every window's bar, the *Impacts* sub-panels, the left sidebar. Icons with counts when narrow; ← → between panels everywhere. | `FlowPanelBar`, `.tabs` bars | |
| U6 | Mark | The mark column of `ListView` (`Mark`): *tick* (on, off; – partly) or *cycle* (off, ✓, ★); a section header ticks its rows; key x steps a mark. The comparison list of a compare window uses the cycle (✓ compared, ★ baseline). | `.method-mark`, `CompareMark`, checkboxes of the pickers | The others members and the tree's selection still use checkboxes. |
| U7 | Menu | `MenuList`, opened by `MenuButton`, `ContextMenu` (right-click) or `MenuSelect` (one value among several): ticks, headings, separators, keys ↑ ↓ Home End, Esc closes the menu only. The rule set is chosen from a menu (`SetMenu`). | `SaveMenu`'s and `ColumnMenu`'s own boxes, `.menu.context`, `PaletteSwitch` as a section, `DatabaseSelect` as a native list | `ProjectSelect` stays a native list inside the library form, as forms keep them. |
| U8 | Dialog | `Modal` with `DialogHeader` and a footer; a stack, so Esc closes the top dialog only (Storage over Projects). The welcome page is the *Projects* dialog drawn as the page. | The attribution help's own backdrop, the process form's footer, `.load-page` | |
| U9 | Notice, status, empty state | `Notice` (at the bottom of the page or above the tree, an action such as *Undo*, goes away after 12 s, waits while hovered), `Status` (the status bar's busy and failed), `EmptyState`. | `.toast`, `.notice`, `.arriving`, `.error-inline`, `.empty`, `Waiting`, `PanelsFollow`'s line | |
| U10 | Search, picker, filter box | The list's filter box narrows every list. | `FlowSearch`, `.method-filter` | |
| U11 | Header | `WindowHeader` (kind mark, name, subtitle, then ←, compare, the pencil, ⋯, dock, × where they apply; a docked window has neither dock nor ×, its tab's closes it), `DialogHeader`, section headers. | `.info-head` on windows, `.flow-tab-head`, `.model-tab-head`, `FlowHead` | |
| U12 | Export menu | `ExportMenu` (PNG, CSV) on charts and lists; it also takes a function that draws the chart (the tree's export). | `TreeExport`'s own chart object | The impact model window's *Export CSV* is still in its ⋯ menu. |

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
| **Elementary flow** (**flow**) | A substance exchanged with nature: a node of the biosphere database, a row of `B`. It has a name, a compartment and a unit, no quantity. **Resource** (natural resource): an input from the biosphere; **emission**: an output to it. | A flow is a resource by its type (`natural resource`), else by its compartment (`query.is_resource`). |
| **Compartment** | Where a flow goes or comes from, as a path of one or more levels: *air*, *air / urban air close to ground*, *soil / agricultural*. The first level is the **compartment**, the next ones the **subcompartment**. | Brightway stores it in `categories`, a tuple: nested, and the same word Brightway and ISO use for impact categories. The app never says *category* for it. |
| **Substance** | The name of a flow across its compartments (*Same substance*, *By flow* in a compare window). | |
| **Inventory flow** | A flow in a product system (the entries of `B·s`): a flow opened from a process tab, whose *Emitted by* adds up that product system. | Not an object of its own. |
| **Location** | The geography of a process (*FR*, *RER*, *GLO*). | |
| **Activity type** | The kind of a process (ecoinvent: *market activity*, *ordinary transforming activity*…), as its dataset records it. | Never guessed from a name: blank where the database records none. |
| **Classification** | A code or class a dataset records under a classification system (**ISIC**, **CPC**, or any other), each system a field under its own name. | The app names the divisions of ISIC and the sections of CPC. |
| **System model** | How a database allocates and links: *cut-off*, *APOS*, *consequential*. | Never shortened to *cut-off*, which is the display cut-off (3.4). |
| **Waste treatment** | A process whose product is made in a negative quantity (−1 kg treated): its product is a **waste**; shown as an amount treated. | *Waste to treatment* is an output of the process that sends it. A treatment sold as a service, with a positive product, is an input from technosphere. |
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
| **Linked flows** | The flows an impact model has a factor for and that a process of the database exchanges: only they change a result. |
| **Unlinked flows** | The flows an impact model has a factor for but that no process of the database exchanges: their factors are dropped without a word. | Different from an *unlinked exchange* (4.2). |
| **Uncharacterised flows** | The flows of an inventory that the impact model has no factor for. | |
| **Library model** | An impact model of the methods library (4.4). | |
| **Name display** | Which parts of the name are shown, for impact models, processes and flows, everywhere, in every database; for processes and flows, a **main** part, a **secondary** (grey) part and the **header line** of their windows. Set in the panel of the left sidebar that lists the kind (*Name display…* in its title): *Processes*, *Biosphere*, *Methods*; and in *Settings › Name display*. | |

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
| **Main path** | The path from the root to a product that carries the most impact (the **⌖** of a process listed in *Impacts*, which opens the tree at it). |

### 3.4 Shaping the tree

| Term | What it is |
|---|---|
| **Cut-off** | The share under which siblings go into the others row, % of the total or of the parent. A display setting; at 0, there is none. |
| **Others** | The row of the siblings not shown on their own: below the cut-off, or **moved** there by hand. **Pin** shows a row below the cut-off. One concept: the code's *rest* is the others row (R2). |
| **Rule** | A group rule: a **named group** (a name and a condition) or a **group by** (a field). A **process rule** or a **flow rule**; it can test the link (an **exchange group**), and be disabled. |
| **Rule set** | A named list of rules, shared by every tab. The *Rules* panel edits one and says which is the **default**; *Explore* (*Group by*), *Impacts › By rule* and a compare window's *By rule* each choose theirs, the default until another is chosen. |
| **Hand-made group** | The siblings selected in a tree, bundled under one row (*Group*): a step, not a rule of a rule set, and *By rule* does not count it. |
| **Tree grouping** | Rules applied to the siblings of the tree: rows bundled, numbers unchanged. |
| **Rule contribution** | Rules applied to the whole product system: what each group weighs anywhere in it (*By rule* in *Impacts* and in a compare window). Called *global grouping* in `grouping.md`. |
| **Attribution** | How a rule contribution splits the score between nested groups: **first match** (the whole product system below the first match) or **own emissions**. Chosen where rule contributions are read; a tree is always first match. |
| **Merge** | Combines sibling processes into one process whose inventory is the union of theirs. |
| **Group**, **Merge** (a contribution list) | In *By process* and *By flow*: the rows a filter matches shown as one **group row** (it unfolds to them) or **merged row** (it does not), their impact summed. Of that list only: the tree and the rules do not change. |
| **Section by** | Headings over the siblings in the list, without grouping them. |
| **Substitution** | A product of the tree replaced by another, in the tab only. |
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
| **Project** | A Brightway project: its databases, its elementary flows and its impact methods. What the app builds and opens. Managed in *Projects*, which lists its resources by type in subsections: *Processes* (technosphere databases), *Flows* (biosphere databases), *Impact methods*. |
| **Database** | One collection of datasets of a project (ecoinvent, Agribalyse, a foreground database). The app opens them together, as their project. **Foreground** (the user's, small) and **background** (the one it uses, ecoinvent). |
| **Biosphere database** | A database of elementary flows; it has no processes. |
| **Technosphere database** | Any other database of a project (an empty one too): its processes are what is built, searched and shown. Listed under *Processes* of its project in *Projects*. |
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
| **Build** | Reading every database of a project into matrices, and solving `G`, in a process of its own. A database unchanged since the last build is not read again. |
| **Built database** | What a build makes: `A`, `B`, the factors and the metadata (`BuiltDatabase`). It does not depend on Brightway. |
| **Rebuild**, **outdated** | A project with a database added, changed or removed since its build has to be built again (*Rebuild required*). Its **methods stamp** marks it outdated when its impact methods change. |
| **Project cache** | The cache of one project, made of **segments**: the matrices and `G` rows of one database, or of databases that use each other. Opening the project joins them all. |
| **Database graph** | Which database uses which, read from the exchanges; it also shows the impact methods of the project on the databases of their flows, with their linked, unlinked and uncharacterised flows. |
| **`A`, `B`, `CF`, `U`, `G`, `s`** | Technosphere matrix (links), biosphere matrix, factors, direct impacts (`CF·B`), cumulative impacts per unit of product (`(Aᵀ)⁻¹Uᵀ`), supply vector. |
| **Reading exchanges** | The end of a build, which reads comments, uncertainty and pedigree; the project opens before it ends. |
| **Storage** | The disk the caches and projects take, and the dialog that clears it. |

### 4.4 App data

| Term | What it is |
|---|---|
| **App data folder** | `data/`: the catalog (`catalog.json`), `cache/`, `uploads/`, `methods/`, `mappings/`, `locks.json`. |
| **Catalog** | The list of models made from files; the built projects are those of the project caches. |
| **Methods library** | The app's impact models with curated names, one JSON file each in `data/methods/`, chosen at a build next to the project's. Managed in *Settings*. A library model has a **source** and **former names**; the **matcher** finds its flows in a project. Its **folders** are the parts of the models' names. |
| **Coverage on a database** | Of a model on one database: the factors that find an elementary flow of its project, and the **flows used**, those the database exchanges that get a factor. |
| **Database flows** | The panel of the methods library for an impact method on a database, all its models together: the elementary flows the database exchanges that are **captured** (at least one of the models has a factor) or **missed**. |
| **Mapping file** | A table of elementary flows that are the same substance written two ways, in `data/mappings/`, which gives a model's factors to flows left without one. Chosen at a build, an addition, a CSV import or for coverage. Different from an *adapter file* (4.2), which renames while importing a database. |
| **Swap** | In Edit mode, linking an exchange to another process or flow (⇄), its amount and the rest kept: a search that starts filtered on its product (a flow: its name). |
| **Template** | The existing process a new process starts as a copy of (*New process* dialog, *New from template…* in the *Changes* panel); it is not changed. |
| **Staged change** | An edit made in Edit mode, or the deletion of a process or an elementary flow (*Manage processes*, *Manage flows*), not yet written: one per process, flow or impact model, staged as it is typed, shown as a **diff** (lines removed and added) in the *Changes* panel. A **draft** is a change typed but not stageable yet. They are previewed or written into the project from there (**Preview**, **Update Brightway**). |
| **Preview** | The results with the staged amounts, in the app only: the Brightway project is not written, so other programs (notebooks, Activity Browser) do not see it. A banner says that the app and Brightway differ and what the preview leaves out (anything but amounts and allocation percentages of existing datasets); the results that changed are marked ◆. *Discard preview* goes back to the project as built; the changes stay staged. |
| **Update Brightway** | Writing the staged changes into the Brightway project in one transaction, processing it and rebuilding. Refused when a dataset it writes over changed since the change was staged. After a preview, the rebuilt results are compared with it. |
| **View state** | What a tab sends with each request: its root, expanded nodes, rules, merges, cut-off, pins. The server keeps no state. A **saved view** is a view state in a file. |
| **Settings** | The app's settings, a dialog of sections: *View options* (the **default view** a new process tab starts with, its columns included, and the columns of some lists), *Name display*, *Methods* and *Rules* (what a database opened with no picks yet starts with: its impact models and rule set), *Colours*, *Shortcuts* (the keys, read only), *About* (version, licence, source code). Kept in the browser, the same for every database. *Default settings* resets a section, or all of them. The section *Methods library* is kept by the app instead. |

---

## 5. Renames

**Done (2026-11-28).** The page text, the front-end names and the back-end names that are the app's own follow this
glossary:

| Concept | Names now |
|---|---|
| Windows | `FloatingWindow`, `WindowFrame`, `ObjectWindow`, `ProcessWindow`, `FlowWindow`, `ModelWindow`, `ModelView`, `OthersWindow`, `MembersWindow`, `useWindowStack`, `windowKeys`; classes `.process-window`, `.flow-window`, `.model-window`, `.others-window`, `.window-dock`, `.window-resize`, `.window-focus` |
| Focus | `FocusField`, `focusLabel`, `.focus-field` |
| Panes | `.pane-head` |
| Sidebar | `LeftSidebar`, `ProcessesPanel`, `BiospherePanel`, `MethodMenu`, `ChangesPanel`; `leftOpen` (the left sidebar's panel shown, else its panel bar alone); classes `.left-sidebar` (`.hidden`: its panel hidden), `.sidebar-resizer`, `.sidebar-menu`, `.changes-panel`, `.processes-panel`, `.biosphere-panel` |
| The left sidebar's panel bar and foot | `PanelBar` with `vertical` (`.panel-bar.vertical`); `.sidebar-foot` (its foot), `DatabaseSelect` (`compact`: the icon alone), `DatabaseIcon`, `SettingsIcon` (a cog; `GearIcon` is the ⋯ of a menu) |
| What the left sidebar chooses for every tab | `picks`, `setPicks`, `picksApi`, `PicksContext` (it was `lens`) |
| Panels | `IMPACTS_PANELS`, `ImpactsPanels`, `FlowPanelBar`, `flowPanelsOf`, `.panel-bar`, `.sub-panel-bar`, `.impacts-panel`, `.multi-indicator` |
| Lists, menus, popovers, dialogs | `ListView` (`.list-view`), `MenuButton` (`.menu-button`), `Popover`, `ProjectsDialog`, `projectsOpen`, `.dialog`, `.dialog-head` |
| Others | `GlobalSearch`, `PanelSearch`, `ProcessSearch`, `TabTree`, `GraphDisplay`, `ViewStrip` (`.view-strip-box`, `ViewIcon`), `ShareGauge` (`.share-gauge`), `UnlinkedFlows`, `ModelIcon`, `.kind-mark.model` |
| Back end | `BuiltDatabase`, `create_server`, `unlinked_flows`, `model_flows`, `ModelRequest`, `StagedRequest`, row kind `"others"`, `/api/brightway/staged`, `data/staged/`, `data/catalog.json` |

**Kept on purpose.**

- **Brightway's words in the data layer and the JSON API**: `methods` (the impact models of a built database,
  `info.methods`, `Method`), `activities`, `categories` (compartments), `/api/activity/…`. They are read from and
  written to Brightway under those names; the page shows them with the glossary's words.
- **What is already on disk or in the browser**: the browser storage keys (`….lens`, `sideOpen`, `sideWidth`), the
  saved views, the cache files (`unlinked.pkl`…). A `data/models.json` is copied to `data/catalog.json`, and a staged
  change in `data/pending/` to `data/staged/`, when the app first reads them (the former files stay, for older versions).

**Left.** The prose of `ui.md` tells the history of decisions, some of it in the former words.

---

## 6. Decided questions

**O1. A built database** (decided 2026-11-28; since 2026-12-01 it is that of a whole project, which is what the page
names). *Model* is the impact model. What a build makes is a **built
database**: the page says *database* (*Opening the database…*, *the database has to be built again*), the code
`BuiltDatabase`, and its list is `data/catalog.json`.

**O2. Product system and link** (decided 2026-11-28). **Product system** for what the tree unfolds, **link** for an
entry of `A` whatever its mechanism (material supply, waste treatment, substitution, a consequential mechanism),
*supply chain* only for material supply links.
