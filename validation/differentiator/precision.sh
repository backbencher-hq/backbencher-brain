#!/usr/bin/env bash
# Audits the PRECISION of recovered cross-language facts against the source.
# Each fact is (source symbol, source file, stored call-site line, target symbol).
# A fact is CORRECT when the stored line really contains the target symbol.
set -uo pipefail
DB="${1:-$HOME/.bb/projects/c5afae0c03be51447161b2dd36e59d49e4484f5d/brain.db}"
REPO="${2:-/home/ishaq2321/aspnetcore}"
N="${3:-60}"
[ -f "$DB" ] || { echo "no index at $DB"; exit 2; }
tmp=$(mktemp)
sqlite3 -separator '|' "$DB" "
SELECT s1.name, f1.relative_path, json_extract(r.metadata,'\$.line'), s2.name, f2.relative_path
FROM brain_relationship r
JOIN brain_symbol s1 ON s1.id = r.source_symbol_id
JOIN brain_symbol s2 ON s2.id = r.target_symbol_id
JOIN brain_file f1 ON f1.id = s1.file_id
JOIN brain_file f2 ON f2.id = s2.file_id
WHERE r.is_cross_language = 1 AND json_extract(r.metadata,'\$.line') IS NOT NULL
ORDER BY RANDOM() LIMIT $N;" > "$tmp"
ok=0; bad=0
cd "$REPO" || exit 2
while IFS='|' read -r src sfile line tgt tfile; do
  [ -z "${line:-}" ] && continue
  if sed -n "${line}p" "$sfile" 2>/dev/null | grep -q "$tgt"; then
    ok=$((ok+1))
  else
    bad=$((bad+1)); echo "  WRONG: $sfile:$line does not contain $tgt"
  fi
done < "$tmp"
total=$((ok+bad))
rm -f "$tmp"
echo "cross-language fact precision: $ok correct / $bad wrong of $total"
[ "$bad" -eq 0 ] || exit 1
