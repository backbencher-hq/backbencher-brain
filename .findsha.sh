#!/bin/bash
# For each placeholder row, find the commit that touched the file(s) named in its accept_cmd
# or its proof, and report the best candidate SHA.
while IFS= read -r id; do
  line=$(grep -E "^\| \`$id\`" docs/index-integrity/BOARD.md)
  # collect paths mentioned in the row (proof scripts, source files)
  files=$(echo "$line" | grep -oE '(src|script|test)/[A-Za-z0-9_./-]+\.(ts|mts|mjs|json)' | sort -u | head -4)
  echo "=== $id"
  for f in $files; do
    [ -e "$f" ] || continue
    sha=$(git log -1 --format="%h %s" -- "$f" 2>/dev/null)
    echo "   $f -> $sha"
  done
done < .placeholders.txt
