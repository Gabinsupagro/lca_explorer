# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The app in a window of its own: Chrome (or Edge, or Chromium) opens the page with ``--app``,
without tabs, address bar or toolbar. With none of them, the default browser opens a tab.

Standard library only: ``scripts/launch.py`` imports it too, from a Python that has nothing installed.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import webbrowser
from pathlib import Path

# In order of preference: the executable's name in Windows' App Paths, then the paths to try
WINDOWS_BROWSERS = ["chrome.exe", "msedge.exe"]
WINDOWS_FOLDERS = [r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe",
                   r"Chromium\Application\chrome.exe"]
MAC_BROWSERS = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
                "/Applications/Chromium.app/Contents/MacOS/Chromium"]
UNIX_BROWSERS = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"]


def _registered(name: str) -> str | None:
    """The path Windows records for ``name`` (App Paths: how ``start chrome`` finds it)."""
    import winreg

    for root in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        try:
            with winreg.OpenKey(root, rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{name}") as key:
                path = winreg.QueryValue(key, None)
        except OSError:
            continue
        if path and Path(path.strip('"')).is_file():
            return path.strip('"')
    return None


def find_browser() -> str | None:
    """A Chromium browser that can open an app window, or None."""
    if os.name == "nt":
        for name in WINDOWS_BROWSERS:
            if path := _registered(name):
                return path
        roots = [os.environ.get(v) for v in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")]
        found = (Path(root) / folder for folder in WINDOWS_FOLDERS for root in roots if root)
        return next((str(p) for p in found if p.is_file()), None)
    if sys.platform == "darwin":
        return next((p for p in MAC_BROWSERS if Path(p).is_file()), None)
    return next((p for p in map(shutil.which, UNIX_BROWSERS) if p), None)


def open_window(url: str) -> None:
    """Opens ``url`` in an app window; in a tab of the default browser if no browser can."""
    browser = find_browser()
    if browser is None:
        webbrowser.open(url)
        return
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    try:
        subprocess.Popen([browser, f"--app={url}"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, creationflags=flags, close_fds=True)
    except OSError:
        webbrowser.open(url)
