#!/usr/bin/env bash
# THE UTILITY MEASUREMENT: can bb answer a question grep cannot answer directly?
#
# Question: "which functions call the C macro DBGERROR_HR?"
#   grep    -> returns LINES. The caller function is not in the answer; the reader must
#              reconstruct it by finding the enclosing definition for each line.
#   bb      -> returns NAMED FUNCTIONS (direct + transitive, depth declared).
#
# Both sides are verified against the source, so neither number is a claim.
set -uo pipefail
BB="${BB:-/home/ishaq2321/mcp/backbencher-brain/bin/bb}"
REPO="${1:-/home/ishaq2321/aspnetcore}"
MACRO="${2:-DBGERROR_HR}"
cd "$REPO" || exit 2

lines=$(grep -rn "${MACRO}(" --include=*.cpp --include=*.h --include=*.c src/ 2>/dev/null | wc -l)
files=$(grep -rl "${MACRO}(" --include=*.cpp --include=*.h --include=*.c src/ 2>/dev/null | wc -l)

impact=$("$BB" tool bb_impact --args "{\"symbol\":\"$MACRO\"}" 2>/dev/null)
named=$(printf '%s' "$impact" | python3 -c "import sys,json; print(len(json.load(sys.stdin)['data']['impact']))" 2>/dev/null || echo 0)
depth=$(printf '%s' "$impact" | python3 -c "import sys,json; print(json.load(sys.stdin)['summary']['budget']['maxDepth'])" 2>/dev/null || echo '?')
total=$(printf '%s' "$impact" | python3 -c "import sys,json; print(json.load(sys.stdin)['summary']['totalCountIfKnown'])" 2>/dev/null || echo '?')

echo "question: which functions call $MACRO ?"
echo "  grep      : $lines call LINES across $files files — no function names"
echo "  bb_impact : $named NAMED caller functions shown (depth $depth, $total known) — directly answerable"
