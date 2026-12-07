#!/usr/bin/env bash
# Keep running resumable passes until Jina coverage stops improving.
cd <corpus-root>/mcp/backbencher-brain
DB=$(find .cmp/ab/whead -name brain.db | head -1)
count() { python3 -c "
import sqlite3;c=sqlite3.connect('file:$DB?mode=ro',uri=True)
print(c.execute(\"SELECT count(*) FROM brain_semantic_embedding WHERE embedding_model LIKE 'jina%'\").fetchone()[0])"; }
prev=0; stall=0
for i in $(seq 1 60); do
  .artifacts/embbench/run-backfill.sh >> .artifacts/proof/drain.log 2>&1 || true
  now=$(count)
  echo "pass $i: $now symbols (delta $((now-prev)))"
  if [ "$now" -le "$prev" ]; then stall=$((stall+1)); else stall=0; fi
  [ "$stall" -ge 3 ] && { echo "no progress across 3 passes; stopping"; break; }
  [ "$now" -ge 419000 ] && { echo "target reached"; break; }
  prev=$now
done
echo "FINAL: $(count) symbols"
