"""The *Projects* dialog: technosphere databases apart from biosphere databases and impact methods, *Refresh* on the
folder's line, the filter box shown and hidden."""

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


def test_the_list_shows_technosphere_databases_and_every_project():
    dialog = body("ProjectsDialog")
    assert "ranked.flatMap((q) => technosphereOf(q)" in dialog
    # a project with biosphere databases only has no row: it is listed all the same
    assert "!technosphereOf(section.project).length" in dialog
    # its header says what it holds, folded or not
    assert "<${ProjectContents} project=${q} />" in dialog and 'count: "",' in dialog
    contents = body("ProjectContents")
    for words in ('"database"', '"biosphere database"', '"impact model"'):
        assert words in contents, words


def test_biosphere_databases_and_impact_methods_are_in_the_project_menu():
    dialog = body("ProjectsDialog")
    assert 'label: "Biosphere databases…"' in dialog and 'label: "Impact methods…"' in dialog
    assert "<${BiosphereView}" in dialog and "<${MethodsView}" in dialog
    biosphere = body("BiosphereView")
    # the actions their rows had: lock, rename and remove; and adding one
    assert "lockButton(p, d)" in biosphere and "items=${options(p, d)}" in biosphere
    assert "Add biosphere and impact methods…" in biosphere
    assert 'source: "repository"' in dialog
    methods = body("MethodsView")
    assert "<${ImpactModelList} rows=${rows}" in methods and "/api/brightway/project-methods" in methods
    assert "needs its project open" in methods and "onOpen(wanted)" in methods
    for kind in ("biosphere", "methods"):
        assert f'kind="{kind}"' in APP and f".project-view.{kind}" in CSS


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
