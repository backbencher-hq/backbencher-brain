#!/usr/bin/env bash
# R FORCE REBUILD — the approved runbook, ready for GO.
#
# WHY THIS IS A SCRIPT AND NOT A TYPED COMMAND SEQUENCE
#
# Round 9 lost a run at about 8 minutes with no error in the log and no exit code recorded, because
# it was launched as `nohup ... &` and the exit status was never captured. "I do not know whether it
# succeeded" and "it failed" then looked identical from the log. This script records the exit line
# unconditionally, and it will not release a lock it does not own.
#
# THE `--force` IS REQUIRED, NOT A PREFERENCE (verified in code, round 9):
#   `INSERT OR IGNORE INTO brain_relationship` occurs ONCE, at parallel-indexer.ts:5902, inside
#   `storeResults` — the parse/store phase. The derive region (11600-12800) contains ZERO
#   relationship INSERTs; every post pass is a pure UPDATE. R's brain_relationship is EMPTY, so
#   `--post` has nothing to update and would print 11 confident check marks over 0 rows.
#
# USAGE (only after the Lead sends GO):
#   bash validation/r-lane/run-r-force.sh
set -uo pipefail
cd <corpus-root>/mcp/backbencher-brain

LABEL=r-force
DB=.tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db
LOG=.r-force.log

echo "=== preflight $(date -Is) ==="
holder=$(cat .fleet-index.lock/holder 2>/dev/null || echo FREE)
if [ "$holder" != "FREE" ]; then
  echo "ABORT: fleet lock is held by '${holder}'. GO requires it FREE."
  exit 1
fi
if [ -f ".tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/.index.lock" ]; then
  echo "ABORT: the R project still has its own .index.lock — another R run may be live."
  exit 1
fi

echo "=== acquiring fleet lock as '${LABEL}' ==="
./script/index-lock.sh acquire "$LABEL" || { echo "ABORT: acquire refused"; exit 1; }
# Ownership check: acquire can succeed while another lane wins a race in principle, so confirm.
got=$(cat .fleet-index.lock/holder 2>/dev/null)
if [ "$got" != "$LABEL" ]; then
  echo "ABORT: acquired but holder reads '${got}' — not ours, not proceeding."
  exit 1
fi
echo "lock OK: ${got}"

echo "=== rebuild $(date -Is) ==="
: > "$LOG"
# NO `nice`. It lowers CPU priority only, does nothing for memory, and on a quiet box it buys
# nothing while making a live run harder to distinguish from a hung one.
NODE_OPTIONS="--max-old-space-size=12288" BB_DATA_DIR="$PWD/.tmp-r-lane" \
  ./bin/bb index .corpus3/r-ggplot2 --force >> "$LOG" 2>&1
rc=$?
echo "EXIT=${rc}" | tee -a "$LOG"
echo "=== finished $(date -Is) ===" | tee -a "$LOG"

# Release ONLY if the lock is still ours. Releasing blind would delete another lane's lock —
# exactly the mistake this runbook exists to avoid.
now=$(cat .fleet-index.lock/holder 2>/dev/null || echo "")
if [ "$now" = "$LABEL" ]; then
  ./script/index-lock.sh release "$LABEL"
else
  echo "NOT releasing: the lock is now held by '${now}', not '${LABEL}'."
fi

echo
echo "=== post-run tests (the four that decide whether a number may be reported) ==="
echo "1. relationships  : $(sqlite3 "file:$DB?mode=ro" 'select count(*) from brain_relationship;' 2>/dev/null)"
echo "2. quick_check    : $(sqlite3 "file:$DB?mode=ro" 'pragma quick_check;' 2>/dev/null | head -1)"
echo "3. own .index.lock: $([ -f .tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/.index.lock ] && echo PRESENT || echo absent)"
echo "4. status string  : $(sqlite3 "file:$DB?mode=ro" 'select status from brain_index_status;' 2>/dev/null)  (will read 'partial' even on success — judged by tests 1-3, not by this)"
echo
echo "--- contract (the fourth test) ---"
npx tsx validation/r-lane/check-r-contract.ts "$DB" --require-rows
exit $rc
