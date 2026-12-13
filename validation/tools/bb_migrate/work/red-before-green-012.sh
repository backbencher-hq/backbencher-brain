#!/usr/bin/env bash
# MIG-012: the MIG-003 coverage declaration had NO gate. Prove the new gate can fail
# on the exact mutant the existing gates miss, then restore.
set -u
cd <corpus-root>/mcp/backbencher-brain
WS="$PWD"
ENG="$WS/src/intelligence/migration/migration-engine.ts"
ACC="script/m13/verify-migrate-accuracy.ts"
EVID="$WS/validation/tools/bb_migrate/evidence"
BK="$WS/validation/tools/bb_migrate/work/sweep2/engine.bak"
GATE="$WS/validation/tools/bb_migrate/work/verify-mig-order-declaration.ts"
mkdir -p "$EVID"

cp "$ENG" "$BK"
restore() { cp "$BK" "$ENG"; npx tsup >/dev/null 2>&1; }
trap restore EXIT

echo "== BASELINE: fix in place =="
npx tsup >/dev/null 2>&1
npx tsx script/tools/verify-dist-freshness.ts >/dev/null 2>&1
BB_NO_AUTO_REFRESH=1 bun run "$GATE" > "$EVID/MIG-012-GREEN.log" 2>&1
GREEN=$?
tail -1 "$EVID/MIG-012-GREEN.log"
echo "GREEN_EXIT=$GREEN"

echo
echo "== PLANT M-W22a: the MIG-003 fix reverted (omittedFromOrder = []) =="
python3 - "$ENG" <<'PY'
import sys
p=sys.argv[1]; s=open(p).read()
old='''  const omittedFromOrder = names
    .filter((name) => !placed.has(name))
    .map((name) => ({
      name,
      reason: (cycleMember.has(name) ? "cycle-member" : "blocked-by-cycle") as "cycle-member" | "blocked-by-cycle",
      blockedBy: blockedBy.get(name) ?? [],
    }))'''
new='''  const omittedFromOrder: Array<{ name: string; reason: "cycle-member" | "blocked-by-cycle"; blockedBy: string[] }> = []   // MUTANT M-W22a: pre-fix'''
assert s.count(old)==1, s.count(old)
open(p,'w').write(s.replace(old,new))
PY
npx tsup >/dev/null 2>&1

echo "-- the EXISTING gates under that mutant (the defect: they cannot see it) --"
npx tsx script/tools/run-gate.ts "$ACC" > "$EVID/MIG-012-M1-blind-to-mutant.log" 2>&1
M1=$?
tail -1 "$EVID/MIG-012-M1-blind-to-mutant.log"
echo "M1_UNDER_MUTANT_EXIT=$M1"
# A runner usage/refusal exit (2) means M1 NEVER RAN — that is not evidence of
# blindness, and an earlier draft of this script reported the gap as "proven" on
# exactly that. Require M1's own verdict line before the claim is made.
if ! grep -q "M1: " "$EVID/MIG-012-M1-blind-to-mutant.log"; then
  echo "INVALID EVIDENCE: M1 produced no verdict (exit $M1) — the blindness claim is UNPROVEN"
  exit 1
fi

echo "-- the NEW gate under that mutant --"
BB_NO_AUTO_REFRESH=1 bun run "$GATE" > "$EVID/MIG-012-RED-mutant.log" 2>&1
NEW=$?
echo "NEW_GATE_UNDER_MUTANT_EXIT=$NEW"
grep -E "FAIL|MIG ORDER DECLARATION" "$EVID/MIG-012-RED-mutant.log" | head -8

echo "-- the live answer under that mutant (what a reader would be told) --"
BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$WS/.bbdata-readonly node bin/bb tool bb_migrate --dir <corpus-root>/bettercap \
  --args '{"paths":["session"],"targetLanguage":"rust"}' 2>&1 | grep "^order coverage:" | cut -c1-140 \
  | tee "$EVID/MIG-012-lie-under-mutant.txt"

restore
echo
echo "== RESTORED =="
npx tsc --noEmit 2>&1 | head -3
BB_NO_AUTO_REFRESH=1 bun run "$GATE" > "$EVID/MIG-012-GREEN-final.log" 2>&1
FINAL=$?
tail -1 "$EVID/MIG-012-GREEN-final.log"
echo "FINAL_EXIT=$FINAL"

echo
# A crash is not a red assertion: require an actual verdict line.
if [ "$NEW" -eq 1 ] && grep -q "MIG ORDER DECLARATION: FAIL" "$EVID/MIG-012-RED-mutant.log" \
   && [ "$GREEN" -eq 0 ] && [ "$FINAL" -eq 0 ]; then
  echo "MIG-012 RED-BEFORE-GREEN: PASS (green=$GREEN red=$NEW final=$FINAL, M1 stayed green=$M1 proving the gap)"
  exit 0
fi
echo "MIG-012 RED-BEFORE-GREEN: FAIL (green=$GREEN red=$NEW final=$FINAL m1=$M1)"
exit 1
