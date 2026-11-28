#!/bin/sh
# Single installer shared with MCP init_project. Existing hooks are preserved.
set -eu
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec python3 "$SCRIPT_DIR/verify-docs.py" --install-hook "${1:-$(pwd)}"
