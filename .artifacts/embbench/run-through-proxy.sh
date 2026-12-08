#!/usr/bin/env bash
set -euo pipefail
cd <corpus-root>/mcp/backbencher-brain
set -a
. .secrets/jina.env
set +a
export BB_EMBEDDING_API_KEY="$JINA_API_KEY"
export BB_EMBEDDING_BASE_URL="http://127.0.0.1:18766/v1"
export BB_EMBEDDING_MODEL="jina-embeddings-v5-omni-small"
export BB_EMBEDDING_DIMENSION=1024
export BB_EMBEDDING_MAX_INPUTS=64
export BB_EMBEDDING_QUEUE_LIMIT=500000
export BB_EMBEDDING_RETRY_BASE_MS=2000
export BB_EMBEDDING_RETRY_CAP_MS=60000
export BB_EMBEDDING_TOKENS_PER_MINUTE=95000
export BB_EMBEDDING_TIMEOUT_MS=120000
export BB_DATA_DIR="$PWD/.cmp/ab/whead"
exec ./bin/bb index .cmp/snap2
