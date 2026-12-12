#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Author: Muhammad Ishaq Khan
#
# WHAT THIS FILE IS — the RED-before-GREEN battery for the thirteen bb_edit gates.
#   For each gate it plants ONE targeted defect in the engine (or the boundary
#   table), runs the gate, and REQUIRES a non-zero exit; then restores the exact
#   original bytes and requires the gate green again.
# WHICH TOOL IT SERVES — bb_edit (mutability write, requiresIndex true).
# WHY IT IS SHAPED THIS WAY — a gate that cannot go red is not evidence. A green
#   gate is indistinguishable from a gate asserting nothing until you break the
#   thing it claims to watch, so every arm plants a defect aimed at the SPECIFIC
#   property its gate is about. An arm whose "red" came from a broken import
#   rather than a failed assertion is reported INVALID, not passed — a syntax
#   error would make every gate red and prove nothing about any of them.
# WHERE ITS EVIDENCE LIVES — validation/tools/bb_edit/evidence/GATES-red-before-green.out
# EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/edit/edit-engine.ts (the
#   mutant targets), src/mcp/tool-validation.ts, and the gate list below.
# CONTRACTS IT MUST NOT BREAK — the file under mutation is restored from a byte
#   copy after EVERY arm, and its sha256 is asserted equal to the pre-run hash
#   before the next arm; the run ABORTS rather than continue if a restore cannot
#   be proven. The canonical runner is `bun run` (package.json's own runner for
#   these gates); `npx tsx` OOMs on the two gates that load every grammar.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail
cd "$(dirname "$0")/../../../.." || exit 1
export BB_DATA_DIR="$PWD/validation/tools/bb_edit/bbdata"
WORK=validation/tools/bb_edit/work/mutants
ENGINE=src/intelligence/edit/edit-engine.ts
SAFETY=src/ast/safety-primitives.ts
BOUNDARY=src/mcp/tool-validation.ts
OUT=validation/tools/bb_edit/evidence/GATES-red-before-green.out
mkdir -p "$WORK" validation/tools/bb_edit/evidence
: > "$OUT"

ORIG_ENGINE=$(sha256sum "$ENGINE" | cut -d' ' -f1)
ORIG_BOUNDARY=$(sha256sum "$BOUNDARY" | cut -d' ' -f1)
ORIG_SAFETY=$(sha256sum "$SAFETY" | cut -d' ' -f1)
cp "$ENGINE" "$WORK/edit-engine.ts.orig"
cp "$BOUNDARY" "$WORK/tool-validation.ts.orig"
cp "$SAFETY" "$WORK/safety-primitives.ts.orig"

restore() {
  cp "$WORK/edit-engine.ts.orig" "$ENGINE"
  cp "$WORK/tool-validation.ts.orig" "$BOUNDARY"
  cp "$WORK/safety-primitives.ts.orig" "$SAFETY"
  local e b s d
  e=$(sha256sum "$ENGINE" | cut -d' ' -f1)
  b=$(sha256sum "$BOUNDARY" | cut -d' ' -f1)
  s=$(sha256sum "$SAFETY" | cut -d' ' -f1)
  if [ "$e" != "$ORIG_ENGINE" ] || [ "$b" != "$ORIG_BOUNDARY" ] || [ "$s" != "$ORIG_SAFETY" ]; then
    echo "FATAL: restore failed (engine=$e boundary=$b safety=$s) — ABORTING" | tee -a "$OUT"
    exit 9
  fi
}
trap restore EXIT

plant() {
  local file="$1" old="$2" new="$3"
  python3 - "$file" "$old" "$new" <<'PY'
import sys
p, old, new = sys.argv[1], sys.argv[2], sys.argv[3]
src = open(p).read()
if old not in src:
    sys.stderr.write(f"PLANT-FAILED: anchor not found in {p}: {old[:120]}\n"); sys.exit(3)
if src.count(old) != 1:
    sys.stderr.write(f"PLANT-FAILED: anchor not unique in {p} ({src.count(old)} hits): {old[:120]}\n"); sys.exit(3)
open(p, "w").write(src.replace(old, new))
PY
}

# A mutant that breaks COMPILATION makes every gate red for the wrong reason.
# `bun run script/m13/verify-edit-<gate>.ts` must fail with an ASSERTION, so the
# arm captures whether the gate got far enough to emit its verdict line.
PASS=0; FAIL=0
arm() {
  local gate="$1" label="$2" file="$3" old="$4" new="$5"
  if ! plant "$file" "$old" "$new"; then
    echo "ARM $gate | $label | PLANT-DEFECT (gate not exercised)" | tee -a "$OUT"
    FAIL=$((FAIL+1)); restore; return
  fi
  local red_out red_code green_out green_code
  red_out=$(bun run "script/m13/verify-edit-$gate.ts" 2>&1); red_code=$?
  restore
  green_out=$(bun run "script/m13/verify-edit-$gate.ts" 2>&1); green_code=$?
  local red_why green_line
  red_why=$(echo "$red_out" | grep -oE "✗ [^$]{0,110}" | head -1)
  green_line=$(echo "$green_out" | grep -E "^E[0-9]+: " | tail -1)
  # INVALID when red came from a compile/import failure rather than a failed check.
  if echo "$red_out" | grep -qE "SyntaxError|TransformError|Cannot find module|ERR_MODULE_NOT_FOUND|error: Expected"; then
    echo "ARM $gate | $label | INVALID(plant did not compile) red=$red_code" | tee -a "$OUT"
    FAIL=$((FAIL+1)); return
  fi
  if [ "$red_code" -ne 0 ] && [ "$green_code" -eq 0 ]; then
    echo "ARM $gate | $label | RED exit=$red_code ${red_why:-<verdict>} -> GREEN exit=0 :: $green_line" | tee -a "$OUT"
    PASS=$((PASS+1))
  else
    echo "ARM $gate | $label | FAILED red=$red_code green=$green_code red='${red_why:-<none>}' green='$green_line'" | tee -a "$OUT"
    FAIL=$((FAIL+1))
  fi
}

echo "=== bb_edit gate RED-before-GREEN battery (canonical runner: bun run) ===" | tee -a "$OUT"
echo "engine sha256 (restore target): $ORIG_ENGINE" | tee -a "$OUT"
echo "boundary sha256 (restore target): $ORIG_BOUNDARY" | tee -a "$OUT"
echo "safety-primitives sha256 (restore target): $ORIG_SAFETY" | tee -a "$OUT"

# E1 boundary — the per-mode option table stops rejecting options a mode cannot use,
# so `delete` would silently accept `newName` and ignoring it is the very defect the
# matrix exists to catch.
arm boundary "per-mode option rejection disabled" "$BOUNDARY" \
'    const irrelevant = Object.keys(args).filter((key) => !allowed.includes(key))
    if (irrelevant.length > 0) {' \
'    const irrelevant = Object.keys(args).filter((key) => !allowed.includes(key))
    if (false && irrelevant.length > 0) {'

# E2 rename — the rename stops counting AST reference sites, so the declaration is
# renamed and the call site keeps the old name: exactly what this gate measures.
arm rename "reference-site classification always false" "$ENGINE" \
'export function isReferenceSite(o: IdentifierOccurrence, _relType: string): boolean {
  if (o.isMemberName) return false' \
'export function isReferenceSite(o: IdentifierOccurrence, _relType: string): boolean {
  if (o) return false
  if (o.isMemberName) return false'

# E3 mask — `isCodeAt` reports every offset as code, so an identifier inside a
# comment becomes a rewrite candidate. The gate's ghost assertions are the measure.
arm mask "mask reports every offset as code" "$SAFETY" \
'export function isCodeAt(mask: Uint8Array, index: number): boolean {
  return index < 0 || index >= mask.length || mask[index] === 1' \
'export function isCodeAt(mask: Uint8Array, index: number): boolean {
  if (mask) return true
  return index < 0 || index >= mask.length || mask[index] === 1'

# E4 body — `inside-bottom` stops being recognized, so an insert lands at the wrong
# edge of the body. The gate asserts the actual byte position of the inserted text.
arm body "inside-bottom treated as inside-top" "$ENGINE" \
'    if (position === "inside-top" || position === "inside-bottom") {' \
'    if (position === "inside-top" || position === "inside-top") {'

# E5 freshness — a STALE CALLER stops blocking the rename, which is exactly the
# partial rename this gate exists to catch.
arm freshness "stale caller no longer blocks a rename" "$ENGINE" \
'  if (callerFileIds.length > 0) assertFreshFiles(raw, callerFileIds, `refactor ${symbolName}`)' \
'  if (callerFileIds.length > 0) void assertFreshFiles'

# E6 atomicity — the rollback loop stops restoring committed files, so a mid-commit
# failure leaves the first file written. The single most dangerous mutant here.
arm atomicity "rollback stops restoring committed files" "$ENGINE" \
'    for (const file of committed) {
      const snapshot = snapshots.get(file)!' \
'    for (const file of [] as string[]) {
      const snapshot = snapshots.get(file)!'

# E7 unit — the write guard stops firing, so a truncating replace is allowed.
arm unit "overwrite guard never fires" "$ENGINE" \
'  if (removed < WRITE_GUARD.minRemovedLines) return null' \
'  return null
  if (removed < WRITE_GUARD.minRemovedLines) return null'

# E8 integration — the post-edit reindex is skipped, so the index keeps the OLD
# bytes and the gate's "post-edit file is fresh" assertion is what catches it.
arm integration "post-edit reindex skipped" "$ENGINE" \
'    const reindexResult = await reindexFilesParallel(projectId as any, realpathSync(projectPath), changes.map((change) => ({ path: change.path, type: snapshots.get(change.path)!.existed ? "modified" as const : "added" as const })))' \
'    const reindexResult = { errors: 0, derived: undefined } as any
    void reindexFilesParallel'

# E9 e2e — this gate drives the COMPILED CLI and the real stdio server, so the
# mutant must land where it reads: dist. A dry run that writes is the defect its
# "dry-run performs zero writes" assertions measure.
arm e2e "dry run actually writes" "$ENGINE" \
'  if (request.dryRun === true) {' \
'  if (false as boolean) {'

# E11 honesty — a STATIC audit of the edit path's source: it fails if a raw-text
# identifier scan reappears. Planting one is the mutant its assertions measure.
arm honesty "raw-text identifierOffsets scan reintroduced" "$ENGINE" \
'    const reindexed = reindexErrors === 0' \
'    function identifierOffsets(t: string) { return t.split(" ") }
    void identifierOffsets
    const reindexed = reindexErrors === 0'

# E13 batch — the duplicate-target guard is removed, so two entries on one file both
# plan from the same pre-edit bytes and one change is silently discarded.
arm batch "duplicate batch target no longer refused" "$ENGINE" \
'      if (prior) {' \
'      if (false && prior) {'

# E10 corpus — a dry-run refactor must PLAN at least one change ("no silent no-op").
# Break the plan so a rename resolves to zero sites: the declaration-name lookup
# stops matching, so the corpus's own "planned at least one change" assertion fails.
# The gate accepts EITHER a named refusal OR a plan with >=1 change. The defect it
# exists to reject is the third outcome: a dry run that SUCCEEDS with zero planned
# changes. So the mutant must suppress the zero-site REFUSAL, not trigger it.
arm corpus "dry-run succeeds with zero planned changes (silent no-op)" "$ENGINE" \
'  if (renamedSites === 0) {' \
'  if (false) {' || true

# E12 docs — the generated page is checked against the registry and against the
# boundary table. Strip one accepted-option set from the registry so the page and
# the table disagree: exactly the drift this gate measures.
arm docs "registry modes disagree with the generated page" "$BOUNDARY" \
'  refactor: ["mode", "dryRun", "filePath", "symbolName", "lineStart", "newName", "format"],' \
'  refactor: ["mode", "dryRun", "filePath", "symbolName", "newName"],'

echo | tee -a "$OUT"
echo "RESULT passed=$PASS failed=$FAIL" | tee -a "$OUT"
restore
trap - EXIT
[ "$FAIL" -eq 0 ]
