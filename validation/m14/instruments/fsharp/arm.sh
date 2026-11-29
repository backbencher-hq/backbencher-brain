#!/bin/bash
# FSHARP PER-REPO WHOLE-PROJECT ARM — RESUMABLE, APPEND-ONLY, AND GUARDED AGAINST A ZERO ROW.
#
# One line per project: its own TABLE 1 TOTAL row plus its population. This is the CHUNKED shape —
# a SUM over projects, never one population verdict (see FSHARP-GATE-ARM-2026-11-29.md).
#
# ── THE GUARD, AND WHY IT IS HERE RATHER THAN IN THE PROSE ─────────────────────────────────────
# The first version of this loop ran WITHOUT exporting BB_CORPUS_ROOT. The gate fell back to its
# default root, discovered nothing, and printed, per repo:
#
#     population: 0 parsed of 0 sampled (corpus has 0 .fs,fsi,fsx files across 0 repos)
#
# for TEN repositories that hold 1,754 F# files between them. A confident, wrong sentence — and one
# that would have been summed into a "population" forever. MEASURED both ways afterwards: with the
# root exported `--repo=giraffe` reads 49/49, `--repo=Grace` 544/544.
#
# The gate's own discovery SILENTLY SKIPS a candidate whose `git rev-parse --git-dir` fails
# (`incoming-gate.ts discoverFiles`), and under host load that call can fail transiently. So there
# are TWO ways to get a zero row: no root, and a failed git call. Neither may be written.
#
# ⇒ A ROW WHOSE POPULATION IS ZERO IS REFUSED, NOT RECORDED. The on-disk file count is computed
# independently (`git -C "$d" ls-files`), and when disk says > 0 while the arm says 0, the repo is
# reported as SKIPPED-INSTRUMENT-FAILURE on stderr and in the progress log, and the loop moves on —
# it is retried by the next pass because no row was written. This is the same discipline as
# `arm-sum.py`'s closure check: the guard belongs in the accumulator, where a bad number would
# otherwise become permanent.
export BB_CORPUS_ROOT="${BB_CORPUS_ROOT:-/home/ishaq2321/bb_tests/repositories}"
OUT=validation/m14/measurements/fsharp-arm-repos-2026-11-29.txt
PROGRESS=.tmp-probe/final/arm.progress
touch "$OUT" "$PROGRESS"

for r in $(ls "$BB_CORPUS_ROOT" | sort); do
  d="$BB_CORPUS_ROOT/$r"
  [ -d "$d/.git" ] || continue
  on_disk=$(git -C "$d" ls-files | grep -icE '\.(fs|fsi|fsx)$' || true)
  [ "$on_disk" -gt 0 ] || continue
  # a finished repo is skipped, and a row already present is treated as finished
  grep -q "^$r	" "$OUT" && continue
  line=$(npx tsx script/m14/incoming-gate.ts fsharp fs,fsi,fsx 0 --repo="$r" 2>/dev/null \
    | grep -E '^(TOTAL|population: [0-9]+ parsed|VERDICT:)' | tr '\n' '\t')
  parsed=$(printf '%s' "$line" | grep -oE 'population: [0-9]+ parsed' | head -1 | grep -oE '[0-9]+')
  if [ -z "$line" ] || [ -z "$parsed" ] || [ "$parsed" -eq 0 ]; then
    echo "SKIPPED-INSTRUMENT-FAILURE $r (on disk $on_disk file(s), gate parsed ${parsed:-none})" | tee -a "$PROGRESS" >&2
    continue
  fi
  printf '%s\t%s\n' "$r" "$line" >> "$OUT"
  echo "done $r ($parsed/$on_disk)" >> "$PROGRESS"
done
echo "ARM PASS COMPLETE $(date -Is)" >> "$PROGRESS"
