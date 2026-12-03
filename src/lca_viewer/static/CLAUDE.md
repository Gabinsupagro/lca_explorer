# The page's script: which module holds what

The page is `index.html` → `app.js` (`App` and the render) → ES modules in `js/` (no build step: the browser loads
them as they are; Preact and htm come from `vendor/` through the import map of `index.html`). Names follow
[docs/glossary.md](../../../docs/glossary.md).

**Read only the module of the change.** Each module starts with one line saying what it holds, its imports, then
`export { … }`: its interface. To find a function: `grep -n "^function Name(\|^const Name =" js/*.js app.js`.

## Modules

From the bottom layer (no components) to the top. A module imports from modules above it in this list; the few
imports the other way (cycles) are used only inside functions, never while the module loads.

| Module | Holds (glossary words) | Main exports |
|---|---|---|
| `js/html.js` | The `html` template tag | `html` |
| `js/api.js` | The server: the project open, requests and their cache, the exchanges stamp, the page's lifetime pings, `SOURCE_URL` | `request`, `useRequest`, `useGet`, `serverRequest`, `clearAnswers`, `PROJECT`, `STORAGE_KEY`, `goTo`, `openProject`, `activityOf` |
| `js/format.js` | Numbers, units, quantities, CSV and downloads | `fmt`, `fmtAmount`, `pct`, `unit`, `count`, `plural`, `downloadCsv` |
| `js/prefs.js` | Preferences kept in the browser; the app settings (*Settings*) | `loadPreference`, `savePreference`, `loadOption`, `saveOption`, `loadSetting`, `saveSetting` |
| `js/state.js` | **Shared state** (see below): contexts, the tabs' registries, the keyboard owner, the dragged process | `EditorContext`, `TabUseContext`, `WindowsContext`, `PicksContext`, `TAB_API`, … |
| `js/names.js` | Name display: impact models, processes, flows; recipes; header lines of windows; chart labels | `methodLabel`, `methodTitle`, `processNames`, `processTitle`, `flowTitleNames`, `processHeaderLine`, `flowHeaderLine`, `nameItems`, `RecipeEditor`, `applyNaming` |
| `js/colors.js` | Colours: the rule palette, *Color by*, legends | `colorOf`, `colorFor`, `groupColors`, `PALETTE`, `cssVar`, `applyPalette` |
| `js/rows.js` | Rows of the tree as data: columns, default view, cut-off, sections, *Section by*, grouping, others, frontier | `COLUMNS`, `DEFAULT_VIEW`, `defaultView`, `defaultStart`, `cutoffValue`, `splitRows`, `frontier`, `groupingOf` |
| `js/query.js` | Conditions on fields (search filters, rules, list filters) | `QueryBuilder`, `newCondition`, `toPredicate`, `describePredicate`, `parseQuery`, `writeQuery`, `OPS` |
| `js/icons.js` | Icons and panel icons | `*Icon`, `Chevron`, `PanelIcon` |
| `js/overlays.js` | Overlays and feedback: portals, popover, tips, notice, status, empty state, dialog (`Modal`) | `Popover`, `useTip`, `Notice`, `Status`, `EmptyState`, `Modal`, `Portal`, `PagePortal` |
| `js/menus.js` | Menus and the export menu | `MenuButton`, `ContextMenu`, `useContextMenu`, `MenuSelect`, `ExportMenu` |
| `js/filters.js` | The builder of the lists: groups of conditions (all, any, none), sort keys, the defaults saved for a list (*Default ▾*) | `FilterGroup`, `SortEditor`, `DefaultsMenu`, `useDefault`, `groupTest`, `emptyGroup`, `storedGroup`, `restoredGroup` |
| `js/controls.js` | Small controls: number input, rename input, chart, section (`Fold`), panel bar; where a hidden view or a panel was scrolled | `NumberInput`, `RenameInput`, `Chart`, `Fold`, `PanelBar`, `PANEL_TIPS`, `useSettled`, `useKeptScroll`, `usePanelScroll` |
| `js/list.js` | The list (`ListView`): columns, filter box, marks, share gauges; row gestures | `ListView`, `NameCell`, `dblUse`, `pointOf`, `rowHint` |
| `js/windows.js` | Windows: floating, docked, tool window, header, keys, docking, window history, focus field | `Window`, `FloatingWindow`, `ToolWindow`, `windowKeys`, `useWindowStack`, `FocusField` |
| `js/search.js` | The search of the page, the head of a panel's search, the search of a process in a box, the picker, the search of impact models | `GlobalSearch`, `PanelSearch`, `CountLine`, `NamesFoot`, `ProcessSearch`, `NodePicker`, `useFound`, `findModels` |
| `js/picks.js` | The picks (impact models, rule set, names), the *Methods* panel and the name display | `initPicks`, `savePicks`, `defaultPicks`, `ImpactModelList`, `MethodMenu`, `NameDisplay`, `ModelNameFormat`, `methodKey`, `useReferenceMethod` |
| `js/rules.js` | The *Rules* panel: presets, rules, rule sets, palette switch; the default rule set | `GroupPanel`, `PRESETS`, `PaletteSwitch`, `namedGroups`, `defaultRuleSet` |
| `js/projects.js` | The *Projects* dialog and project selector: projects, their resources by type (processes, flows, impact methods), imports, builds | `ProjectsDialog`, `ProjectSelector`, `takeModelToOpen` |
| `js/storage.js` | The *Storage* dialog | `StorageDialog` |
| `js/folder-tree.js` | The folder tree of impact models (by the parts of their names), in a list | `FolderTree`, `folderTree` |
| `js/database-graph.js` | The database graph of a project, with its impact methods, their table and their uncharacterised flows | `DatabaseGraph` |
| `js/mapping-files.js` | Mapping files: their panel and the menu that chooses them | `MappingFiles`, `MappingMenu`, `useMappingFiles` |
| `js/methods-library.js` | *Settings › Methods library*: the library, the models of the projects, coverage, *Database flows* | `MethodsLibrary` |
| `js/markdown.js` | Markdown, for descriptions, read and typed | `Markdown`, `MarkdownField` |
| `js/suggest.js` | Fields suggesting the values of the project (units, locations…) | `SuggestField`, `UnitField`, `LocationField`, `useProjectValues` |
| `js/uncertainty.js` | Uncertainty and pedigree of exchanges: types, parameters, words, checks | `uncertaintyText`, `uncertaintySummary`, `UNCERTAINTY_TYPES`, `PEDIGREE` |
| `js/object-forms.js` | The edited form of a flow and of a library impact model: read, diff, staged change | `OBJECT_KINDS`, `FLOW_FIELD_KEYS`, `flowBase`, `modelFactorKey` |
| `js/edit.js` | Editing: the working copies of datasets and their diff, the fields of the windows being edited, the *New process* dialog, the *Changes* panel | `useWorking`, `Field`, `EditState`, `AddExchange`, `NewProcessDialog`, `ChangesPanel`, `datasetMenu`, `quickEdit` |
| `js/preview.js` | *Preview* and *Update Brightway*: the actions on the staged changes, the banner of a preview, how the rebuild compares with it | `PreviewBanner`, `StagedActions` |
| `js/graph.js` | The *Graph* and *Sankey* displays of the tree | `GraphDisplay` |
| `js/steps.js` | The changes of a tree as data (its undo history): their names, those that cancel or update one, their order, moved and removed | `describeEdit`, `orderKeys`, `replaySteps`, `withoutGroup`, `withoutMerge`, `withoutName`, `withoutProductChange`, `updateCutoffStep` |
| `js/steps-panel.js` | The *Steps* panel of a tree: the breadcrumb of its changes, moved and removed; where the panel stands | `StepsPanel`, `stepsPlace`, `useStepsPlace` |
| `js/exchange-detail.js` | The (i) of a row: its exchange, read under it | `DetailRow`, `InputExchange`, `FlowExchange`, `ExchangeMeta` |
| `js/tree.js` | The *List* display of the tree, its columns menu, members, saved views, view bar, the view options strip | `Tree`, `MembersWindow`, `SaveMenu`, `ViewBar`, `ViewStrip` |
| `js/exchange-editor.js` | Under a row being edited: all its fields | `ExchangeEditor` |
| `js/exchanges.js` | Exchanges: the *Exchanges* panel | `ProcessExchanges`, `suppliedTo` |
| `js/model-edit.js` | Edit mode of an impact model window: library models, *Edit a copy…* | `useModelEdit`, `FactorField` |
| `js/flow-edit.js` | Edit mode of a flow window | `useFlowEdit`, `FlowForm` |
| `js/flow-window.js` | The flow window and flow tab | `FlowTab` |
| `js/model-window.js` | The impact model window and tab, *Unlinked flows* | `ModelTab` |
| `js/impacts.js` | *Impacts* and its sub-panels (*Multi indicator*, *By process*, *By flow*, *By rule*, *Uncharacterised*) | `ImpactsPanels`, `MultiIndicator`, `ProcessContributions`, `FlowContribution`, `GlobalPanel`, `UncharacterisedPanel` |
| `js/fields.js` | The fields a database records, whatever they are: rows, nested texts, adding one | `FieldRows`, `TextTree`, `AddField` |
| `js/information.js` | The *Information* panel, read or edited | `ProcessInformation` |
| `js/process-window.js` | The process window and its panels, the dataset window | `ProcessWindow`, `DatasetWindow` |
| `js/process-tab.js` | A process tab (`TabTree`): view state, tree, keys, floating windows | `TabTree` |
| `js/compare.js` | The compare window and compare tab: *Compare with* (compared processes, baseline), its panels | `CompareTab`, `compareLabels` |
| `js/column-resize.js` | Resizing the columns of a table, by the edges of its headers | `resizable` |
| `js/processes.js` | The *Processes* panel: the search of the processes, and their list | `ProcessesPanel` |
| `js/object-compare.js` | The compare window of flows and of impact models | `ObjectCompareTab`, `objectCompareTitle` |
| `js/biosphere.js` | The *Biosphere* panel: the search of the elementary flows | `BiospherePanel` |
| `js/manage.js` | The manage dialogs: *Manage methods*, *Manage processes* and *Manage flows* | `ManageMethodsDialog`, `ManageNodesDialog` |
| `js/sidebar.js` | The left sidebar (its vertical panel bar, its foot) | `LeftSidebar`, `PanelsFollow` |
| `js/workspace.js` | Panes, splits and tabs; the saved workspace | `LayoutView`, `PaneView`, `newId`, `loadWorkspace` |
| `js/titlebar.js` | The title bar (the app's name, back and forward, closed tabs, search field) and the focus history | `TitleBar`, `windowOf`, `visitTrail`, `trailStep` |
| `js/dialogs.js` | The *Settings* dialog and its sections (view options, names, methods, rules, colours, shortcuts, about) | `SettingsDialog`, `SHORTCUTS` |
| `app.js` | `App`: the sidebar's width, workspace, title bar, status bar, the search, dialogs; the render | — |

## Shared state

An imported `let` is read-only in the importing module (its value follows the owner's). So a variable written by
more than one module is written only through a function of its owner:

| State | Owner | Written by |
|---|---|---|
| `keyboardOwner` (the tab whose tree takes the keys) | `state.js` | `setKeyboardOwner(id)` (process tab) |
| `processDrag` (the process dragged from a row) | `state.js` | `dragProcess(index)` (a row's drag handlers) sets it; a drop takes it with `takeProcessDrag()` |
| `exchangesStamp` | `api.js` | `bumpExchangesStamp()` (App, when the exchanges have arrived) |
| `nameFormat`, `nameStamp`, `nameDisplay` | `names.js` | `applyNaming(picks)` (App, each render) |
| `rulePalette`, `paletteStamp` | `colors.js` | `applyPalette(picks)` (App, each render) |
| `SETTINGS` (``open(section)``) | `state.js` | App sets it; the mapping files' menu and the build form call it |
| `TAB_API`, `ROOT_SETTERS` | `state.js` | objects keyed by tab id: each tree sets its own entry; App and the windows call them |
| Contexts (`EditorContext`, `TabUseContext`, `WindowsContext`, `PicksContext`) | `state.js` | provided by App / the tabs |

Module-private state stays in its module (`windowZ`, `undockPoint` in `windows.js`; `conditionIds` in `query.js`,
made through `newCondition`; `answers` in `api.js`; `dialogStack` in `overlays.js`).

## Changing the code

- A new function goes in the module of its concept (table above); if another module uses it, add it to the
  `export { … }` list at the top and import it there. A new module: a first comment line saying what it holds, and a
  row in the table above.
- Do not read a value of another module while a module loads (a top-level `const X = otherModuleThing(...)`) unless
  that module is above it in the table: a cycle would give `Cannot access 'X' before initialization`.
- Keep `function Name(` at the start of a line for components and top-level functions: the tests find them so.
- Tests read all the modules as one text: `tests/page_source.py` (`APP`, `body(name)`).
- Check a change in the browser (preview `lca-viewer` in `.claude/launch.json`): a missing import shows only when its
  code runs, as `ReferenceError` in the console.
