#!/bin/bash
# PER-REPO WHOLE-PROJECT ARM — RESUMABLE and append-only, so a kill leaves evidence and a
# restart never re-does a finished repo. One line per project: its own TABLE 1 TOTAL row plus
# its population. This is the chunked shape: a SUM over projects, never one verdict.
export BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories
OUT=validation/m14/measurements/fsharp-arm-repos-2026-11-29.txt
touch "$OUT"
for r in $(ls "$BB_CORPUS_ROOT" | sort); do
  d="$BB_CORPUS_ROOT/$r"
  [ -d "$d/.git" ] || continue
  n=$(git -C "$d" ls-files | grep -icE '\.(fs|fsi|fsx)$' || true)
  [ "$n" -gt 0 ] || continue
  grep -q "^$r	" "$OUT" && continue
  line=$(npx tsx script/m14/incoming-gate.ts fsharp fs,fsi,fsx 0 --repo="$r" 2>/dev/null \
    | grep -E '^(TOTAL|population: [0-9]+ parsed|VERDICT:)' | tr '\n' '\t')
  [ -n "$line" ] && printf '%s\t%s\n' "$r" "$line" >> "$OUT"
  echo "done $r" >> .tmp-probe/final/arm.progress
done
echo "ARM COMPLETE $(date -Is)" >> .tmp-probe/final/arm.progress
