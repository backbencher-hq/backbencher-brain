#!/usr/bin/env bash
set -euo pipefail
cd <corpus-root>/mcp/backbencher-brain
set -a
. .secrets/jina.env
. .secrets/jina-run.env
set +a
export BB_EMBEDDING_API_KEY="$JINA_API_KEY"
export BB_DATA_DIR="$PWD/.cmp/ab/whead"
exec ./bin/bb index .cmp/snap2
