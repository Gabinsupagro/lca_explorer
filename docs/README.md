# lca_viewer — design notes

One file per theme; each records the decisions taken and why.

| file | topic |
|---|---|
| [glossary.md](glossary.md) | the names to use: front-end concepts, LCA and data objects, objects to unify, renames to make |
| [user-guide.md](user-guide.md) | using the explorer, databases, Agribalyse, shared server, manual setup, tests |
| [roadmap.md](roadmap.md) | phases, status, next steps |
| [architecture.md](architecture.md) | overall shape, local-first web app vs Activity Browser plugin |
| [calculation-engine.md](calculation-engine.md) | cumulative-per-unit matrix `G`, lazy tree, validation results |
| [grouping.md](grouping.md) | tree grouping vs global grouping, query format, attribution rules |
| [charts.md](charts.md) | contribution charts built from the tree frontier |
| [ui.md](ui.md) | front-end stack and interaction design |
| [data-import.md](data-import.md) | Brightway import of ecoinvent (ecoSpold2) and Agribalyse (SimaPro CSV), licensing |
| [methods-library.md](methods-library.md) | the methods library (Settings): storage, folders, the models of the projects, coverage on a database, mapping files, builds |
| [project-cache.md](project-cache.md) | design (not implemented): cache per Brightway project in segments, storage menu, database graph |
| [reference-example.md](reference-example.md) | the dataset used for all checks (GLO wheat, feed) |
| [environment.md](environment.md) | uv, dependencies, data folders, how to run |
| [research/](research/) | background research (Activity Browser, existing tools) |
