#!/usr/bin/env bash
set -euo pipefail
cd <corpus-root>/mcp/backbencher-brain
export BB_DATA_DIR="$PWD/.cmp/ab/whead"
export BB_EMBEDDING_DISABLED=1
exec ./bin/bb index .cmp/snap2 --force --concurrency 1
