#!/bin/bash
# Phase 1a: run every accepted row's accept_cmd under bash and compare exit to declared.
pass=0; fail=0; bad=""
while IFS= read -r line; do
  [[ "$line" != "| \`"* ]] && continue
  [[ "$line" != *"**FIXED**"* && "$line" != *"**PARTIAL**"* ]] && continue
  id=$(echo "$line" | sed -E 's/^\| `([A-Z0-9-]+)`.*/\1/')
  cmd=$(echo "$line" | sed -nE 's/.*accept_cmd: `([^`]+)`.*/\1/p')
  ex=$(echo "$line" | sed -nE 's/.*accept_exit: ([0-9]+).*/\1/p')
  [ -z "$cmd" ] && { echo "NO-CMD   $id"; fail=$((fail+1)); bad="$bad\n  $id: no accept_cmd"; continue; }
  [ -z "$ex" ] && ex=0
  out=$(eval "$cmd" 2>&1); a=$?
  if [ "$a" -eq "$ex" ]; then pass=$((pass+1)); printf "ok       %-8s exit %s\n" "$id" "$a"
  else fail=$((fail+1)); printf "FAIL     %-8s want %s got %s\n" "$id" "$ex" "$a"; bad="$bad\n  $id: want $ex got $a"; fi
done < docs/index-integrity/BOARD.md
echo "----"
echo "accept_cmd: $pass passed, $fail failed"
[ -n "$bad" ] && echo -e "$bad"
[ "$fail" -eq 0 ]
