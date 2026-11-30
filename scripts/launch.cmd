@echo off
rem Windows half of lca_explorer.cmd: finds uv, offering to install it, then lets it run
rem scripts\launch.py with a Python it manages, which sets up if needed and starts the app.
setlocal
cd /d "%~dp0.."
set "PYTHONPATH="
if not defined UV_INSTALL_DIR set "UV_INSTALL_DIR=%USERPROFILE%\.local\bin"
set "LCA_UV="
for /f "delims=" %%u in ('where uv.exe 2^>nul') do if not defined LCA_UV set "LCA_UV=%%u"
if not defined LCA_UV if exist "%UV_INSTALL_DIR%\uv.exe" set "LCA_UV=%UV_INSTALL_DIR%\uv.exe"
if not defined LCA_UV call :offer_uv
if not defined LCA_UV (
  echo LCA Explorer needs uv. Install it from https://docs.astral.sh/uv/getting-started/installation/
  echo then run lca_explorer.cmd again.
  pause
  exit /b 1
)
"%LCA_UV%" run --no-project --managed-python --python 3.12 scripts\launch.py %*
if errorlevel 1 pause
exit /b

:offer_uv
echo uv was not found on this computer. LCA Explorer needs it to install Python and its packages.
echo The setup can install uv (free, from astral.sh) in %UV_INSTALL_DIR%.
echo It needs no admin rights and leaves your other software as it is.
echo.
set "ANSWER=y"
set /p "ANSWER=Install uv now? [Y/n] "
if /i "%ANSWER:~0,1%"=="n" exit /b
call scripts\install_uv.cmd
if exist "%UV_INSTALL_DIR%\uv.exe" set "LCA_UV=%UV_INSTALL_DIR%\uv.exe"
exit /b
