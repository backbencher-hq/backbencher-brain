#!/usr/bin/env bash
# Re-post ONE store's derived phases (relationships first) with the guards that are in dist/.
#
# ## Why this script exists
#
# A re-post is LONG (TypeScript took 51 minutes) and it is the only way a shipped guard reaches a
# store. Driving it by hand produced two failures in one attempt:
#
#   1. `timeout 3000 ./bin/bb ...` killed it at exactly 50 minutes with the store UNCHANGED and no
#      error in its output, because `timeout` sends SIGTERM and bb writes its rows at the end.
#   2. `./bin/bb ... | tail -25` reported the EXIT CODE OF `tail`, not of `bb`. A pipeline's status
#      is its last command, so a total failure looked like success.
#
# So: no timeout wrapper, no pipe on the command itself, an explicit exit code, a log beside the
# store, and a pre-flight that refuses to start when the conditions that have already corrupted two
# indexes are present.
#
# ## Usage
#
#     script/repost-store.sh <LANG> <BB_DATA_DIR> <CORPUS>
#
# Exits non-zero and changes nothing if the store is locked, another index is running, or dist/ is
# newer than the source that produced it.
set -uo pipefail

LANG_NAME="${1:?usage: repost-store.sh <LANG> <BB_DATA_DIR> <CORPUS>}"
DATA_DIR="${2:?missing BB_DATA_DIR}"
CORPUS="${3:?missing corpus path}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG="$HERE/.repost-${LANG_NAME}.log"

fail() { echo "REFUSED: $*" >&2; exit 1; }

[ -d "$DATA_DIR/projects" ] || fail "$DATA_DIR does not contain projects/ — BB_DATA_DIR must be the dir CONTAINING projects/ (ledger §23)"
[ -d "$CORPUS" ] || fail "corpus not found: $CORPUS"
[ -d "$HERE/dist" ] || fail "dist/ missing — run npm run build first"

# 1. no other index running: two concurrent indexers corrupt a shared store.
if pgrep -f "bb index" >/dev/null 2>&1; then
  fail "another 'bb index' is running — a dist/ rebuild or a second indexer corrupts derived phases (ledger §22)"
fi

# 2. no stale lock: a killed run leaves one and the next run refuses or hangs.
shopt -s nullglob
for lock in "$DATA_DIR"/projects/*/.index.lock; do
  fail "stale lock $lock — verify no bb process owns it, then remove it by hand"
done

# 3. dist must be NEWER than src, or the guards are not in the binary and the re-post is a no-op
#    that reports plausible old numbers (ledger §23).
newest_src=$(find "$HERE/src" -name '*.ts' -newer "$HERE/dist" 2>/dev/null | head -1)
[ -z "$newest_src" ] || fail "src/ is newer than dist/ ($newest_src) — run npm run build, or this re-post reproduces the OLD numbers"

echo "re-posting $LANG_NAME from $CORPUS"
echo "  BB_DATA_DIR=$DATA_DIR"
echo "  log=$LOG"
! : > "$LOG"

BB_DATA_DIR="$DATA_DIR" nice -n 10 "$HERE/bin/bb" index "$CORPUS" --post >>"$LOG" 2>&1
code=$?
echo "EXIT=$code" >> "$LOG"

if [ $code -ne 0 ]; then
  echo "FAILED with exit $code — last lines:" >&2
  tail -5 "$LOG" >&2
  exit $code
fi
echo "exit 0 — verify the store, do not trust this code alone:"
echo "  sqlite3 \"file:<store>?mode=ro\" \"SELECT json_extract(metadata,'\$.bindingPolicy') p, COUNT(*) FROM brain_relationship GROUP BY 1 ORDER BY 2 DESC LIMIT 8;\""
