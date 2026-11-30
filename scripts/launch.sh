#!/usr/bin/env sh
# macOS and Linux half of lca_explorer.cmd: finds uv, offering to install it, then lets it run
# scripts/launch.py with a Python it manages, which sets up if needed and starts the app.
cd "$(dirname "$0")/.." || exit 1
unset PYTHONPATH
UV_INSTALL_DIR="${UV_INSTALL_DIR:-$HOME/.local/bin}"
export UV_INSTALL_DIR

uv="$(command -v uv)"
if [ -z "$uv" ] && [ -x "$UV_INSTALL_DIR/uv" ]; then uv="$UV_INSTALL_DIR/uv"; fi

if [ -z "$uv" ]; then
  echo "uv was not found on this computer. LCA Explorer needs it to install Python and its packages."
  echo "The setup can install uv (free, from astral.sh) in $UV_INSTALL_DIR."
  echo "It needs no admin rights and leaves your other software as it is."
  echo
  printf "Install uv now? [Y/n] "
  read -r answer
  case "$answer" in
    [nN]*) ;;
    *) sh scripts/install_uv.sh && uv="$UV_INSTALL_DIR/uv" ;;
  esac
fi

if [ -z "$uv" ]; then
  echo "LCA Explorer needs uv. Install it from https://docs.astral.sh/uv/getting-started/installation/"
  echo "then run sh lca_explorer.cmd again."
  exit 1
fi
exec "$uv" run --no-project --managed-python --python 3.12 scripts/launch.py "$@"
