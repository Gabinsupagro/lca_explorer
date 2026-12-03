"""Setup: install the app's Python and packages with uv, record it for the launcher
(``lca-viewer setup``), then make ``lca_explorer`` a command of every new terminal
(see :func:`add_command`).

The app runs in the folder's own environment, ``.venv``, with the versions of ``uv.lock`` and a
Python that uv downloads. ``--python PATH`` installs it into an environment of the user's instead
(one that has their own Brightway, say), with whatever versions fit there.

Run by launch.py (itself started by lca_explorer.cmd through ``uv run``), so it uses the standard
library only. ``--yes`` takes the default answers; other arguments are passed on to
``lca-viewer setup``.
"""

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LAST = ROOT / "data" / "python.txt"  # written by lca-viewer setup: the Python, then "own" if the user chose it
WINDOWS = os.name == "nt"
EXTRAS = ("brightway", "fast")  # "fast" is empty where Intel MKL has no package (see pyproject.toml)
YES = False  # set by main() from --yes
NO_WINDOW = {}  # set by launch.py when it has no console: the programs run here get no window either


def venv_python() -> Path:
    """The Python of the app's own environment."""
    return ROOT / ".venv" / ("Scripts/python.exe" if WINDOWS else "bin/python")


def same_path(a, b) -> bool:
    """Without following links: on macOS and Linux a .venv's Python is one to uv's."""
    return os.path.normcase(os.path.abspath(a)) == os.path.normcase(os.path.abspath(b))


def recorded():
    """``(python, own)`` from the last setup, or ``(None, False)``."""
    try:
        lines = LAST.read_text(encoding="utf-8").splitlines()
    except OSError:
        return None, False
    if not lines or not lines[0].strip():
        return None, False
    return Path(lines[0].strip()), lines[1:2] == ["own"]


def env_vars(python=None) -> dict:
    """The environment uv and the app run in: without the variables that would make them use other
    code or another environment than this folder's. A conda environment chosen with ``--python``
    on Windows also needs its DLL folders on PATH, as it is not activated."""
    env = dict(os.environ)
    for name in ("PYTHONPATH", "PYTHONHOME", "VIRTUAL_ENV", "UV_PROJECT_ENVIRONMENT"):
        env.pop(name, None)
    if WINDOWS and python is not None and (Path(python).parent / "conda-meta").is_dir():
        prefix = Path(python).parent
        env["PATH"] = os.pathsep.join([str(prefix), str(prefix / "Library" / "bin"), str(prefix / "Scripts"),
                                       env.get("PATH", "")])
    return env


def probe(python):
    """((major, minor), the folder lca_viewer is installed from or None) for a Python, or None if
    it doesn't run."""
    # A module of the package, not the package: without an __init__.py it has no file of its own
    code = ("import sys, importlib.util\n"
            "print('%d.%d' % sys.version_info[:2])\n"
            "try: print(importlib.util.find_spec('lca_viewer.cli').origin)\n"
            "except (ImportError, AttributeError): pass")
    try:
        # -I: the current folder and PYTHONPATH must not make a package look installed
        out = subprocess.run([str(python), "-I", "-X", "utf8", "-c", code], capture_output=True, text=True,
                             encoding="utf-8", env=env_vars(python), timeout=60, **NO_WINDOW)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if out.returncode:
        return None
    version, origin = (out.stdout.splitlines() + [""])[:2]
    return (tuple(int(x) for x in version.split(".")),
            Path(origin).parent.parent if origin else None)


def find_uv():
    """uv: the one running this script (``uv run`` sets UV), else on PATH, else where
    scripts/install_uv puts it."""
    name = "uv.exe" if WINDOWS else "uv"
    install_dir = os.environ.get("UV_INSTALL_DIR") or str(Path.home() / ".local" / "bin")
    candidates = [os.environ.get("UV"), shutil.which("uv"), str(Path(install_dir) / name)]
    return next((c for c in candidates if c and Path(c).is_file()), None)


def runs_this_folder(info) -> bool:
    """Whether the Python probed (:func:`probe`) imports this folder's lca_viewer."""
    return info is not None and info[1] is not None and same_path(info[1], ROOT / "src")


def sync() -> int:
    """Brings ``.venv`` to ``uv.lock`` (creating it, with its Python, the first time); nothing to
    download when it is up to date. Packages added to it by hand stay (``--inexact``)."""
    uv = find_uv()
    if uv is None:
        print("uv was not found: start the app with lca_explorer.cmd, which offers to install it.")
        return 1
    command = [uv, "sync", "--frozen", "--no-dev", "--inexact", "--managed-python"]
    for extra in EXTRAS:
        command += ["--extra", extra]
    done = subprocess.run(command, cwd=ROOT, env=env_vars(), **NO_WINDOW).returncode
    if done == 0 and not runs_this_folder(probe(venv_python())):  # a .venv moved or copied with its folder
        done = subprocess.run(command + ["--reinstall-package", "lca-viewer"], cwd=ROOT, env=env_vars(), **NO_WINDOW).returncode
    return done


def install_into(python: Path) -> int:
    """Installs this folder's lca_viewer into the user's environment of ``python``."""
    info = probe(python)
    if info is None or info[0] < (3, 10):
        print("%s doesn't run Python 3.10 or later." % python)
        return 1
    uv = find_uv()
    if uv is None:
        print("uv was not found: start the app with lca_explorer.cmd, which offers to install it.")
        return 1
    print("\nInstalling lca_viewer and its dependencies into %s..." % python)
    return subprocess.run([uv, "pip", "install", "--python", str(python), "-e", ".[%s]" % ",".join(EXTRAS)],
                          cwd=ROOT, env=env_vars(python)).returncode


def parse(argv):
    """``(--yes, the path given with --python or None, the other arguments)``."""
    yes, python, rest, args = False, None, [], list(argv)
    while args:
        arg = args.pop(0)
        if arg == "--yes":
            yes = True
        elif arg == "--python":
            if not args:
                raise SystemExit("--python needs the path of a Python executable")
            python = args.pop(0)
        elif arg.startswith("--python="):
            python = arg.split("=", 1)[1]
        else:
            rest.append(arg)
    return yes, python, rest


def main(argv) -> int:
    global YES
    YES, chosen, rest = parse(argv)
    sys.stdout.reconfigure(line_buffering=True)  # keep the order with the subprocesses' output when piped
    print("lca_viewer setup\n")

    last, own = recorded()
    # An environment outside any app folder: a conda one of an earlier version, or one the user chose
    if chosen is None and last is not None and (own or ".venv" not in last.parts):
        print("The last setup used %s%s.\nThe app now installs into %s; that environment is left as it is, and so are "
              "your Brightway projects and the data folder.\nTo use it instead: lca_explorer setup --python \"%s\"\n"
              % (last, " (your choice)" if own else "", ROOT / ".venv", last))

    if chosen is None:
        python = venv_python()
        print("Installing Python and the packages in %s with uv (a few minutes the first time)..." % (ROOT / ".venv"))
        failed = sync()
    else:
        python = Path(os.path.abspath(os.path.expanduser(chosen.strip().strip("'\""))))
        failed = install_into(python)
    if failed:
        print("\nThe installation failed (see above). Check the internet connection and run the setup again.")
        return 1

    own_flag = ["--own"] if chosen is not None else []
    done = subprocess.run([str(python), "-m", "lca_viewer.cli", "setup", *own_flag, *rest],
                          cwd=ROOT, env=env_vars(python)).returncode
    if done == 0:
        add_command()
        if WINDOWS:
            add_shortcut()
    return done


def add_shortcut() -> None:
    """Offers the Start menu's LCA Explorer (:func:`start_menu_shortcut`)."""
    answer = "" if YES else input("\nAdd LCA Explorer to the Start menu? [Y/n] ").strip()
    if answer[:1].lower() == "n":
        return
    try:
        print("Added %s." % start_menu_shortcut())
    except OSError as e:
        print("The Start menu shortcut could not be added (%s): lca_explorer.cmd shortcut tries again." % e)


def with_folder(path_value: str, folder: str):
    """A ``;``-separated PATH with ``folder`` first, or None when ``folder`` is in it already
    (Windows compares folders without case and without a final backslash)."""
    entries = [p for p in path_value.split(";") if p]
    if any(os.path.normcase(os.path.expandvars(p)).rstrip("\\/") == os.path.normcase(folder).rstrip("\\/") for p in entries):
        return None
    return ";".join([folder] + entries)  # first: before the folder of an older copy of the app


def add_to_windows_path(folder: str, key_name: str = "Environment") -> bool:
    """Puts ``folder`` on the user's PATH (the registry's, which new terminals read), and tells the
    open programs; True if it was not there yet. ``key_name``: another key, for a test."""
    import ctypes
    import winreg

    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, key_name, 0, winreg.KEY_READ | winreg.KEY_WRITE) as key:
        try:
            value, kind = winreg.QueryValueEx(key, "Path")
        except FileNotFoundError:
            value, kind = "", winreg.REG_EXPAND_SZ
        new = with_folder(value, folder)
        if new is None:
            return False
        winreg.SetValueEx(key, "Path", 0, kind, new)
    # Explorer, so that terminals opened from now on (and Win+R) see it, without logging out
    HWND_BROADCAST, WM_SETTINGCHANGE, SMTO_ABORTIFHUNG = 0xFFFF, 0x001A, 0x0002
    ctypes.windll.user32.SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, 0, "Environment",
                                             SMTO_ABORTIFHUNG, 5000, ctypes.byref(ctypes.c_ulong()))
    return True


def start_menu_shortcut() -> Path:
    """The Start menu's ``LCA Explorer``, with the app's icon: it runs the launcher with ``uvw``
    (uv with no console) and ``--no-console``, so that only the app's window shows. The app stops
    when that window closes, as always."""
    uv = find_uv()
    uvw = uv and Path(uv).with_name("uvw.exe")
    if uvw is None or not uvw.is_file():
        raise OSError("uvw.exe was not found next to uv")
    link = Path(os.environ["APPDATA"]) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "LCA Explorer.lnk"
    arguments = 'run --no-project --managed-python --python 3.12 "%s" --no-console' % (ROOT / "scripts" / "launch.py")
    fields = {"TargetPath": str(uvw), "Arguments": arguments, "WorkingDirectory": str(ROOT),
              "IconLocation": str(ROOT / "src" / "lca_viewer" / "static" / "icon.ico"),
              "Description": "LCA Explorer: starts the app in a window of its own; closing it stops the app"}
    quote = lambda text: "'" + text.replace("'", "''") + "'"  # noqa: E731  (a PowerShell string)
    script = "$s = (New-Object -ComObject WScript.Shell).CreateShortcut(%s); %s; $s.Save()" % (
        quote(str(link)), "; ".join("$s.%s = %s" % (k, quote(v)) for k, v in fields.items()))
    done = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
                          capture_output=True, text=True, **NO_WINDOW)
    if done.returncode:
        raise OSError(done.stderr.strip() or "PowerShell could not write the shortcut")
    return link


def write_unix_command(bin_dir: Path, root: Path) -> Path:
    """``bin_dir/lca_explorer``, a script that runs this folder's lca_explorer.cmd."""
    import shlex

    bin_dir.mkdir(parents=True, exist_ok=True)
    command = bin_dir / "lca_explorer"
    command.write_text("#!/bin/sh\n# Written by the LCA Explorer setup: runs the app from %s\nexec sh %s \"$@\"\n"
                       % (root, shlex.quote(str(root / "lca_explorer.cmd"))), encoding="utf-8")
    command.chmod(0o755)
    return command


def add_command() -> None:
    """Offers to make ``lca_explorer`` a command of every new terminal, wherever it is opened: this
    folder on the user's PATH on Windows (lca_explorer.cmd runs as ``lca_explorer``), a small
    script in ~/.local/bin on macOS and Linux."""
    print("\nThe setup can make 'lca_explorer' a command you type in any new terminal to start the app.")
    answer = "" if YES else input("Add the lca_explorer command? [Y/n] ").strip()
    if answer[:1].lower() == "n":
        print("Skipped: start the app with %s" % (ROOT / "lca_explorer.cmd"))
        return
    try:
        if WINDOWS:
            if ";" in str(ROOT):
                print("This folder's name has a ';', which PATH cannot hold: start the app with %s"
                      % (ROOT / "lca_explorer.cmd"))
                return
            added = add_to_windows_path(str(ROOT))
            print(("Added %s to your PATH." if added else "%s is on your PATH already.") % ROOT)
        else:
            bin_dir = Path.home() / ".local" / "bin"
            print("Wrote %s." % write_unix_command(bin_dir, ROOT))
            on_path = any(Path(p).expanduser().resolve() == bin_dir.resolve()
                          for p in os.environ.get("PATH", "").split(os.pathsep) if p)
            if not on_path:
                print("%s is not on your PATH: add this line to ~/.profile (or ~/.zshrc on macOS)\n"
                      "  export PATH=\"$HOME/.local/bin:$PATH\"" % bin_dir)
    except OSError as e:
        print("The lca_explorer command could not be added (%s): start the app with %s"
              % (e, ROOT / "lca_explorer.cmd"))
        return
    print("Open a new terminal and type lca_explorer to start the app.")


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        sys.exit(130)
