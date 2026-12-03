"""Start LCA Explorer, setting it up first if that was never done.

Run by lca_explorer.cmd through ``uv run --no-project``, with a Python of uv's that has nothing
installed, so it uses the standard library only.

    lca_explorer.cmd              set up if needed, then start the app and open the browser
    lca_explorer.cmd setup        run the setup again
    lca_explorer.cmd setup --python PATH
                                  install the app into an environment of yours, and run it there
    lca_explorer.cmd shortcut     add LCA Explorer to the Start menu (Windows)
    lca_explorer.cmd --port 8800  other arguments go to ``lca-viewer serve``

Before each start, the app's environment (``.venv``) is brought to ``uv.lock``, so that an update
of the folder needs no setup.

The app runs in the background, its output in data/server.log, and stops when its last browser
tab closes. The terminal stays open while it runs, to show its address and process id (PID), and
closes by itself once the app stops; closing it earlier leaves the app running.
Started again while it runs, lca_explorer opens a window on it instead.

The app opens in a window of its own (Chrome or Edge, ``lca_viewer.appwindow``); ``--tab`` opens a
tab of the default browser instead.

Started with ``--no-console`` (by ``uvw``: the Start menu's LCA Explorer, which the setup adds on Windows),
nothing shows but the app's window: no terminal, and none for the update of ``.venv``. If the app
is not set up yet, lca_explorer.cmd opens in a terminal to do it; if it fails to start, a message
box says why.
"""

import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(1, str(ROOT / "src"))

import bootstrap  # noqa: E402  (same folder)
from lca_viewer.appwindow import open_window  # noqa: E402  (standard library only)

# --no-console: started by uvw from the Start menu, where nobody reads a console
NO_CONSOLE = False

LOG = ROOT / "data" / "server.log"
PORTS = range(8765, 8815)  # where ``lca-viewer serve`` looks for a free port


def app_answers(url):
    """The process id of LCA Explorer, started by lca_explorer (it stops with its tabs), when it
    answers at ``url`` (127.0.0.1, not localhost: Windows tries IPv6 first, where the server is not);
    None if it does not ("?" for a server too old to say its process id)."""
    try:
        with urllib.request.urlopen(url + "/api/app", timeout=0.5) as r:
            info = json.loads(r.read().decode("utf-8"))
        return info.get("pid", "?") if info.get("stops_with_browser") is True else None
    except (OSError, ValueError, AttributeError):  # nothing there, or another program
        return None


def port_used(port) -> bool:
    """Whether a program listens on ``port``: binding it fails (at once, whereas on Windows asking a
    port where nothing listens takes a second)."""
    import socket

    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", port))
        except OSError:
            return True
    return False


def running_app():
    """The port and process id of an LCA Explorer that lca_explorer started and that still runs,
    or None."""
    for port in PORTS:
        pid = app_answers("http://127.0.0.1:%d" % port) if port_used(port) else None
        if pid is not None:
            return port, pid
    return None


def start_in_background(python, serve_args):
    """``lca-viewer serve --open`` with no window, writing to :data:`LOG`; closing the terminal
    does not stop it."""
    env = bootstrap.env_vars(python)
    env.update(PYTHONUNBUFFERED="1", PYTHONIOENCODING="utf-8")
    LOG.parent.mkdir(parents=True, exist_ok=True)
    log = open(LOG, "w", encoding="utf-8")
    options = dict(cwd=ROOT, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
    command = [str(python), "-m", "lca_viewer.cli", "serve", "--open"] + serve_args
    try:
        if os.name != "nt":
            return subprocess.Popen(command, start_new_session=True, **options)
        # A hidden console of its own, not this terminal's (the imports it runs get no window either);
        # out of the terminal's job too when allowed, so that closing the terminal leaves it running
        flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            return subprocess.Popen(command, creationflags=flags | subprocess.CREATE_BREAKAWAY_FROM_JOB, **options)
        except OSError:
            return subprocess.Popen(command, creationflags=flags, **options)
    finally:
        log.close()


def log_text() -> str:
    try:
        return LOG.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def wait_until_ready(server):
    """The address the server answers at, once it does; None if it stopped first."""
    while server.poll() is None:
        found = re.search(r"serving (http://\S+?):(\d+)", log_text())
        if found and app_answers("http://127.0.0.1:" + found.group(2)) is not None:
            return "http://localhost:" + found.group(2)
        time.sleep(0.3)
    return None


def app_python():
    """``(python, own)`` of the installed app, from the last setup; ``(None, False)`` if there is
    none, or if it is not one this launcher runs: the record of an earlier version (a conda
    environment) or of another folder."""
    python, own = bootstrap.recorded()
    if python is None or not python.exists():
        return None, False
    if not own and not bootstrap.same_path(python, bootstrap.venv_python()):
        return None, False
    info = bootstrap.probe(python)
    installed = info is not None and info[1] is not None
    # The folder's .venv must run the folder's code; the user's environment is given it before a start (update)
    return (python, own) if installed and (own or bootstrap.runs_this_folder(info)) else (None, False)


def update(python, own) -> bool:
    """Before a start: the app's environment brought to uv.lock, or the user's one given this
    folder's code if it runs another folder's. False if the app cannot start."""
    if not own:
        if bootstrap.sync():
            print("\nThe packages could not be updated (see above): starting with those installed.")
        return True
    if bootstrap.runs_this_folder(bootstrap.probe(python)):
        return True
    print("%s runs the app of another folder: installing this one." % python)
    return bootstrap.install_into(python) == 0


def tell(text):
    """A message box, when there is no console to print ``text`` to."""
    if NO_CONSOLE and os.name == "nt":
        import ctypes

        ctypes.windll.user32.MessageBoxW(None, text, "LCA Explorer", 0x10)


def main(args) -> int:
    if args[:1] == ["shortcut"]:
        try:
            print("Added %s: it starts LCA Explorer in a window of its own." % bootstrap.start_menu_shortcut())
        except (OSError, KeyError) as e:
            print("The Start menu shortcut could not be added: %s" % e)
            return 1
        return 0
    python, own = app_python()
    if NO_CONSOLE and python is None:  # the setup asks questions: in a terminal
        subprocess.Popen(["cmd", "/c", str(ROOT / "lca_explorer.cmd")], cwd=ROOT,
                         creationflags=subprocess.CREATE_NEW_CONSOLE)
        return 0
    wants_setup = args[:1] == ["setup"]
    serve_args = [] if wants_setup else args
    just_set_up = python is None or wants_setup
    if just_set_up:
        if python is None:
            print("LCA Explorer is not set up yet: setting it up first.\n")
        if bootstrap.main(args[1:] if wants_setup else []):
            return 1
        python, own = app_python()
        if python is None:
            print("\nThe setup did not finish: run lca_explorer again to resume it.")
            return 1
    if not serve_args:
        running = running_app()
        if running:
            url = "http://localhost:%d" % running[0]
            print("LCA Explorer is already running (port %d, PID %s): opening it at %s" % (running + (url,)))
            open_window(url)
            return 0
    if not just_set_up and not update(python, own):
        return 1
    print("\nLCA Explorer will open in a window of its own...")
    server = start_in_background(python, serve_args)
    try:
        url = wait_until_ready(server)
    except KeyboardInterrupt:
        server.terminate()
        return 0
    if url is None:
        lines = log_text().strip().splitlines()
        print("LCA Explorer stopped while starting:\n")
        print("\n".join(lines[-25:]) or "(no output)")
        print("\nThe whole log: %s" % LOG)
        tell("LCA Explorer stopped while starting:\n\n%s\n\nThe whole log: %s" % ("\n".join(lines[-12:]), LOG))
        return 1
    port = url.rsplit(":", 1)[1]
    # The app's own process id: on Windows a .venv's python.exe starts another process, which serves
    pid = app_answers("http://127.0.0.1:" + port) or server.pid
    print("LCA Explorer is running at %s (port %s, PID %s); its log: %s" % (url, port, pid, LOG))
    print("It stops when you close its window, and this terminal then closes by itself.")
    print("This terminal only shows where the app runs: closing it does not stop the app.")
    if NO_CONSOLE:
        return 0
    try:
        server.wait()
    except KeyboardInterrupt:  # Ctrl+C here leaves the app running, like closing the window
        return 0
    return 0


if __name__ == "__main__":
    argv = sys.argv[1:]
    if "--no-console" in argv:
        argv.remove("--no-console")
        NO_CONSOLE = True
        if sys.stdout is None:  # no console at all, rather than a hidden one
            sys.stdout = sys.stderr = open(os.devnull, "w")
            bootstrap.NO_WINDOW = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {}
    sys.exit(main(argv))
