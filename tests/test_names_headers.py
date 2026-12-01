"""Names in windows: long names on tabs and window headers, the process icon, the header line of the process and flow
windows (Settings › Names) and the fields the server offers it."""

import json
import pickle
import re
import shutil
import sqlite3
import subprocess

import pytest

from lca_viewer import sources
from lca_viewer.server import STATIC, create_app

from page_source import APP, body  # noqa: E402,F401
from test_flows import flows_model  # noqa: E402,F401  (a fixture)

CSS = (STATIC / "style.css").read_text(encoding="utf-8")


def rule(selector: str) -> str:
    """The declarations of the first rule of the stylesheet written for ``selector`` alone."""
    found = re.search(rf"^{re.escape(selector)} \{{([^}}]*)\}}", CSS, re.M)
    assert found, selector
    return found.group(1)


def test_a_long_name_stays_inside_its_tab():
    # the icon and the × keep their size; the title is cut before the grey part, which is cut too
    assert "flex: none" in rule(".pane-tab .close") and "flex: none" in rule(".pane-tab > svg")
    for selector in [".pane-tab-title", ".pane-tab .loc"]:
        declared = rule(selector)
        assert "text-overflow: ellipsis" in declared and "overflow: hidden" in declared, selector
        assert "flex: none" not in declared, selector
    # the focused tab wraps its title on a few lines only, and leaves room for the +
    assert "-webkit-line-clamp: 3" in rule(".pane.window-focus .pane-tab.active .pane-tab-title")
    assert "max-width: min(480px, calc(100% - 36px))" in rule(".pane.window-focus .pane-tab.active")
    # more tabs than the bar holds: it scrolls, the + stays, the active tab is brought into view
    assert "overflow: auto hidden" in rule(".pane-tabs")
    assert re.search(r"\.pane-tabs \.new-tab \{[^}]*position: sticky; right: 0", CSS)
    pane = body("PaneView")
    assert "useActiveTabInView(bar, " in pane and "onWheel=${scrollTabs}" in pane
    assert "title=${tabTip(titles[id])}" in pane


def test_a_long_name_stays_inside_its_window_header():
    assert "min-width: 0" in rule(".window-title-lines") and "overflow-wrap: anywhere" in rule(".window-title-lines")
    assert "-webkit-line-clamp: 3" in rule(".window-header .clamped")
    assert "flex: none" in rule(".window-header-icons")
    header = body("WindowHeader")
    # the name and the header line are cut, whole in their tooltips; the chips are outside what is cut
    assert 'class="window-name-text clamped"' in header and "title=${head.tip ?? plainText(head.name)}" in header
    assert "</span>${head.chips}</div>" in header
    assert 'class="window-subtitle muted clamped" title=${plainText(head.subtitle)}' in header
    assert "tip: [names.main, names.qual]" in body("flowHead")


def test_processes_have_a_kind_icon():
    assert "color: var(--kind-process)" in rule(".process-icon")
    assert 'kindOfTitle(titles[id]) === "process" && html`<${ProcessIcon} />`' in body("PaneView")
    for name in ["ProcessWindow", "DatasetWindow"]:
        assert "mark: html`<${ProcessIcon} size=${13} />`" in body(name), name


def test_the_header_lines_are_set_in_names():
    editor = body("RecipeEditor")
    assert 'field("header", "Header line")' in editor and 'field("flowHeader", "Header line")' in editor
    settings = body("NameSettings")
    assert "/api/header-fields${from}" in settings and "recorded=${recorded}" in settings
    # Default settings resets the whole recipe, the header lines included
    assert "picks.setNaming({ recipe: { ...DEFAULT_RECIPE } })" in body("SettingsDialog")
    assert "subtitle: flowHeaderLine(info)" in body("flowHead")
    assert "processHeaderLine(info, production)" in body("ProcessWindow")


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_header_lines_default_to_todays_and_leave_out_empty_values():
    start = APP.index("const RECIPE_TOKENS")
    end = APP.index("\nfunction chartItems(")
    script = APP[start:end] + """
const UNITS = { kilogram: "kg" };
const unit = (u) => UNITS[u] || u;
const out = {};
const market = { name: "market for wheat", reference_product: "wheat", location: "GLO", unit: "kilogram",
  activity_type: "market activity", isic: "0111", "classification.HS": "1001", location_name: "Global",
  details: { comment: "line one\\nline two", "time period": "2010-2020", authors: { entry: "A. Author", empty: "" },
    classifications: [["ISIC rev.4", "0111"]], year: 2020 } };
const flow = { name: "Carbon dioxide", compartment: "air", subcompartment: "", unit: "kilogram", resource: false,
  type: "emission", location: null, id: "7", description: { cas: "000124-38-9", synonyms: ["CO2", "carbonic acid gas"] },
  fields: { "chemical group": "gases" } };
const at = (header) => ({ recipe: { header } }), flows = (flowHeader) => ({ recipe: { flowHeader } });
out.process = processHeaderLine(market, null);
out.bare = processHeaderLine({ ...market, activity_type: null }, null);
out.flow = flowHeaderLine(flow);
out.resource = flowHeaderLine({ ...flow, resource: true, unit: "" });
// a part with all its tokens empty is dropped with its words; an empty token leaves no brackets nor separator
out.dropped = processHeaderLine(market, null, at("CPC {cpc} \\u00b7 {product} ({missing}) \\u00b7 {missing} | {isic} \\u00b7 fixed"));
out.fields = processHeaderLine(market, { "production volume": 12.5 },
  at("{HS} \\u00b7 {location name} \\u00b7 {time period} \\u00b7 {comment} \\u00b7 {authors} \\u00b7 {year} \\u00b7 {production volume}"));
out.pairs = processHeaderLine(market, null, at("{classifications}"));
out.inherited = processHeaderLine(market, null, at("{constructor} \\u00b7 {toString}"));
out.flowFields = flowHeaderLine(flow, flows("{substance} \\u00b7 {CAS number} \\u00b7 {synonyms} \\u00b7 {chemical group} \\u00b7 {type} \\u00b7 {location} \\u00b7 {id}"));
out.none = processHeaderLine(market, null, at(""));
// a name display saved before the header lines has the default ones
out.saved = processHeaderLine(market, null, { recipe: { main: "{name}" } });
out.same = sameRecipe(DEFAULT_RECIPE, { ...DEFAULT_RECIPE, header: "{name}" });
out.tokens = headerTokens("process", ["name", "reference_product", "activity_type", "classification.HS", "location_name", "time period", "odd{name}"]);
out.flowTokens = headerTokens("flow", ["name", "cas", "chemical group"]);
console.log(JSON.stringify(out));
"""
    result = subprocess.run(["node", "-e", script], capture_output=True, text=True, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    out = json.loads(result.stdout)
    assert out["process"] == out["saved"] == "market activity · wheat · kg"
    assert out["bare"] == "wheat · kg"
    assert out["flow"] == "Flow · emission · kg"
    assert out["resource"] == "Flow · resource"
    assert out["dropped"] == "wheat · 0111 · fixed"
    assert out["fields"] == "1001 · Global · 2010-2020 · line one line two · entry: A. Author · 2020 · 12.5"
    assert out["pairs"] == "ISIC rev.4: 0111"
    assert out["inherited"] == "" and out["none"] == ""
    assert out["flowFields"] == "Carbon dioxide · 000124-38-9 · CO2, carbonic acid gas · gases · emission · 7"
    assert out["same"] is True
    assert out["tokens"] == ["type", "product", "unit", "name", "location", "database", "HS", "location name", "time period"]
    assert out["flowTokens"] == ["substance", "compartment", "subcompartment", "kind", "unit", "CAS number", "chemical group"]


def test_the_server_lists_every_field_recorded(flows_model):  # noqa: F811
    from fastapi.testclient import TestClient

    flows_model.details = [{"comment": "a market", "activity type": "market activity"}, {"time period": "2010"}, {}]
    flows_model.exchanges = [(0, "production", 0, {"amount": 1.0, "comment": "c", "production volume": 3.0, "input": ["d", "c"]}),
                             (1, "technosphere", 0, {"amount": 1.0, "other": "not a field of the product"})]
    flows_model.flows["type"] = ["emission"] * 5
    flows_model.flows["cas"] = ["000124-38-9", None, None, None, None]
    client = TestClient(create_app(flows_model))
    found = client.get("/api/header-fields").json()
    assert found["process"] == ["name", "reference_product", "location", "unit", "database", "code", "location_name",
                                "comment", "production volume", "time period"]
    assert not {"other", "activity type", "input"} & set(found["process"])
    assert found["flow"] == ["name", "compartment", "subcompartment", "unit", "type", "cas"]
    flow = client.get("/api/flow/0").json()
    assert flow["type"] == "emission" and flow["fields"] == {} and flow["description"]["cas"] == "000124-38-9"
    # a project that cannot be read: the fields of the model alone
    missing = client.get("/api/header-fields", params={"folder": "nowhere", "project": "none"})
    assert missing.status_code == 200 and "cas" in missing.json()["flow"]


def test_the_other_fields_of_flows_are_read_from_their_project(tmp_path, monkeypatch):
    database = tmp_path / "lci" / "databases.db"
    database.parent.mkdir()
    records = {1: {"name": "CO2", "unit": "kg", "CAS number": "000124-38-9", "chemical group": "gases", "empty": ""},
               2: {"name": "Water", "properties": {"density": 1}}, 3: {"name": "not asked", "unasked": 1}}
    con = sqlite3.connect(database)
    con.execute("CREATE TABLE activitydataset (id INTEGER PRIMARY KEY, data BLOB, location TEXT)")
    con.executemany("INSERT INTO activitydataset (id, data) VALUES (?, ?)", [(i, pickle.dumps(d)) for i, d in records.items()])
    con.commit()
    con.close()
    monkeypatch.setattr(sources, "project_dir", lambda base, project: tmp_path)
    assert sources.flow_field_names(tmp_path, "p", [1, 2]) == {"chemical group", "properties"}
    assert sources.flow_fields(records[1]) == {"chemical group": "gases"}
