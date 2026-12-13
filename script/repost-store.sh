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

# The fleet mutex. A convention alone has failed four times; this cannot.
"$HERE/script/index-lock.sh" acquire "$LANG_NAME-repost" || exit 1
trap '"$HERE/script/index-lock.sh" release "$LANG_NAME-repost" >/dev/null 2>&1' EXIT

echo "re-posting $LANG_NAME from $CORPUS"
echo "  BB_DATA_DIR=$DATA_DIR"
echo "  log=$LOG"
! : > "$LOG"

# ── MEMORY: THE DEFAULT HEAP IS 4.2 GB AND THE LARGEST STORE NEEDS MORE ────────────────────────
#
# The TypeScript re-post (1,717,413 edges) died three ways before this script existed:
#   1. killed by `timeout` at 50 minutes with the store unchanged
#   2. killed by `| tail` masking the exit code, so failure read as success
#   3. FATAL ERROR: Ineffective mark-compacts near heap limit — JavaScript heap out of memory
#      at 4,091 MB, which is Node's default ceiling on this host (measured: 4,288 MB).
#
# The guards themselves COMPLETED on the third run — `reflexive edges: withdrew 65 of 65`,
# `multi-lang type refusals: withdrew 3406` — and the abort came later, in a derived phase. So the
# work landed and the process died after it, which is the worst combination to observe from outside:
# the log ends in a core dump while the store is actually correct.
#
# The fix is one flag. `NODE_OPTIONS` is honoured by the `bin/bb` shebang process, so the heap can be
# raised without editing the binary.
: "${BB_HEAP_MB:=12288}"
export NODE_OPTIONS="${NODE_OPTIONS:-} --max-old-space-size=${BB_HEAP_MB}"
echo "  heap ceiling raised to ${BB_HEAP_MB} MB (default is ~4,288 MB and the largest store OOMs there)"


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

# ── EMBEDDINGS: A 6-MINUTE RE-POST BECOMES A 76-MINUTE ONE WITHOUT THIS ────────────────────────
#
# The kotlin lane held the fleet mutex for 68+ minutes on a re-post that should have taken six,
# because the command it was given omitted this flag. After resolution failed, the process went into
# `backfilling 130,093 symbols` against a provider that returns no vectors — ~1,000 vectors/min,
# 79% done at 68 minutes, holding the fleet lock the whole time so nothing else could run.
#
# Embeddings feed semantic search and NOTHING in the ten acceptance criteria. Disabling them for a
# re-post costs no measurement and removes the entire tail.
: "${BB_EMBEDDING_DISABLED:=1}"
export BB_EMBEDDING_DISABLED
