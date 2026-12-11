#!/usr/bin/env bash
# Compiled-CLI latency harness for bb_doc / bb_edit.
# Method: each sample is a fresh `node bin/bb tool ...` process.
# Startup is measured separately with `node bin/bb version` (n=5) and subtracted.
set -uo pipefail
export BB_NO_AUTO_REFRESH=1
REPO=<corpus-root>/mcp/backbencher-brain
cd "$REPO"
now_ms() { python3 -c 'import time;print(int(time.time()*1000))'; }

startup_series=""
for i in 1 2 3 4 5; do
  a=$(now_ms); node bin/bb version >/dev/null 2>&1; b=$(now_ms)
  startup_series="$startup_series $((b-a))"
done
startup=$(python3 - <<PY
s=[int(x) for x in "$startup_series".split()]
s.sort()
print(s[len(s)//2])
PY
)
echo "startup_median_ms=$startup (series:$startup_series)"
echo "---"
run() {
  local label="$1"; shift
  local series=""
  for i in 1 2 3 4 5; do
    a=$(now_ms)
    out=$("$@" 2>/tmp/perf-err.txt)
    b=$(now_ms)
    rc=$?
    series="$series $((b-a))"
    bytes=${#out}
  done
  echo "$label wall_ms:$series bytes=$bytes rc=$rc net_of_startup=$(python3 -c "
s=[int(x) for x in '$series'.split()]
s.sort(); import sys
print([x-$startup for x in s])")"
}
