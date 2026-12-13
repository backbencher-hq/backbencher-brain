#!/usr/bin/env bash
# R POST-PASS RECOVERY — run ONLY when brain_relationship > 0 and the DERIVE phases failed.
#
# WHY --post IS CORRECT *HERE* AND WAS WRONG ON 2026-12-13 (round 9):
#   Round 9 R's brain_relationship was EMPTY. `INSERT OR IGNORE INTO brain_relationship` lives once,
#   at parallel-indexer.ts:5902, inside `storeResults` (parse/store). Every derive pass is a pure
#   UPDATE. With 0 rows there is nothing to update, so `--post` would have printed 11 check marks
#   over an empty table — a confident clean zero.
#   The 05:44 --force populated 25,090 rows and then lost 5 derive phases to a dist/ rebuild
#   ("Cannot find module .../dist/database-*.js"). The rows EXIST now, so `--post` is exactly the
#   right tool and no 100-minute re-parse is needed. This is the JavaScript lane's proven recovery.
set -uo pipefail
cd <corpus-root>/mcp/backbencher-brain

LABEL=r-post
DB=.tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db
LOG=.r-post.log

echo "=== preflight $(date -Is) ==="
holder=$(cat .fleet-index.lock/holder 2>/dev/null || echo FREE)
if [ "$holder" != "FREE" ]; then echo "ABORT: fleet lock held by '${holder}'."; exit 1; fi

# --post CANNOT populate an empty table. Refuse rather than print 11 check marks over 0 rows.
rows=$(sqlite3 "file:$DB?mode=ro" 'select count(*) from brain_relationship;' 2>/dev/null)
if [ "${rows:-0}" -eq 0 ]; then
  echo "ABORT: brain_relationship is EMPTY. --post cannot create rows; use --force."
  exit 1
fi
echo "relationships present: ${rows} (post has rows to update)"

# A dist/ rebuild mid-run rehashes chunk filenames and kills derive phases. Refuse if it is moving.
newest=$(ls -t dist/*.js 2>/dev/null | head -1)
age=$(( $(date +%s) - $(stat -c %Y "$newest") ))
if [ "$age" -lt 300 ]; then
  echo "ABORT: dist/ was modified ${age}s ago (${newest}). A rebuild during --post rehashes chunks."
  exit 1
fi
echo "dist/ quiet: newest chunk ${age}s old"

./script/index-lock.sh acquire "$LABEL" || { echo "ABORT: acquire refused"; exit 1; }
got=$(cat .fleet-index.lock/holder 2>/dev/null)
if [ "$got" != "$LABEL" ]; then echo "ABORT: holder is '${got}', not ours."; exit 1; fi

echo "=== --post $(date -Is) ==="
: > "$LOG"
# NO `nice`: it lowers CPU priority only, and on a quiet box it made a sluggish run indistinguish-
# able from a hung one. NO sqlite polling during the run: a read connection holds a WAL read-mark
# and blocks checkpointing — measured, that alone turned a 4-minute run into 100 minutes.
NODE_OPTIONS="--max-old-space-size=12288" BB_DATA_DIR="$PWD/.tmp-r-lane" \
  ./bin/bb index .corpus3/r-ggplot2 --post >> "$LOG" 2>&1
rc=$?
echo "EXIT=${rc}" | tee -a "$LOG"
echo "=== finished $(date -Is) ===" | tee -a "$LOG"

now=$(cat .fleet-index.lock/holder 2>/dev/null || echo "")
if [ "$now" = "$LABEL" ]; then ./script/index-lock.sh release "$LABEL"; else echo "NOT releasing: held by '${now}'."; fi

echo
echo "=== the four gates ==="
echo "1. relationships : $(sqlite3 "file:$DB?mode=ro" 'select count(*) from brain_relationship;')"
echo "2. quick_check   : $(sqlite3 "file:$DB?mode=ro" 'pragma quick_check;' | head -1)"
echo "3. own .index.lock: $([ -f .tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/.index.lock ] && echo PRESENT || echo absent)"
echo "4. failed phases : $(grep -c '✗' "$LOG")  (must be 0)"
echo
npx tsx validation/r-lane/check-r-contract.ts "$DB" --require-rows
exit $rc
