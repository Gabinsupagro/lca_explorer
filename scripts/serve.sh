#!/usr/bin/env bash
# Start the explorer on http://127.0.0.1:8765, with this folder's code and environment (.venv, which
# uv brings to uv.lock first).
# Development: scripts/serve.sh --reload  (restarts when Python code changes)
# From your own computer, tunnel the port first:  ssh -N -L 8765:127.0.0.1:8765 <this machine>
cd "$(dirname "$0")/.." || exit 1
unset PYTHONPATH
# A command sent over SSH may not have ~/.local/bin on PATH
uv="$(command -v uv || echo "$HOME/.local/bin/uv")"
exec "$uv" run --frozen lca-viewer serve \
  --model data/cache/ei391_cutoff_all \
  --title "ecoinvent 3.9.1 cut-off" \
  --default-root "market for wheat grain, feed|GLO" \
  --port "${PORT:-8765}" "$@"
