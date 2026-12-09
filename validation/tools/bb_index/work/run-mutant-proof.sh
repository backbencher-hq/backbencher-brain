#!/usr/bin/env bash
# Prove the bb_index gates are LOAD-BEARING: RED on a planted mutant, GREEN after restore.
# Campaign §0.2 #4 — a gate that was never shown red is a gate nobody knows works.
set -uo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
LANE="$REPO/validation/tools/bb_index"
MUT="$LANE/work/mutate.py"
PROBE="${1:-idem-probe.ts}"
MUTANT="${2:-M2-dir-noop-lies}"
OUT="$LANE/evidence"

echo "=== mutant: $MUTANT against probe $PROBE ==="
python3 "$MUT" apply "$MUTANT" || { echo "MUTANT DID NOT APPLY"; exit 1; }
(cd "$REPO" && npx tsx "$LANE/work/$PROBE" 2>&1 | grep -v '^\[' ) > "$OUT/MUTANT-$MUTANT-RED.out"
red=${PIPESTATUS[0]}
python3 "$MUT" restore "$MUTANT" >/dev/null
(cd "$REPO" && npx tsx "$LANE/work/$PROBE" 2>&1 | grep -v '^\[' ) > "$OUT/MUTANT-$MUTANT-GREEN.out"
green=${PIPESTATUS[0]}

echo "RED   exit=$red  -> $(grep -E '^verdict' "$OUT/MUTANT-$MUTANT-RED.out" | head -1)"
echo "GREEN exit=$green -> $(grep -E '^verdict' "$OUT/MUTANT-$MUTANT-GREEN.out" | head -1)"
if [ "$red" -ne 0 ] && [ "$green" -eq 0 ]; then
  echo "MUTANT PROOF: PASS (gate is load-bearing)"
  exit 0
fi
echo "MUTANT PROOF: FAIL (gate did not distinguish mutant from fix)"
exit 1
