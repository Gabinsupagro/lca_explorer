# LCA Explorer

LCA Explorer is a visual interface to explore your LCA projects. It is similar to Activity Browser, with a few
features I missed when I was an LCA analyst using SimaPro. Now that building software is easy using AI, I
wanted to try building my dream tool.

Anyone can use it by cloning this repository on their own machine. No data is stored online: it only touches
your Brightway (v2.5) project folder.

- **Explore** process trees as a list, a tree or a Sankey diagram.
- **Understand** contributions by grouping or merging processes into "abstract" processes: you define *rules* on
  processes and elementary flows, and the contributions follow your own model structure.
- **Compare** processes (a compare window, beside their trees).
- **Manage** Brightway projects and databases.

## Features

- A project is fully precalculated on all preloaded methods: contribution analysis of any dataset on any
  method is instant.
- Explore the process trees in list view, tree view and Sankey view.
- Understand contributions by grouping or merging processes into "abstract" processes, e.g. break down a
  global market food product per contributing transports, electricity input and fertiliser production.
- Define rules (quick rules, your own from a query or a field) on processes and elementary flows to declutter
  complex product systems, with colours and palettes; rules live in rule sets shared by all your tabs, with an
  attribution rule (first match or direct) for the contributions.
- Custom view, process contribution, flow contribution and rules contribution analyses; the method names in the
  results are yours to format.
- Find alternative producers of the same product.
- Open a whole project and search all its databases at once, its processes, elementary flows and impact models, with complex filters (location, CPC codes, compartments, etc., with helpers listing the values).
- A process, a biosphere and an impact model panel beside your tabs, to find a process or a flow without leaving what you are reading.
- Split screens and tabs to keep several process views side by side (a tab shows the panels of a process: its
  tree, who uses it, its alternatives, its description); save and load the views you like.
- Manage Brightway projects and databases.
- Load any database: ecoSpold2, SimaPro CSV, or with your ecoinvent credentials.
- Compare processes intuitively: contributions, cascade (what makes the difference, step by step) and a
  multi indicator matrix.
- Create processes (empty, or from an existing one as a template) and edit them in your project.

## Gallery

<table>
<tr>
<td width="50%"><a href="docs/img/gallery/01-process-tree.png"><img src="docs/img/gallery/01-process-tree.png" alt="Custom view: the process tree with colour-coded rules, the view options and the contribution chart"></a><br><b>Custom view</b>: the expandable tree with the groups of your rules in colour, the view options, and the chart of what the tree shows.</td>
<td width="50%"><a href="docs/img/gallery/02-sankey.png"><img src="docs/img/gallery/02-sankey.png" alt="Sankey view"></a><br><b>Sankey view</b>: band thickness is proportional to impact.</td>
</tr>
<tr>
<td><a href="docs/img/gallery/03-tree-graph.png"><img src="docs/img/gallery/03-tree-graph.png" alt="Graph display"></a><br><b>Graph display</b>: the product system as nodes and links.</td>
<td><a href="docs/img/gallery/04-rules.png"><img src="docs/img/gallery/04-rules.png" alt="Rules"></a><br><b>Rules</b>: the attribution rule, the active rules, quick rules, and your own rules from a query or a field.</td>
</tr>
<tr>
<td><a href="docs/img/gallery/05-rules-contributions.png"><img src="docs/img/gallery/05-rules-contributions.png" alt="Rules contributions"></a><br><b>Rules contributions</b>: how much electricity, transport, fertilisers... anywhere upstream, by your rules.</td>
<td><a href="docs/img/gallery/06-flow-contribution.png"><img src="docs/img/gallery/06-flow-contribution.png" alt="Flow contribution"></a><br><b>Flow contribution</b>: the score split by elementary flow, by substance, compartment or subcompartment.</td>
</tr>
<tr>
<td><a href="docs/img/gallery/07-search-filters.png"><img src="docs/img/gallery/07-search-filters.png" alt="Search with filters"></a><br><b>Search with filters</b>: location, CPC and ISIC codes... the (i) lists the values, with names for the codes.</td>
<td><a href="docs/img/gallery/08-alternatives.png"><img src="docs/img/gallery/08-alternatives.png" alt="Alternative producers"></a><br><b>Alternative producers</b>: the panels of a process (tree, used by, alternatives, description, metadata) are the first line of its tab, and of its window (right-click a process).</td>
</tr>
<tr>
<td><a href="docs/img/gallery/09-split-views.png"><img src="docs/img/gallery/09-split-views.png" alt="Split views"></a><br><b>Split screens and tabs</b>: several process views at once, one rule set for all; save and load views.</td>
<td><a href="docs/img/gallery/10-compare.png"><img src="docs/img/gallery/10-compare.png" alt="Compare contributions"></a><br><b>Compare contributions</b>: several processes side by side, broken down by rule, flow, custom view or activity.</td>
</tr>
<tr>
<td><a href="docs/img/gallery/11-compare-difference.png"><img src="docs/img/gallery/11-compare-difference.png" alt="Cascade"></a><br><b>Cascade</b>: what makes one process differ from another, step by step.</td>
<td><a href="docs/img/gallery/12-load-database.png"><img src="docs/img/gallery/12-load-database.png" alt="Projects"></a><br><b>Projects</b>: your Brightway projects and their databases, most recent first.</td>
</tr>
<tr>
<td><a href="docs/img/gallery/13-add-database.png"><img src="docs/img/gallery/13-add-database.png" alt="Add a database"></a><br><b>Add a database</b> to a project: from ecoSpold2, SimaPro CSV, ecoinvent or the Brightway repository.</td>
<td><a href="docs/img/gallery/14-new-process.png"><img src="docs/img/gallery/14-new-process.png" alt="New process"></a><br><b>Create and edit processes</b> in your project.</td>
</tr>
</table>

## Quick start

**Use the latest [release](https://github.com/Phurga/lca_explorer/releases) to get a stable version**: download it,
or clone the repository and check out its tag (`git checkout v1.6.0`). The `main` branch is not guaranteed to be
stable: it can hold work in progress between two releases.

From the repository folder:

```bash
# Windows
lca_explorer.cmd

# macOS, Linux
sh lca_explorer.cmd
```

The first run sets everything up: it finds [uv](https://docs.astral.sh/uv/) (or offers to install it in your user
folder, no admin rights), which downloads Python and installs the packages in the folder's own environment,
`.venv`, which takes a few minutes. Nothing else needs to be installed first, and each folder of the app runs its
own code. The setup then offers to make `lca_explorer` a command of every new terminal, wherever it is opened: on Windows it puts this
folder on your user PATH, on macOS and Linux it writes a small `lca_explorer` script in `~/.local/bin` (and says
how to put that folder on your PATH if it is not). From then on, `lca_explorer` alone starts the app. Every
run then starts the app and opens http://localhost:8765 (or the next free port, if another program uses
8765) in a window of its own: Chrome's or Edge's app window, with no tabs or address bar (a tab of your default
browser if neither is installed, or with `--tab`). The app runs in the background (its output goes to
`data/server.log`) and stops once you close its window. The terminal stays open meanwhile, showing the app's port
and process id (PID), and closes by itself when the app stops; closing it earlier does not stop the app. Run again
while it runs, `lca_explorer.cmd` opens a window on it. On Windows the setup also offers **LCA Explorer in the Start
menu** (`lca_explorer.cmd shortcut` adds it later): it starts the app with no terminal at all, and closing the
app's window stops it. Extra arguments go to `lca-viewer serve` (`--port 8800`);
`lca_explorer.cmd setup` runs the setup again. To run the app in a Python environment of yours instead (one with
your own Brightway, say; Python 3.10 or later): `lca_explorer.cmd setup --python <path of its python>`, again after
each update.

## Versions and updating

Each version is a tagged release (see the [releases](https://github.com/Phurga/lca_explorer/releases) and the
[changelog](CHANGELOG.md)); the stable one is the latest release. `main` follows the work and can be ahead of it,
without any guarantee. To update, download the latest release and put your `data/` folder in it, or in your clone
run `git fetch --tags` and `git checkout` the new tag. To stay on one version, stay on its tag (`git checkout
v1.6.0`). Your data and Brightway projects are never touched by an update. The next start brings the packages of
`.venv` to the new version's by itself.

**From a version installed with conda** (1.6.0 and earlier): start the app as before; it sets itself up again, once,
with uv. Your Brightway projects and `data` folder are not touched, nor is the conda environment it used, which you
can remove once you no longer need it. If you set `BRIGHTWAY2_DIR` inside that environment (`conda env config vars`),
set it for your user account instead. If you had chosen an environment of your own, give it again with
`setup --python`.

The app starts empty: **Projects** lists your Brightway 2.5 projects, each opened with all its databases (it reads
`BRIGHTWAY2_DIR`, else Brightway's default folder) and lets you import ecoSpold2, SimaPro CSV or ecoinvent
databases. More in the [user guide](docs/user-guide.md).

## Licence

Copyright (c) 2026 Adrien Burg and LCA Explorer contributors.

LCA Explorer is free software under the [GNU Affero General Public License, version 3 or later](LICENSE)
(`AGPL-3.0-or-later`): you may use it for any purpose, study and change it, and share it, changed or not, as long
as what you share keeps this licence and comes with its source code. If you run a changed version for other people
over a network (on a shared server, for instance), you must offer them its source too (section 13 of the licence);
the **Source** icon (`</>`) of the app's status bar is there for that, point it at your own version. It comes without any
warranty. Contributions are accepted under the same licence.

The libraries in `src/lca_viewer/static/vendor/` keep their own licences: Preact (MIT), htm (Apache-2.0) and
Apache ECharts (Apache-2.0).

ecoinvent and Agribalyse are licensed: only people covered by an ecoinvent licence may use the explorer on
them, and results must not be shared beyond what that licence allows. The archives and the built models stay in
`data/`, which git ignores: never commit or publish them, or the Brightway projects they come from.
