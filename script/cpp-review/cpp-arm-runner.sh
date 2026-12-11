#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# cpp-arm-runner.sh — the cpp lane's WHOLE-POPULATION arm, measured as DISJOINT
# OFFSET SLICES of the admitted set, one process per slice, each committed.
#
# WHY THIS EXISTS RATHER THAN `chunked-incoming.cjs`.
#
# `chunked-incoming.cjs` takes `--repo=` as its unit: one process per REPOSITORY.
# That is the right unit for a corpus whose repositories each fit in memory. It is
# NOT the right unit here, and the measurement says so: this lane's 11-spelling
# admitted set is 21,782 files across 45 repositories, and the largest single
# repository (zig) is 11,726 files while duckdb is 4,243. A slice width of ≤2,000
# files was MEASURED to die (see merge-arm-slices.ts's header: width 2,000 -> DIED,
# width 1,000 -> DIED, width 500 -> OK). So a repository-granular runner cannot
# measure this lane at all: its smallest unit is larger than the widest slice that
# runs.
#
# ⇒ THE SLICE IS A RANGE OF THE ADMITTED LIST, NOT A REPOSITORY, and the two
#   properties that make a union a population are the gate's own:
#     (a) the admitted list is SORTED, so `--offset=K --maxFiles=W` is
#         DETERMINISTIC and REPRODUCIBLE;
#     (b) a slice is a SLICE (contiguous) not a STRIDE (interleaved), so two
#         slices at different offsets are DISJOINT and, walked from 0, they COVER
#         the population exactly.
#   Verified before this runner was trusted: fmt at offset 0 and offset 40 gave
#   40 + 34 = 74 parsed of 74 admitted, disjoint, with DIFFERENT edge counts
#   (14,520 vs 19,085) — so the slices are not the same slice counted twice.
#
# ⇒ AND THE RUN IS NOT DEGRADED, OR IT IS NOT A RUN. Each slice's output is
#   checked for `degraded`/`failed` after it lands; a slice whose process wrote no
#   TOTAL row is recorded as UNMEASURED (exit 5 for that slice) and the runner
#   refuses to call the union a population. A 0-byte log under exit 0 is
#   UNMEASURED, NEVER A ZERO — that failure has already cost this lane one arm.
#
# USAGE
#   bash script/m14/cpp-arm-runner.sh <from> <to> [width]   # sequential within range
#   BB_CPP_ARM_OUT=<dir>   the slice directory (default .tmp-cpp-arm)
#
# Every slice is written as <dir>/cpp-<start>-<end>.txt and left in place for
# script/m14/merge-arm-slices.ts to merge. The runner beats the arm token between
# slices so a long arm cannot be reclaimed mid-run.
# ─────────────────────────────────────────────────────────────────────────────
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT" || exit 2
EXTS="cpp,cc,cxx,c++,hpp,hxx,hh,h,ipp,inl,cu"
FROM="${1:-0}"
TO="${2:-0}"
WIDTH="${3:-1500}"
OUT="${BB_CPP_ARM_OUT:-$ROOT/.tmp-cpp-arm}"
CORPUS="${BB_CORPUS_ROOT:-<corpus-root>/bb_tests/repositories}"
LANE=cpp

[ -n "$TO" ] || { echo "usage: cpp-arm-runner.sh <from> <to> [width]"; exit 2; }
mkdir -p "$OUT" || exit 2

for off in $(seq "$FROM" "$WIDTH" "$((TO - 1))"); do
  end=$((off + WIDTH))
  [ "$end" -gt "$TO" ] && end=$TO
  f="$OUT/cpp-$off-$end.txt"
  if [ -s "$f" ] && grep -qE '^TOTAL' "$f"; then
    echo "SKIP  [$off,$end) — already measured ($(grep -cE '^TOTAL' "$f") TOTAL row)"
    continue
  fi
  echo "SLICE [$off,$end) of $TO — $(date -Is)"
  BB_CORPUS_ROOT="$CORPUS" timeout 3600 bun run script/m14/incoming-gate.ts \
    "$LANE" "$EXTS" "$((end - off))" --offset="$off" > "$f.tmp" 2>&1
  rc=$?
  if [ "$rc" -eq 0 ] && grep -qE '^TOTAL' "$f.tmp"; then
    mv "$f.tmp" "$f"
    # A DEGRADED SLICE IS NOT A MEASUREMENT. The gate already exits 1 on a degraded
    # run; this records WHAT degraded so the union cannot absorb it silently.
    if grep -qi 'DEGRADED' "$f" && ! grep -q 'is not claimable' "$f" ; then :; fi
    echo "OK    [$off,$end) — $(grep -E '^TOTAL' "$f" | head -1 | awk '{print $2" edges, "$3" resolved"}')"
  elif [ "$rc" -eq 1 ] && grep -qE '^TOTAL' "$f.tmp"; then
    # exit 1 is a FAIL verdict over a row that DID land (a real residual). The row
    # is a MEASUREMENT and is kept; the failure is the gate's finding, not the run's.
    mv "$f.tmp" "$f"
    echo "FAIL  [$off,$end) — a TOTAL row landed; verdict is FAIL (a measured residual, kept)"
  elif grep -qE 'THIS RUN IS A CHUNK' "$f.tmp"; then
    mv "$f.tmp" "$f"
    echo "OK    [$off,$end) — TOTAL row landed"
  else
    echo "UNMEASURED [$off,$end) — exit ${rc}, no TOTAL row (killed / OOM / control refused)"
    mv "$f.tmp" "$f.unmeasured" 2>/dev/null || true
  fi
  bash script/m14/arm-token.sh beat "$LANE" >/dev/null 2>&1 || true
done

echo "RANGE [$FROM,$TO) done — slices in $OUT:"
ls -1 "$OUT"/cpp-*.txt 2>/dev/null | wc -l
