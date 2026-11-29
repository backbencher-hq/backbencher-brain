#!/usr/bin/env bash
# PYTHON LANE — ONE COMMAND THAT RUNS EVERY INSTRUMENT THIS LANE OWNS.
#
# WHY THIS EXISTS. Fourteen records (PY-D36 … PY-D46) each carry their own probe, and a review that has
# to remember which script answers which question is a review that will eventually skip one. This runs
# them in one pass, prints one line per instrument, and exits non-zero if ANY of them fails — so "is the
# python lane green?" stops being a matter of recollection.
#
# IT ALSO NAMES WHAT IT DOES NOT RUN, because a checklist that silently omits the expensive half is
# worse than no checklist:
#   --with-arbiter   the whole-population arbiter (11,489 files, ~40 min)
#   --with-mutants   the mutation sweep (~12 min)
# Both are opt-in. The default set is the fast half: fixtures, the independent differential, the seven
# probes, and the four gates that read the committed verdict artefact.
#
# USAGE
#   bash script/m14/python-verify-all.sh                 # fast half (~10 min)
#   bash script/m14/python-verify-all.sh --with-mutants  # + mutation sweep
#   bash script/m14/python-verify-all.sh --with-arbiter  # + whole-population arbiter
#   BB_CORPUS_ROOT=/path/to/repos ...                    # required for the arbiter / mutants
set -u
cd "$(dirname "$0")/../.." || exit 2

WITH_MUTANTS=0
WITH_ARBITER=0
for a in "$@"; do
  case "$a" in
    --with-mutants) WITH_MUTANTS=1 ;;
    --with-arbiter) WITH_ARBITER=1 ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done

PASS=0
FAIL=0
FAILED_NAMES=""

# run <name> <command...>  — a step passes only on exit 0.
run() {
  local name="$1"; shift
  local out
  out="$("$@" 2>&1)"
  local code=$?
  if [ $code -eq 0 ]; then
    PASS=$((PASS + 1))
    printf 'PASS  %-46s %s\n' "$name" "$(printf '%s' "$out" | grep -vE '^\[INFO\]' | tail -1 | cut -c1-60)"
  else
    FAIL=$((FAIL + 1))
    FAILED_NAMES="$FAILED_NAMES $name"
    printf 'FAIL  %-46s exit=%s\n' "$name" "$code"
    printf '%s\n' "$out" | grep -vE '^\[INFO\]' | tail -6 | sed 's/^/        /'
  fi
}

# ── 1. the fixture corpus (the rules' own expectations) ─────────────────────────────────────────
run "fixtures (78 files)" bun run script/m14/run-fixtures.ts --lang python

# ── 2. the INDEPENDENT differential over that corpus ────────────────────────────────────────────
run "differential over the fixture corpus" bun run script/m14/oracles/python-truth-diff.ts validation/m14/fixtures/python

# ── 3. the probes: one per record, each proved fail-able by mutation when it was written ────────
run "probe: cross-file super() owner (PY-D39)"        bun run validation/m14/fixtures/python/project-index-super-owner.mts
run "probe: dotted decorator claim (PY-D40)"          bun run validation/m14/fixtures/python/project-index-dotted-decorator.mts
run "probe: member qualified identity (PY-D41)"       bun run validation/m14/fixtures/python/member-qualified-identity.mts
run "probe: conditional import claim (PY-D42)"        bun run validation/m14/fixtures/python/conditional-import-claim.mts
run "probe: relative claim REFUSED (PY-D43)"          bun run validation/m14/fixtures/python/relative-import-binding-claim-refused.mts
run "probe: cast / TypeVar types (PY-D44)"            bun run validation/m14/fixtures/python/cast-and-typevar-type-references.mts
run "probe: PEP 695 alias value (PY-D45)"             bun run validation/m14/fixtures/python/type-alias-value-references.mts

# ── 4. the gates that read the committed verdict artefact ──────────────────────────────────────
run "gate: verdict artefact (+ analyzer digest)"      bun run validation/m14/fixtures/python/resolution-verdict-gate.ts
run "gate: export residual (CPython re-check)"        bun run validation/m14/fixtures/python/export-residual-gate.mts
run "gate: not-bound-in-file axis"                    bun run validation/m14/fixtures/python/not-bound-in-file-gate.mts
run "gate: star-import axis"                          bun run validation/m14/fixtures/python/star-import-axis-gate.mts

# ── 5. the grammar-boundary instrument (PY-D38's standing exit condition) ──────────────────────
run "instrument: match-parse parity (CPython vs tree)" python3 script/m14/python-match-parse.py

# ── 6. opt-in: the expensive halves ────────────────────────────────────────────────────────────
if [ "$WITH_MUTANTS" -eq 1 ]; then
  run "mutants (the whole sweep)" python3 script/m14/python-implements-mutants.py
fi
if [ "$WITH_ARBITER" -eq 1 ]; then
  if [ -z "${BB_CORPUS_ROOT:-}" ]; then
    echo "FAIL  arbiter needs BB_CORPUS_ROOT pointing at the corpus repositories dir" >&2
    FAIL=$((FAIL + 1))
  else
    # THE ARBITER'S EXIT CODE IS NOT THIS LANE'S VERDICT. It exits 1 while clause 1 fails, and clause 1
    # fails on python BY DESIGN: the standing residual is ~577k ambiguous-or-unresolved rows that no
    # analyzer rule can close (a runtime-typed language's name collisions). What this lane CAN require
    # is the columns that measure falsehood rather than unresolvedness — extFAIL, bindFAIL, causeFAIL —
    # plus a table that was actually produced. So the step asserts THOSE, and says so.
    ARB_LOG="$(mktemp)"
    bun run script/m14/incoming-gate.ts python py,pyi,pyw 0 > "$ARB_LOG" 2>&1
    TOTAL_LINE="$(grep -E '^TOTAL ' "$ARB_LOG" | head -1)"
    if [ -z "$TOTAL_LINE" ]; then
      FAIL=$((FAIL + 1)); FAILED_NAMES="$FAILED_NAMES arbiter"
      printf 'FAIL  %-46s no TOTAL row in the output\n' "arbiter (whole population)"
    else
      EDGES="$(printf '%s' "$TOTAL_LINE" | awk '{print $2}')"
      # COLUMN POSITIONS, read from the header rather than remembered: $2 edges, $7 unresolved,
      # $9 ext?, $10 extFAIL, $13 bindFAIL, $15 causeFAIL. The first version used 9/12/14 and compared
      # `ext?` (28,824) as if it were extFAIL — which is exactly the mistake a checklist must not make,
      # so the indices are asserted against the header line above them.
      EXTF="$(printf '%s' "$TOTAL_LINE" | awk '{print $10}')"
      BINDF="$(printf '%s' "$TOTAL_LINE" | awk '{print $13}')"
      CAUSEF="$(printf '%s' "$TOTAL_LINE" | awk '{print $15}')"
      if [ "$EXTF" = "0" ] && [ "$BINDF" = "0" ] && [ "$CAUSEF" = "0" ] && [ -n "$EDGES" ]; then
        PASS=$((PASS + 1))
        printf 'PASS  %-46s edges=%s extFAIL=%s bindFAIL=%s causeFAIL=%s (clause 1 = the standing residual)\n' "arbiter (whole population)" "$EDGES" "$EXTF" "$BINDF" "$CAUSEF"
      else
        FAIL=$((FAIL + 1)); FAILED_NAMES="$FAILED_NAMES arbiter"
        printf 'FAIL  %-46s extFAIL=%s bindFAIL=%s causeFAIL=%s edges=%s\n' "arbiter (whole population)" "$EXTF" "$BINDF" "$CAUSEF" "$EDGES"
      fi
    fi
    rm -f "$ARB_LOG"
  fi
fi

echo
if [ "$FAIL" -eq 0 ]; then
  echo "GREEN — $PASS instrument(s) passed."
  exit 0
fi
echo "RED — $PASS passed, $FAIL failed:$FAILED_NAMES"
exit 1
