#!/usr/bin/env bash
# UNIQUENESS AUDITOR probe — drives SOURCE via tsx (immune to concurrent dist rebuilds, SYS-022).
# usage: uniq-probe.sh <tool> <jsonArgs> [label]
set -uo pipefail
cd <corpus-root>/mcp/backbencher-brain
TOOL="$1"; ARGS="$2"; LABEL="${3:-$TOOL}"
OUT="validation/tools/_sys/evidence/uniq-raw/${LABEL}.txt"
mkdir -p "validation/tools/_sys/evidence/uniq-raw"
START=$(date +%s%3N)
BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly \
  timeout 300 npx tsx src/cli/index.ts tool "$TOOL" --dir <corpus-root>/bettercap --args "$ARGS" \
  > "$OUT" 2>&1
CODE=$?
END=$(date +%s%3N)
echo "=== $LABEL ($TOOL) exit=$CODE ms=$((END-START)) ==="
echo "--- args: $ARGS"
cat "$OUT"
echo "=== END $LABEL ==="
