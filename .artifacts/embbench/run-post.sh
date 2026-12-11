#!/usr/bin/env bash
set -euo pipefail
cd <corpus-root>/mcp/backbencher-brain
export BB_DATA_DIR="$PWD/.cmp/ab/whead"
exec ./bin/bb index .cmp/snap2 --post
