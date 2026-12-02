"""The *Projects* dialog: a project's processes, flows and impact methods in subsections, *Refresh* on the folder's
line, the filter box shown and hidden."""

import json
import shutil
import subprocess

import pytest
from page_source import APP, body

from lca_viewer.server import STATIC

CSS = (STATIC / "style.css").read_text(encoding="utf-8")


def run_node(script: str):
    result = subprocess.run(["node", "-e", script], capture_output=True, text=True, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def between(start: str, end: str) -> str:
    first = APP.index(start)
    return APP[first:APP.index(end, first)]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_a_biosphere_database_has_flows_and_no_processes():
    script = between("const isBiosphere = ", "\n") + "\n" + between("const technosphereOf = ", "// An impact model asked for") + """
const project = { databases: [
  { name: "ecoinvent", processes: 20, flows: 0 }, { name: "biosphere3", processes: 0, flows: 4000 },
  { name: "mine, with a flow", processes: 2, flows: 1 }, { name: "empty", processes: 0, flows: 0 } ] };
console.log(JSON.stringify([technosphereOf(project).map((d) => d.name), biosphereOf(project).map((d) => d.name)]));
"""
    # an empty database stays in the list: it can still be renamed or removed there
    assert run_node(script) == [["ecoinvent", "mine, with a flow", "empty"], ["biosphere3"]]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_impact_model_asked_for_is_taken_once_by_its_project():
    script = """
const kept = {};
const sessionStorage = { setItem: (k, v) => { kept[k] = v; }, getItem: (k) => kept[k] ?? null, removeItem: (k) => { delete kept[k]; } };
let PROJECT = "other";
""" + between("const MODEL_TO_OPEN = ", "function takeModelToOpen(") + body("takeModelToOpen").split("\n// Why a project")[0] + """
keepModelToOpen("toy", ["toy", "gwp"]);
const out = [takeModelToOpen()];
PROJECT = "toy";
out.push(takeModelToOpen(), takeModelToOpen());
console.log(JSON.stringify(out));
"""
    assert run_node(script) == [None, ["toy", "gwp"], None]


def test_a_project_lists_its_resources_by_type_in_subsections():
    dialog = body("ProjectsDialog")
    assert 'technosphereOf(q).map((d) => ({ p: q, d, part: "processes" }))' in dialog
    assert 'biosphereOf(q).map((d) => ({ p: q, d, part: "flows" }))' in dialog
    assert "return [projectSection(q), ...partSections(q, mine, filtering)];" in dialog
    # nested under their project, the impact models under their impact method
    assert "parent: q.name, depth: 1" in dialog and 'parent: partKey(q.name, "methods"), depth: 2' in dialog
    label = body("PartLabel")
    for words in ('"Processes", "technosphere database"', '"Flows", "biosphere database"', '"Impact methods", "impact model"'):
        assert words in label, words
    # in place of the entries of the project's menu
    for gone in ('label: "Biosphere databases…"', 'label: "Impact methods…"', "<${BiosphereView}", "<${MethodsView}"):
        assert gone not in APP, gone
    assert ".project-view" not in CSS


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_processes_show_at_first_the_other_subsections_folded():
    script = between("const partKey = ", "\n\n") + """
console.log(JSON.stringify([["p", "processes"], ["p", "flows"], ["p", "methods"], ["p", "methods", "EF v3.1"]]
  .map((k) => foldedPart(partKey(...k)))));
"""
    assert run_node(script) == [False, True, True, True]


def test_a_project_with_no_row_is_listed_all_the_same():
    dialog = body("ProjectsDialog")
    # unfiltered, every project is a section; filtered, those with a row kept or named by the words
    assert "if (filtering && !mine.length && !named && !forced(q)) return [];" in dialog
    assert "count: q.twofive ? html`<${ProjectContents} project=${q} />`" in dialog
    contents = body("ProjectContents")
    for words in ('ProcessIcon, technosphereOf(p).length, "technosphere database"', '"biosphere database"', 'p.impact_methods, "impact method"'):
        assert words in contents, words
    # icons and numbers only: the words are in the tooltip
    assert "title=${plural(held, noun)}" in contents and "<${Icon} />${count(held)}</span>" in contents


def test_the_subsections_add_and_manage_their_resources():
    dialog = body("ProjectsDialog")
    # the databases keep their lock and options; Processes adds a database, Flows and Impact methods those of the repository
    assert "lockButton(r.p, r.d)" in dialog and "items=${dbOptions(r.p, r.d)}" in dialog
    assert 'addButton("Add database…", { kind: "add", project: q.name })' in dialog
    assert 'addButton("Add biosphere and impact methods…", { kind: "add", project: q.name, source: "repository" })' in dialog
    # the impact models are read when Impact methods is unfolded
    assert 'isFolded(partKey(q.name, "methods"))' in dialog and "/api/brightway/project-methods" in dialog
    # a model's window: at once in the project shown, else the notice under its row says what opens it
    assert "onOpen=${(r) => r.model && activate(r)}" in dialog and "<${ModelNotice}" in dialog
    notice = body("ModelNotice")
    assert "needs its project open" in notice and "onOpen(missing ? null : model)" in notice


def test_an_impact_model_window_opens_from_the_dialog():
    app = body("App")
    assert "onModel=${openModelByName}" in app and "takeModelToOpen()" in app
    assert "windowsApi.open({ category })" in app


def test_refresh_is_on_the_line_of_the_folder():
    dialog = body("ProjectsDialog")
    folder = dialog[dialog.index('class="view-group load-folder"'):dialog.index("<section>")]
    heading = dialog[dialog.index('class="load-head-tools"'):dialog.index("</h3>")]
    assert "<${RefreshIcon} />" in folder and "listProjects(folder, true)" in folder
    # shown also with Other folder… chosen, before the form of the folder typed
    assert folder.index("<${RefreshIcon} />") < folder.index("!isKnown")
    assert "RefreshIcon" not in heading and "<${FilterIcon} />" in heading


def test_the_filter_box_of_the_projects_is_hidden_until_asked_for():
    dialog = body("ProjectsDialog")
    assert 'loadPreference("projectsFilter", "0") === "1"' in dialog and 'savePreference("projectsFilter"' in dialog
    assert "filter=${true} filterOff=${!filterShown}" in dialog
    listed = body("ListView")
    # hidden: no box nor toolbar, and nothing they hold filters the rows
    assert "const tests = filterOff ? [] : [textTest, conditionTest].filter(Boolean);" in listed
    assert "const showFilter = !filterOff" in listed
