#!/usr/bin/env bash
set -x
cd <corpus-root>/mcp/backbencher-brain
export BB_DATA_DIR="$PWD/.cmp/ab/whead"
timeout 300 ./bin/bb index .cmp/snap2 --force 2>&1 | head -40
echo "EXIT=${PIPESTATUS[0]}"
