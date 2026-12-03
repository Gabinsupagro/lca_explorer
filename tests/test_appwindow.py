"""The app in a window of its own: the browser's --app window, the manifest and icons of the page."""

import json
from pathlib import Path

from lca_viewer import appwindow

STATIC = Path(appwindow.__file__).parent / "static"


def test_window_of_a_chromium_browser_else_a_tab(monkeypatch):
    opened = []
    monkeypatch.setattr(appwindow.subprocess, "Popen", lambda command, **options: opened.append(command))
    monkeypatch.setattr(appwindow.webbrowser, "open", lambda url: opened.append(("tab", url)))
    monkeypatch.setattr(appwindow, "find_browser", lambda: r"C:\chrome.exe")
    appwindow.open_window("http://localhost:8765")
    assert opened == [[r"C:\chrome.exe", "--app=http://localhost:8765"]]
    opened.clear()
    monkeypatch.setattr(appwindow, "find_browser", lambda: None)
    appwindow.open_window("http://localhost:8765")
    assert opened == [("tab", "http://localhost:8765")]


def test_browser_found_by_its_path(monkeypatch, tmp_path):
    if appwindow.os.name != "nt":
        return
    chrome = tmp_path / "Google" / "Chrome" / "Application" / "chrome.exe"
    chrome.parent.mkdir(parents=True)
    chrome.write_text("")
    monkeypatch.setattr(appwindow, "_registered", lambda name: None)
    for name in ("PROGRAMFILES", "PROGRAMFILES(X86)"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    assert appwindow.find_browser() == str(chrome)


def test_page_has_a_manifest_and_its_icons():
    page = (STATIC / "index.html").read_text(encoding="utf-8")
    assert '<link rel="manifest" href="/static/manifest.json">' in page
    manifest = json.loads((STATIC / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["display"] == "standalone" and manifest["scope"] == "/" and manifest["start_url"] == "/"
    for icon in manifest["icons"]:
        assert (STATIC / icon["src"].removeprefix("/static/")).read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    assert (STATIC / "icon.ico").read_bytes()[:4] == b"\x00\x00\x01\x00"
