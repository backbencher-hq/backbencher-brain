#!/usr/bin/env bash
# Re-derives the DIFFERENTIATOR.md numbers from the aspnetcore index.
# Every figure in benchmarks/results/DIFFERENTIATOR.md must be reproducible by this script.
set -uo pipefail
DB="$HOME/.bb/projects/c5afae0c03be51447161b2dd36e59d49e4484f5d/brain.db"
REPO="/home/ishaq2321/aspnetcore"
[ -f "$DB" ] || { echo "no index at $DB — run: bb index $REPO && bb index $REPO --post"; exit 2; }

echo "=== 1. repo scale ==="
sqlite3 "$DB" "SELECT 'files='||(SELECT COUNT(*) FROM brain_file),
                      'symbols='||(SELECT COUNT(*) FROM brain_symbol),
                      'relationships='||(SELECT COUNT(*) FROM brain_relationship),
                      'cross_language='||(SELECT COUNT(*) FROM brain_relationship WHERE is_cross_language=1);"

echo "=== 2. cross-language targets: the macro share ==="
sqlite3 "$DB" "SELECT s2.name, COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol s2 ON s2.id=r.target_symbol_id
  WHERE r.is_cross_language=1 GROUP BY 1 ORDER BY c DESC LIMIT 8;"

echo "=== 3. every edge has a different name on each end (a call should name its callee) ==="
sqlite3 "$DB" "SELECT COUNT(*) FROM brain_relationship r
  JOIN brain_symbol s1 ON s1.id=r.source_symbol_id
  JOIN brain_symbol s2 ON s2.id=r.target_symbol_id
  WHERE r.is_cross_language=1 AND s1.name <> s2.name;"

echo "=== 4. the three real correspondences: does bb store a fact? ==="
for s in focusBySelector focus attachWebRendererInterop GetServiceCurrentState; do
  n=$(cd "$REPO" && /home/ishaq2321/mcp/backbencher-brain/bin/bb tool bb_cross_language --args "{\"symbol\":\"$s\"}" 2>/dev/null \
      | grep -oE '"factCount": ?[0-9]+' | head -1 | grep -oE '[0-9]+')
  echo "  $s: factCount=${n:-?}"
done

echo "=== 5. impact at scale: bb vs grep ==="
for s in IHttpContext IHttpServer SetApplicationEnvironmentVariables; do
  bb=$(cd "$REPO" && /home/ishaq2321/mcp/backbencher-brain/bin/bb tool bb_impact --args "{\"symbol\":\"$s\"}" 2>/dev/null \
       | grep -oE '"shownCount": ?[0-9]+' | head -1 | grep -oE '[0-9]+')
  g=$(cd "$REPO" && grep -rl "$s" --include=*.cs --include=*.cpp --include=*.h src/ 2>/dev/null | wc -l)
  echo "  $s: bb=${bb:-0} grep_files=$g"
done

echo "=== 6. the disclosure defect (health says complete) ==="
sqlite3 "$DB" "SELECT 'stored_status='||status FROM brain_index_status
  WHERE project_id='c5afae0c03be51447161b2dd36e59d49e4484f5d';"
