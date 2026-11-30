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

echo "=== 2. cross-language targets: these are REAL C macro definitions, not noise ==="
sqlite3 "$DB" "SELECT s2.name, COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol s2 ON s2.id=r.target_symbol_id
  WHERE r.is_cross_language=1 GROUP BY 1 ORDER BY c DESC LIMIT 8;"

echo "=== 3. NOTE: different names is EXPECTED for a call edge (caller != callee) —" 
echo "       this count is NOT evidence of fabrication; it was the retracted metric. ==="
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

echo "=== 5. NOTE: no bb_impact-vs-grep result exists — that test was RETRACTED ==="
echo "  grep counts MENTIONS (and matched IHttpContextAccessor as a substring); bb_impact reports"
echo "  reverse DEPENDENTS. The two are not comparable. See DIFFERENTIATOR.md Test 2."
echo "  substring vs exact-word, showing why the original baseline was invalid:"
for s in IHttpContext HttpContext; do
  echo "    $s: substring_files=$(cd "$REPO" && grep -rl "$s" --include=*.cs src/ 2>/dev/null | wc -l) exact_word_files=$(cd "$REPO" && grep -rlw "$s" --include=*.cs src/ 2>/dev/null | wc -l)"
done

echo "=== 5b. are the stored cpp->c edges REAL calls? (the correction) ==="
echo "  avoid_restart.cpp DBGERROR_HR call sites: $(grep -c 'DBGERROR_HR' "$REPO/src/Installers/Windows/AspNetCoreModule-Setup/CustomAction/avoid_restart.cpp")"
sqlite3 "$DB" "SELECT '  edge resolves to: '||s2.name||' at '||f2.relative_path||':'||s2.line_start FROM brain_relationship r JOIN brain_symbol s2 ON s2.id=r.target_symbol_id JOIN brain_file f2 ON f2.id=s2.file_id WHERE r.is_cross_language=1 AND s2.name='DBGERROR_HR' LIMIT 1;"

echo "=== 5c. the discarding defect (722 stored, 0 reported) ==="
cd "$REPO" && for s in DBGERROR_HR GetServiceCurrentState; do
  /home/ishaq2321/mcp/backbencher-brain/bin/bb tool bb_cross_language --args "{\"symbol\":\"$s\"}" 2>/dev/null | python3 -c "
import sys,json
d=json.load(sys.stdin)
print('  $s: storedRowCount=%s factCount=%s unpairableRowCount=%s' % (d.get('storedRowCount'),d.get('factCount'),d.get('unpairableRowCount')))"
done
cd - >/dev/null

echo "=== 6. the disclosure defect (health says complete) ==="
sqlite3 "$DB" "SELECT 'stored_status='||status FROM brain_index_status
  WHERE project_id='c5afae0c03be51447161b2dd36e59d49e4484f5d';"
