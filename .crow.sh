#!/bin/bash
while IFS= read -r id; do
  # find commits whose message names this id explicitly
  hit=$(git log --all --format="%h %s" 2>/dev/null | grep -E "(^|[( ])$id([,)/ ]|$)" | head -2)
  if [ -n "$hit" ]; then echo "=== $id"; echo "$hit" | sed 's/^/   /'
  else echo "=== $id  (no commit message names it)"; fi
done < .placeholders.txt
