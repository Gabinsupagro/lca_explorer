@echo off
rem Install uv (Python and package manager, from astral.sh) for the current user, called by
rem lca_explorer.cmd. No admin rights needed; PATH and the installed Pythons are left unchanged.
rem Installs into %UV_INSTALL_DIR%, or %USERPROFILE%\.local\bin.
setlocal
if not defined UV_INSTALL_DIR set "UV_INSTALL_DIR=%USERPROFILE%\.local\bin"
set "UV_NO_MODIFY_PATH=1"
rem Windows PowerShell must not load the modules of a newer PowerShell the terminal runs in
set "PSModulePath="
echo Installing uv in %UV_INSTALL_DIR%...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = 'Stop'; [Net.ServicePointManager]::SecurityProtocol = 'Tls12'; Invoke-RestMethod https://astral.sh/uv/install.ps1 | Invoke-Expression"
if not exist "%UV_INSTALL_DIR%\uv.exe" (
  echo The installation failed. Check the internet connection, or install uv yourself:
  echo https://docs.astral.sh/uv/getting-started/installation/
  exit /b 1
)
echo uv installed.
