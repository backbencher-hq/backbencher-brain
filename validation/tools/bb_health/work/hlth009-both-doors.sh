#!/usr/bin/env bash
# HLTH-009: EVERY DOOR that exposes an exit code, in all three states.
#
# The lesson this file exists to encode: the first fix was verified at the door
# that was changed and not at the door a user or script actually calls. So this
# runs BOTH doors — `bb health` and `bb tool bb_health` — against the SAME store
# shape, for all three states, and asserts they agree.
set -uo pipefail
cd "$(dirname "$0")/../../../.."

WS="$(pwd)"
FIX="$WS/validation/tools/bb_health/work/doorfix"
rm -rf "$FIX"; mkdir -p "$FIX/src"
for i in $(seq 0 9); do printf 'export function fn%s(): number {\n  return %s\n}\n' "$i" "$i" > "$FIX/src/f$i.ts"; done

export BB_NO_AUTO_REFRESH=1
export BB_DATA_DIR="$WS/validation/tools/bb_health/work/doordata"
run() { npx tsx src/cli/index.ts "$@" >/dev/null 2>&1; echo $?; }

# index the fixture (creates a store)
run index "$FIX" >/dev/null
DB=$(find "$BB_DATA_DIR/projects" -name brain.db | head -1)
PID=$(basename "$(dirname "$DB")")

echo "store=$PID"
echo
printf "%-34s %-14s %-12s %s\n" "state" "bb health" "bb tool" "agree"
printf "%-34s %-14s %-12s %s\n" "---------------------------------" "---------" "--------" "-----"

assert_row() {
  local label="$1"; local h="$2"; local t="$3"
  local ok="NO"; [ "$h" = "$t" ] && ok="yes"
  printf "%-34s %-14s %-12s %s\n" "$label" "exit=$h" "exit=$t" "$ok"
  [ "$ok" = "yes" ] || FAILED=1
}
FAILED=0

# ── state 1: undetermined (default call, no battery) ──────────────────────
H=$(run health "$FIX")
T=$(run tool bb_health --dir "$FIX")
assert_row "undetermined (default)" "$H" "$T"

# ── state 2: unhealthy (battery, and this fixture has no vectors) ─────────
H=$(run health "$FIX" --integrity)
T=$(run tool bb_health --dir "$FIX" --args '{"integrity":true}')
assert_row "unhealthy (--integrity)" "$H" "$T"

# ── state 3: unhealthy via a cheap-path error finding ─────────────────────
sqlite3 "$DB" "UPDATE brain_index_status SET total_files=20, indexed_files=5, status='complete' WHERE project_id='$PID';"
H=$(run health "$FIX")
T=$(run tool bb_health --dir "$FIX")
assert_row "unhealthy (cheap path, shortfall)" "$H" "$T"

echo
if [ "$FAILED" = "0" ]; then echo "BOTH DOORS AGREE IN ALL STATES: PASS"; else echo "DOORS DISAGREE: FAIL"; fi
exit "$FAILED"
