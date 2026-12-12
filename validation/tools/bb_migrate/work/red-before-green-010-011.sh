#!/usr/bin/env bash
# Plant a mutant that RESTORES the pre-fix behaviour, run the gate, expect exit 1,
# then restore the fix and expect exit 0. Nothing is left mutated on any exit path.
#
# The mutant is planted in the ANSWER, not in the gate: a gate proven red by
# editing its own assertion proves nothing (§0.3, and the SEC-010 lesson).
set -u
cd <corpus-root>/mcp/backbencher-brain
WS="$PWD"
ASST="$WS/src/ast/cross-language-migration-assistant.ts"
ENG="$WS/src/intelligence/migration/migration-engine.ts"
EVID="$WS/validation/tools/bb_migrate/evidence"
mkdir -p "$EVID"

restore() {
  cp "$WS/validation/tools/bb_migrate/work/mutant-backup/assistant.ts" "$ASST"
  cp "$WS/validation/tools/bb_migrate/work/mutant-backup/engine.ts" "$ENG"
}
mkdir -p "$WS/validation/tools/bb_migrate/work/mutant-backup"
cp "$ASST" "$WS/validation/tools/bb_migrate/work/mutant-backup/assistant.ts"
cp "$ENG" "$WS/validation/tools/bb_migrate/work/mutant-backup/engine.ts"
trap 'restore; npx tsup >/dev/null 2>&1' EXIT

echo "== BASELINE: fix in place =="
npx tsup >/dev/null 2>&1
npx tsx script/tools/verify-dist-freshness.ts >/dev/null 2>&1
BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_migrate/work/verify-mig-import-accounting.ts > "$EVID/MIG-010-011-GREEN.log" 2>&1
GREEN=$?
tail -1 "$EVID/MIG-010-011-GREEN.log"
echo "GREEN_EXIT=$GREEN"

echo
echo "== MUTANT MIG-011: unmapped reverts to a PER-SPECIFIER count =="
python3 - "$ASST" <<'PY'
import sys
p=sys.argv[1]; s=open(p).read()
old='        unmapped: unmappedLibraries.size,'
new='        unmapped: importCounts.unmappedSpecifiers,   // MUTANT: per-specifier, pre-fix'
assert s.count(old)==1
open(p,'w').write(s.replace(old,new))
PY
npx tsup >/dev/null 2>&1
BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_migrate/work/verify-mig-import-accounting.ts > "$EVID/MIG-011-RED-mutant.log" 2>&1
R11=$?
echo "MUTANT_011_EXIT=$R11"
grep -E "FAIL|MIG IMPORT" "$EVID/MIG-011-RED-mutant.log" | head -5
if ! grep -q "MIG IMPORT ACCOUNTING: FAIL" "$EVID/MIG-011-RED-mutant.log"; then
  echo "INVALID RED: the gate never reached a verdict — it crashed (see log). Not a proof."
  restore; npx tsup >/dev/null 2>&1
  exit 1
fi
restore; npx tsup >/dev/null 2>&1

echo
echo "== MUTANT MIG-010: the header reverts to calling the PAIR count a library count =="
python3 - "$ENG" <<'PY'
import sys
p=sys.argv[1]; s=open(p).read()
old='`  (${libraryFigure}; charged as ${pairs} (file, library) pair${pairs === 1 ? "" : "s"} at ${result.methodology.rates.hoursPerUnmappedLibrary}h each, because the research is done once per library per file — each needs a target-language equivalent chosen by a human)`'
new='`  (${pairs} third-party librar${pairs === 1 ? "y has" : "ies have"} no registered mapping; each needs a target-language equivalent chosen by a human)`'
assert s.count(old)==1, s.count(old)
open(p,'w').write(s.replace(old,new))
PY
npx tsup >/dev/null 2>&1
BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_migrate/work/verify-mig-import-accounting.ts > "$EVID/MIG-010-RED-mutant.log" 2>&1
R10=$?
echo "MUTANT_010_EXIT=$R10"
grep -E "FAIL|MIG IMPORT" "$EVID/MIG-010-RED-mutant.log" | head -5
# A crash is NOT a red assertion. Require the gate to have printed its verdict.
if ! grep -q "MIG IMPORT ACCOUNTING: FAIL" "$EVID/MIG-010-RED-mutant.log"; then
  echo "INVALID RED: the gate never reached a verdict — it crashed (see log). Not a proof."
  restore; npx tsup >/dev/null 2>&1
  exit 1
fi
restore; npx tsup >/dev/null 2>&1

echo
echo "== RESTORED: fix back in place =="
BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_migrate/work/verify-mig-import-accounting.ts > "$EVID/MIG-010-011-GREEN-final.log" 2>&1
FINAL=$?
tail -1 "$EVID/MIG-010-011-GREEN-final.log"
echo "FINAL_EXIT=$FINAL"

echo
if [ "$GREEN" -eq 0 ] && [ "$R11" -eq 1 ] && [ "$R10" -eq 1 ] && [ "$FINAL" -eq 0 ]; then
  echo "MIG-010/011 RED-BEFORE-GREEN: PASS (green=$GREEN red011=$R11 red010=$R10 final=$FINAL)"
  exit 0
fi
echo "MIG-010/011 RED-BEFORE-GREEN: FAIL (green=$GREEN red011=$R11 red010=$R10 final=$FINAL)"
exit 1
