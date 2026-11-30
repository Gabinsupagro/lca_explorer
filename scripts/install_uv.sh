#!/usr/bin/env sh
# Install uv (Python and package manager, from astral.sh) for the current user, called by
# lca_explorer.cmd. No admin rights needed; shell startup files and the installed Pythons are left
# unchanged. Installs into $UV_INSTALL_DIR, or ~/.local/bin.
UV_INSTALL_DIR="${UV_INSTALL_DIR:-$HOME/.local/bin}"
UV_NO_MODIFY_PATH=1
export UV_INSTALL_DIR UV_NO_MODIFY_PATH
installer="${TMPDIR:-/tmp}/uv-install-$$.sh"
url="https://astral.sh/uv/install.sh"
echo "Installing uv in $UV_INSTALL_DIR..."
if command -v curl >/dev/null 2>&1; then
  curl -LsSf -o "$installer" "$url"
else
  wget -qO "$installer" "$url"
fi
status=$?
if [ $status -eq 0 ]; then sh "$installer"; status=$?; fi
rm -f "$installer"
if [ $status -ne 0 ] || [ ! -x "$UV_INSTALL_DIR/uv" ]; then
  echo "The installation failed. Check the internet connection, or install uv yourself:"
  echo "https://docs.astral.sh/uv/getting-started/installation/"
  exit 1
fi
echo "uv installed."
