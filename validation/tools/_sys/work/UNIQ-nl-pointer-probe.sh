#!/usr/bin/env bash
# UNIQ: prove bb_ask's keyword-fallback pointer is a DEAD call.
set -uo pipefail
cd <corpus-root>/mcp/backbencher-brain
QUERIES=(
  "where is the HTTP proxy cookie tracker implemented"
  "how does the session module handle authentication"
  "what decodes the TLS handshake"
)
echo "=== A: what bb_search returns for the EXACT string bb_ask recommends ==="
for q in "${QUERIES[@]}"; do
  out=$(BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly timeout 120 \
    npx tsx src/cli/index.ts tool bb_search --dir <corpus-root>/bettercap \
    --args "{\"query\":\"$q\",\"limit\":3}" 2>&1)
  echo "query: $q"
  echo "  -> $(echo "$out" | grep -oE 'totalMatches=[0-9]+ returned=[0-9]+' | head -1)"
done
echo
echo "=== B: the recommendation bb_ask emits (verbatim line) ==="
BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly timeout 200 \
  npx tsx src/cli/index.ts tool bb_ask --dir <corpus-root>/bettercap \
  --args '{"query":"where is the HTTP proxy cookie tracker implemented"}' 2>&1 \
  | grep -E "Use bb_search"
