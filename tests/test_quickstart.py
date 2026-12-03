import argparse
import json
import sys
from pathlib import Path, PurePosixPath

from lca_viewer.quickstart import find_datasets, run
from lca_viewer.sources import catalog, register


def test_find_datasets(tmp_path):
    assert find_datasets(tmp_path) is None
    datasets = tmp_path / "release" / "datasets"
    datasets.mkdir(parents=True)
    (datasets / "a.spold").write_text("")
    assert find_datasets(tmp_path) == datasets  # one level down
    assert find_datasets(tmp_path / "release") == datasets
    assert find_datasets(datasets) == datasets


def test_register_and_catalog(tmp_path):
    register(tmp_path, tmp_path / "cache" / "a", "A", "x|GLO")
    register(tmp_path, tmp_path / "cache" / "b", "B", None)
    register(tmp_path, tmp_path / "cache" / "a", "A2", "x|GLO")  # updated in place, order kept
    assert [m["title"] for m in json.loads((tmp_path / "catalog.json").read_text())] == ["A2", "B"]
    models = catalog(tmp_path)
    assert models[0] == {"path": str((tmp_path / "cache" / "a").resolve()), "title": "A2", "default_root": "x|GLO"}
    assert models[1]["default_root"] is None
    assert catalog(tmp_path / "nothing") == []


def test_setup_only_records_the_python(tmp_path):
    record = tmp_path / "data" / "python.txt"
    run(argparse.Namespace(data=str(tmp_path / "data")))
    assert record.read_text(encoding="utf-8").splitlines() == [sys.executable]
    assert not (tmp_path / "data" / "catalog.json").exists()
    run(argparse.Namespace(data=str(tmp_path / "data"), own=True))
    assert record.read_text(encoding="utf-8").splitlines() == [sys.executable, "own"]


def scripts():
    """The start scripts' modules (not part of the package)."""
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    import bootstrap
    import launch

    return bootstrap, launch


def installed_app(tmp_path, monkeypatch):
    """A folder whose app is installed: ``(bootstrap, launch, its .venv's Python)``, probing faked."""
    bootstrap, launch = scripts()
    monkeypatch.setattr(bootstrap, "ROOT", tmp_path)
    monkeypatch.setattr(bootstrap, "LAST", tmp_path / "python.txt")
    python = bootstrap.venv_python()
    python.parent.mkdir(parents=True)
    python.write_text("")
    monkeypatch.setattr(bootstrap, "probe", lambda p: ((3, 12), tmp_path / "src"))
    return bootstrap, launch, python


def test_launcher_sets_up_only_when_needed(tmp_path, monkeypatch):
    bootstrap, launch, python = installed_app(tmp_path, monkeypatch)
    calls = []

    def fake_setup(args):
        calls.append(("setup", args))
        bootstrap.LAST.write_text(str(python), encoding="utf-8")
        return 0

    class Server:  # the app started in the background: it stops (the last tab closed) at once
        pid = 1234

        def wait(self):
            calls.append(("stopped",))

    def start(python, serve_args):
        calls.append(("serve", serve_args))
        return Server()

    monkeypatch.setattr(bootstrap, "main", fake_setup)
    monkeypatch.setattr(bootstrap, "sync", lambda: calls.append(("sync",)) or 0)
    monkeypatch.setattr(launch, "app_answers", lambda url: 1234)
    monkeypatch.setattr(launch, "running_app", lambda: None)
    monkeypatch.setattr(launch, "start_in_background", start)
    monkeypatch.setattr(launch, "wait_until_ready", lambda server: "http://localhost:8800")

    assert launch.main(["--port", "8800"]) == 0  # not set up: setup, then serve with the arguments
    assert calls == [("setup", []), ("serve", ["--port", "8800"]), ("stopped",)]  # the window waits for the app
    calls.clear()
    assert launch.main([]) == 0  # set up: .venv brought to uv.lock, then serve
    assert calls == [("sync",), ("serve", []), ("stopped",)]
    calls.clear()
    assert launch.main(["setup", "--yes"]) == 0  # again on request
    assert calls == [("setup", ["--yes"]), ("serve", []), ("stopped",)]


def test_launcher_from_the_start_menu_shows_only_the_app(tmp_path, monkeypatch):
    """--no-console (the Start menu's shortcut): no terminal to keep open, a window on an app
    already running, a terminal only for a setup."""
    bootstrap, launch, python = installed_app(tmp_path, monkeypatch)
    calls = []

    class Server:
        pid = 1234

        def wait(self):
            calls.append("waited")

    monkeypatch.setattr(launch, "NO_CONSOLE", True)
    monkeypatch.setattr(bootstrap, "sync", lambda: 0)
    monkeypatch.setattr(launch, "app_answers", lambda url: 1234)
    monkeypatch.setattr(launch, "start_in_background", lambda python, args: calls.append("serve") or Server())
    monkeypatch.setattr(launch, "wait_until_ready", lambda server: "http://localhost:8765")
    monkeypatch.setattr(launch, "open_window", lambda url: calls.append(("window", url)))
    monkeypatch.setattr(launch.subprocess, "Popen", lambda command, **options: calls.append(("terminal", command)))

    monkeypatch.setattr(launch, "running_app", lambda: None)
    assert launch.main([]) == 0
    # never set up: lca_explorer.cmd in a terminal of its own, which sets up
    assert calls == [("terminal", ["cmd", "/c", str(launch.ROOT / "lca_explorer.cmd")])]
    calls.clear()
    bootstrap.LAST.write_text(str(python), encoding="utf-8")
    assert launch.main([]) == 0
    assert calls == ["serve"]  # the server opens the window; nothing waits for it to stop
    calls.clear()
    monkeypatch.setattr(launch, "running_app", lambda: (8765, 1234))
    assert launch.main([]) == 0
    assert calls == [("window", "http://localhost:8765")]


def test_start_menu_shortcut_runs_the_launcher_with_uvw(tmp_path, monkeypatch):
    bootstrap, _ = scripts()
    uv = tmp_path / "bin" / "uv.exe"
    uv.parent.mkdir()
    uv.write_text("")
    (tmp_path / "bin" / "uvw.exe").write_text("")
    monkeypatch.setattr(bootstrap, "find_uv", lambda: str(uv))
    monkeypatch.setenv("APPDATA", str(tmp_path / "appdata"))
    scripts_run = []
    monkeypatch.setattr(bootstrap.subprocess, "run", lambda command, **options: scripts_run.append(command[-1])
                        or argparse.Namespace(returncode=0, stderr=""))
    link = bootstrap.start_menu_shortcut()
    assert link == tmp_path / "appdata" / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "LCA Explorer.lnk"
    script, = scripts_run
    assert f"$s.TargetPath = '{tmp_path / 'bin' / 'uvw.exe'}'" in script
    assert 'launch.py" --no-console' in script
    assert "static\\icon.ico" in script.replace("/", "\\")
    (tmp_path / "bin" / "uvw.exe").unlink()  # an uv without uvw
    try:
        bootstrap.start_menu_shortcut()
        raise AssertionError("no shortcut without uvw")
    except OSError:
        pass


def test_launcher_runs_only_this_folder_or_a_chosen_python(tmp_path, monkeypatch):
    bootstrap, launch, python = installed_app(tmp_path, monkeypatch)
    assert launch.app_python() == (None, False)  # never set up
    other = tmp_path / "conda" / "python"  # as an earlier version recorded it: set up again
    other.parent.mkdir()
    other.write_text("")
    bootstrap.LAST.write_text(f"{other}\n", encoding="utf-8")
    assert launch.app_python() == (None, False)
    bootstrap.LAST.write_text(f"{other}\nown\n", encoding="utf-8")  # chosen with setup --python
    assert launch.app_python() == (other, True)
    bootstrap.LAST.write_text(f"{python}\n", encoding="utf-8")
    assert launch.app_python() == (python, False)
    monkeypatch.setattr(bootstrap, "probe", lambda p: ((3, 12), tmp_path / "copy" / "src"))
    assert launch.app_python() == (None, False)  # a .venv copied from another folder
    reinstalled = []
    monkeypatch.setattr(bootstrap, "install_into", lambda p: reinstalled.append(p) or 0)
    assert launch.update(other, own=True) and reinstalled == [other]


def test_setup_installs_into_the_folder_or_the_chosen_python(tmp_path, monkeypatch):
    bootstrap, _, python = installed_app(tmp_path, monkeypatch)
    calls = []
    monkeypatch.setattr(bootstrap, "sync", lambda: calls.append("sync") or 0)
    monkeypatch.setattr(bootstrap, "install_into", lambda p: calls.append(("install", p)) or 0)
    monkeypatch.setattr(bootstrap, "add_command", lambda: calls.append("command"))
    monkeypatch.setattr(bootstrap, "add_shortcut", lambda: None)  # tested on its own
    monkeypatch.setattr(bootstrap.subprocess, "run",
                        lambda command, **options: calls.append(command) or argparse.Namespace(returncode=0))
    assert bootstrap.main(["--yes"]) == 0
    assert calls == ["sync", [str(python), "-m", "lca_viewer.cli", "setup"], "command"]
    calls.clear()
    own = tmp_path / "own" / "python"
    assert bootstrap.main(["--python", str(own), "--yes"]) == 0
    assert calls == [("install", own), [str(own), "-m", "lca_viewer.cli", "setup", "--own"], "command"]


def test_probe_finds_the_folder_the_app_is_installed_from(tmp_path):
    bootstrap, _ = scripts()
    version, source = bootstrap.probe(sys.executable)  # the environment of `uv run`: this folder's code
    assert version == sys.version_info[:2]
    assert bootstrap.runs_this_folder((version, source)), source
    assert bootstrap.probe(tmp_path / "nothing") is None


def test_start_environment_has_no_other_code(monkeypatch):
    bootstrap, _ = scripts()
    names = {"PYTHONPATH", "PYTHONHOME", "VIRTUAL_ENV", "UV_PROJECT_ENVIRONMENT"}
    for name in names:
        monkeypatch.setenv(name, "elsewhere")
    assert not names & set(bootstrap.env_vars())


def test_lca_explorer_command(tmp_path):
    import os

    bootstrap, _ = scripts()

    if os.name == "nt":  # PATH compares folders without case, with or without the final backslash
        assert bootstrap.with_folder(r"C:\a;C:\b", r"C:\app") == r"C:\app;C:\a;C:\b"
        assert bootstrap.with_folder(r"C:\a;c:\APP\;", r"C:\app") is None
        assert bootstrap.with_folder("", r"C:\app") == r"C:\app"
    command = bootstrap.write_unix_command(tmp_path / "bin", PurePosixPath("/home/me/LCA Explorer"))
    text = command.read_text(encoding="utf-8")
    assert text.startswith("#!/bin/sh\n") and "exec sh '/home/me/LCA Explorer/lca_explorer.cmd' \"$@\"" in text


def test_one_brightway_folder(tmp_path, monkeypatch):
    from lca_viewer.sources import brightway_dir, brightway_dirs, default_brightway_dir

    monkeypatch.setenv("BRIGHTWAY2_DIR", str(tmp_path / "bw"))
    assert brightway_dir() == (tmp_path / "bw").resolve()
    assert brightway_dirs() == [{"label": "BRIGHTWAY2_DIR", "path": str((tmp_path / "bw").resolve())}]
    monkeypatch.delenv("BRIGHTWAY2_DIR")
    assert brightway_dir() == default_brightway_dir().expanduser().resolve()  # as bw2data picks it
    assert brightway_dirs()[0]["label"] == "Brightway default folder"


def test_first_launch_creates_the_brightway_folder(tmp_path, monkeypatch):
    import pytest

    pytest.importorskip("bw2data")
    from lca_viewer.cli import init_brightway
    from lca_viewer.sources import brightway_projects

    folder = tmp_path / "new" / "bw"  # does not exist yet: bw2data would refuse it
    monkeypatch.setenv("BRIGHTWAY2_DIR", str(folder))
    init_brightway()
    assert [(p["name"], p["twofive"]) for p in brightway_projects(folder)] == [("default", True)]
    stamp = (folder / "projects.db").stat().st_mtime_ns
    init_brightway()  # done once
    assert (folder / "projects.db").stat().st_mtime_ns == stamp
