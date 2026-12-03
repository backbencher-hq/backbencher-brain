#!/bin/bash
# FSHARP — THE CHUNKED RESIDUAL DUMP. One repository at a time, appending its DUMP rows.
#
# WHY CHUNKED. A single-process `incoming-gate.ts fsharp fs,fsi,fsx 0 --dump` over 11,807 files
# takes ~35 minutes and has been killed mid-run three times by host turns; a per-repo run is
# seconds to minutes and RESUMES. The scope is also the one production resolves in
# (`parallel-indexer.resolveRelationships` binds against `WHERE s.project_id = ?`), so the sum of
# per-project dumps is the lane's whole-population reading rather than a sample of it.
#
# THE LEDGER IS APPEND-ONLY AND GUARDED, for the reasons the arm paid for twice:
#   * a repo already in the ledger is SKIPPED, so a restart costs nothing;
#   * a row whose population is 0 while disk says > 0 is REFUSED and logged as
#     SKIPPED-INSTRUMENT-FAILURE, because a transient `git rev-parse` failure makes the gate print
#     "corpus has 0 files across 0 repos" — a confident sentence that is false about disk;
#   * `residual-census.py` refuses a ledger with a DUPLICATE repo key (exit 5). Two writers on one
#     ledger produced a +316,457-edge phantom once; the partition closed exactly, which is why it
#     nearly shipped.
export BB_CORPUS_ROOT="${BB_CORPUS_ROOT:-<corpus-root>/bb_tests/repositories}"
OUT="${DUMP_OUT:-validation/m14/measurements/fsharp-residual-dump-2026-12-02.ndjson}"
LEDGER="${DUMP_LEDGER:-validation/m14/measurements/fsharp-residual-dump-ledger.txt}"
PROGRESS="${DUMP_PROGRESS:-.tmp-probe/final/dump.progress}"
touch "$OUT" "$LEDGER" "$PROGRESS"

for r in $(ls "$BB_CORPUS_ROOT" | sort); do
  d="$BB_CORPUS_ROOT/$r"
  [ -d "$d/.git" ] || continue
  on_disk=$(git -C "$d" ls-files | grep -icE '\.(fs|fsi|fsx)$' || true)
  [ "$on_disk" -gt 0 ] || continue
  grep -q "^$r	" "$LEDGER" && continue
  tmp="$(mktemp)"
  BB_DUMP_LIMIT=2000000 npx tsx script/m14/incoming-gate.ts fsharp fs,fsi,fsx 0 --repo="$r" --dump > "$tmp" 2>/dev/null
  parsed=$(grep -aoE 'population: [0-9]+ parsed' "$tmp" | head -1 | grep -oE '[0-9]+')
  if [ -z "$parsed" ] || [ "${parsed:-0}" -eq 0 ]; then
    echo "SKIPPED-INSTRUMENT-FAILURE $r (on disk $on_disk, parsed ${parsed:-none})" | tee -a "$PROGRESS" >&2
    rm -f "$tmp"; continue
  fi
  grep -a '^DUMP	' "$tmp" >> "$OUT"
  total=$(grep -a '^TOTAL' "$tmp" | head -1)
  # THE ROW-COUNT INVARIANT, PER REPO (2026-12-03). Two files are written per repo and NOTHING
  # used to check they describe the same run, so a kill between them leaves a ledger row whose
  # edges and a DUMP set that disagree by however many rows had not been appended yet — and the
  # census, which reads the DUMP, then closes its partition to a LOWER total than the ledger it
  # is supposed to explain. Measured at the 25-of-26 close: the `fsharp` row carried
  # `edges 486,616 resolved 225,725` (260,891 non-resolved) while the dump held 260,890 rows, a
  # ONE-ROW gap that no reconciler was looking for. The invariant is exact and cheap: the rows
  # appended for this repo must equal `edges - resolved`. A mismatch REFUSES the row and logs it
  # rather than appending a number the dump cannot reproduce.
  here_dumped=$(grep -ac '^DUMP	' "$tmp")
  nonzero=$(( $(echo "$total" | awk '{print $2}') - $(echo "$total" | awk '{print $3}') ))
  if [ "$here_dumped" -ne "$nonzero" ]; then
    echo "REFUSED-ROW-COUNT-DISAGREES $r (edges-resolved $nonzero, dumped $here_dumped)" | tee -a "$PROGRESS" >&2
    # ROLL THE APPENDED ROWS BACK, so the ledger and the dump stay one consistent record.
    keep=$(($(grep -ac '^DUMP	' "$OUT") - here_dumped))
    grep -a '^DUMP	' "$OUT" | head -n "$keep" > "$OUT.rollback" && mv "$OUT.rollback" "$OUT"
    rm -f "$tmp"; continue
  fi
  printf '%s\t%s\n' "$r" "$total" >> "$LEDGER"
  echo "done $r ($parsed/$on_disk)" >> "$PROGRESS"
  rm -f "$tmp"
done
echo "DUMP PASS COMPLETE $(date -Is)" >> "$PROGRESS"
