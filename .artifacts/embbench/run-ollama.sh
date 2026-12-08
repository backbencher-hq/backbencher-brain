#!/usr/bin/env bash
set -euo pipefail
cd <corpus-root>/mcp/backbencher-brain
export BB_EMBEDDING_BASE_URL="http://127.0.0.1:11434/v1"
export BB_EMBEDDING_API_KEY="ollama-local-not-a-secret"
export BB_EMBEDDING_MODEL="nomic-embed-text"
export BB_EMBEDDING_DIMENSION=768
export BB_EMBEDDING_MAX_INPUTS=32
export BB_EMBEDDING_QUEUE_LIMIT=500000
export BB_EMBEDDING_TIMEOUT_MS=180000
export BB_EMBEDDING_CALL_TIMEOUT_MS=300000
export BB_EMBEDDING_RETRY_BASE_MS=1000
export BB_EMBEDDING_RETRY_CAP_MS=30000
export BB_DATA_DIR="$PWD/.cmp/ab/whead"
exec ./bin/bb index .cmp/snap2
