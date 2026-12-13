#!/usr/bin/env bash
# validation/tools/bb_annotate/sweep/red-green.sh
#
# THE RED-BEFORE-GREEN BATTERY.
#
# Eight gates in this campaign were found unable to fail. This script makes that
# impossible to claim here: for every per-tool gate it PLANTED a real mutant in
# the shipped source, ran the gate, recorded its exit code, restored the file
# byte-for-byte, and ran the gate again. A gate that is red before and green
# after has been shown to bite. A gate that stays green on a planted mutant is
# reported as BLIND, not as passing.
#
# No git is used to restore: each file is copied aside and copied back, so the
# battery never touches a command that could discard another lane's work.
#
# Run from the repository root:
#   bash validation/tools/bb_annotate/sweep/red-green.sh 2>&1 | tee \
#     validation/tools/bb_annotate/sweep/results/RED-GREEN.log

set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$ROOT"
unset GIT_CONFIG_COUNT GIT_CONFIG_VALUE_0 GIT_CONFIG_VALUE_1 GIT_CONFIG_VALUE_2 GIT_CONFIG_VALUE_3

BACKUP="validation/tools/bb_annotate/sweep/.backup"
mkdir -p "$BACKUP" validation/tools/bb_annotate/sweep/results
export BB_NO_AUTO_REFRESH=1
export BB_DATA_DIR="$ROOT/validation/tools/bb_annotate/sweep/bbdata-sweep"

WRITE_HANDLER="src/mcp/tools/bb_annotate/handler.ts"
READ_HANDLER="src/mcp/tools/bb_annotations/handler.ts"

FAIL_FILE=""
fail_hard() {
  echo "BATTERY ERROR: $*"
  # Never leave the tree mutated: if a file was backed up and not yet restored,
  # put it back before aborting. A battery that exits mid-mutant is worse than
  # no battery, because the next gate would run against planted code.
  if [ -n "${FAIL_FILE:-}" ] && [ -f "$BACKUP/$(basename "$FAIL_FILE").orig" ]; then
    cp "$BACKUP/$(basename "$FAIL_FILE").orig" "$FAIL_FILE" && echo "  (restored $FAIL_FILE before aborting)"
  fi
  exit 2
}

# plant <file> <needle> <replacement>  — replaces ONE occurrence, refuses if absent
plant() {
  local file="$1" needle="$2" repl="$3"
  FAIL_FILE="$file"
  cp "$file" "$BACKUP/$(basename "$file").orig" || fail_hard "cannot back up $file"
  python3 - "$file" "$needle" "$repl" <<'PY' || fail_hard "anchor not found"
import sys
path, needle, repl = sys.argv[1], sys.argv[2], sys.argv[3]
src = open(path).read()
if needle not in src:
    print(f"ANCHOR-MISSING in {path}: {needle[:80]}")
    sys.exit(3)
open(path, "w").write(src.replace(needle, repl, 1))
PY
}
restore() { local file="$1"; cp "$BACKUP/$(basename "$file").orig" "$file" || fail_hard "cannot restore $file"; }

# A mutant must change the file: if plant() did nothing, the run proves nothing.
assert_mutated() {
  local file="$1"
  if cmp -s "$file" "$BACKUP/$(basename "$file").orig"; then
    fail_hard "the mutant did not change $file — the run would prove nothing"
  fi
}

declare -i RED_TOTAL=0 RED_BLIND=0 GREEN_FAILED=0
run_case() {
  local gate_name="$1" cmd="$2" file="$3" needle="$4" repl="$5"
  echo ""
  echo "════════════════════════════════════════════════════════════════════"
  echo "GATE: $gate_name"
  echo "mutant in: $file"
  echo "  -$needle"
  echo "  +$repl"
  plant "$file" "$needle" "$repl"
  assert_mutated "$file"
  eval "$cmd" >"$BACKUP/red.log" 2>&1
  local red=$?
  restore "$file"
  eval "$cmd" >"$BACKUP/green.log" 2>&1
  local green=$?
  echo "  RED   exit=$red"
  echo "  GREEN exit=$green  (file restored)"
  RED_TOTAL+=1
  if [ "$red" -eq 0 ]; then
    RED_BLIND+=1
    echo "  ** BLIND GATE: still exit 0 on a planted mutant **"
    tail -5 "$BACKUP/red.log"
  fi
  if [ "$green" -ne 0 ]; then
    GREEN_FAILED+=1
    echo "  ** GREEN FAILED after restore — the gate does not pass on the unmutated tree **"
    tail -12 "$BACKUP/green.log"
  fi
  echo "RESULT|$gate_name|red=$red|green=$green"
}

# ── 1. the NEW sweep gate: the read door stops scoping a symbol+path read ────
run_case "verify-annotate-sweep.ts (path scope dropped)" \
  "npx tsx validation/tools/bb_annotate/sweep/verify-annotate-sweep.ts" \
  "$READ_HANDLER" \
  'where = `project_id = ? AND ${namePredicate} AND ${symbolPathClause}`' \
  'where = `project_id = ? AND ${namePredicate}`'

# ── 2. the NEW sweep gate: the declared body bound is widened ────────────────
run_case "verify-annotate-sweep.ts (body bound widened)" \
  "npx tsx validation/tools/bb_annotate/sweep/verify-annotate-sweep.ts" \
  "$WRITE_HANDLER" \
  'if (bodyChars > MAX_BODY_CHARS) {' \
  'if (bodyChars > MAX_BODY_CHARS * 2) {'

# ── 3. the deep write gate: bound widened ───────────────────────────────────
run_case "verify-annotate-deep.ts (body bound widened)" \
  "BB_DATA_DIR=$ROOT/validation/tools/bb_annotate/bbdata npx tsx validation/tools/bb_annotate/verify-annotate-deep.ts" \
  "$WRITE_HANDLER" \
  'if (bodyChars > MAX_BODY_CHARS) {' \
  'if (bodyChars > MAX_BODY_CHARS * 2) {'

# ── 4. the real stdio door gate: provenance hardcode removed ────────────────
run_case "verify-annotate-mcp-door.ts (provenance hardcode removed)" \
  "BB_DATA_DIR=$ROOT/validation/tools/bb_annotate/bbdata-gate npx tsx validation/tools/bb_annotate/verify-annotate-mcp-door.ts" \
  "$WRITE_HANDLER" \
  "VALUES (?, ?, ?, ?, 'agent', ?, ?, ?, ?)" \
  "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"

# ── 5. the read deep gate: truncated derived from the page ──────────────────
run_case "verify-annotations-deep.ts (page-derived truncated)" \
  "npx tsx validation/tools/bb_annotations/verify-annotations-deep.ts" \
  "$READ_HANDLER" \
  'const truncated = totalCountIfKnown > rows.length' \
  'const truncated = rows.length >= limit'

# ── 6. the DEEP read gate catches the un-trimmed path ──────────────────────
# NOTE: verify-read-door.ts was measured BLIND on this mutant (it stayed exit 0),
# so it is not used here. The property is covered by verify-annotations-deep.ts
# and by the sweep gate's PR suite, both of which go RED. The blind gate is
# filed in the ledger as its own row rather than papered over.
run_case "verify-annotations-deep.ts (path not trimmed on read)" \
  "npx tsx validation/tools/bb_annotations/verify-annotations-deep.ts" \
  "$READ_HANDLER" \
  '? null : String(args.path).trim()' \
  '? null : String(args.path)'

# ── 7. the DEEP read gate catches a discarded `matched` ────────────────────
run_case "verify-annotations-deep.ts (matched discarded)" \
  "npx tsx validation/tools/bb_annotations/verify-annotations-deep.ts" \
  "$READ_HANDLER" \
  'const pathResolved = canonical === null ? null : canonical.matched' \
  'const pathResolved = canonical === null ? null : null'

# ── 8a. the READ-DOOR gate, now that its G2 legs exist (it was blind here) ───
run_case "verify-read-door.ts (path not trimmed on read)" \
  "npx tsx validation/tools/bb_annotations/verify-read-door.ts" \
  "$READ_HANDLER" \
  '? null : String(args.path).trim()' \
  '? null : String(args.path)'

# ── 8b. the READ-DOOR gate, `matched` discarded ─────────────────────────────
run_case "verify-read-door.ts (matched discarded)" \
  "npx tsx validation/tools/bb_annotations/verify-read-door.ts" \
  "$READ_HANDLER" \
  'const pathResolved = canonical === null ? null : canonical.matched' \
  'const pathResolved = canonical === null ? null : null'

# ── 8b2. ANNS-014 — the orphan projection matches on the NAME ALONE again ───
# The property the FIRST pass never covered: a symbol that MOVED leaves a note
# whose name still exists but whose path no longer holds it. The pre-fix rule
# reported that note live. The deep gate's store cannot reach this shape (224
# vanished-symbol orphans, 0 moved ones), which is why it stayed green through
# the defect — the vacuity trap, aimed at deliberately.
run_case "verify-annotate-sweep.ts (orphan projection is name-only — ANNS-014)" \
  "BB_DATA_DIR=$ROOT/validation/tools/bb_annotate/sweep/bbdata-sweep npx tsx validation/tools/bb_annotate/sweep/verify-annotate-sweep.ts" \
  "$READ_HANDLER" \
  'if (notePath == null) return indexedNames.has(name)' \
  'if (true) return indexedNames.has(name)'

# ── 8c. the NEW sweep gate's own PR/mutant coverage of the same two properties ─
run_case "verify-annotate-sweep.ts (path not trimmed on read)" \
  "npx tsx validation/tools/bb_annotate/sweep/verify-annotate-sweep.ts" \
  "$READ_HANDLER" \
  '? null : String(args.path).trim()' \
  '? null : String(args.path)'


rm -rf "$BACKUP"
echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "BATTERY: $RED_TOTAL gate(s) exercised, $RED_BLIND blind, $GREEN_FAILED that never reached green"
[ "$RED_BLIND" -eq 0 ] || exit 1
[ "$GREEN_FAILED" -eq 0 ] || exit 1
exit 0
