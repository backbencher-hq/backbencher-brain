#!/usr/bin/env bash
# Measure one command, print wall seconds with millisecond precision.
# Uses bash EPOCHREALTIME to avoid /usr/bin/time rounding.
export BB_NO_AUTO_REFRESH=1
ts() { date +%s%3N; }
run_one() {
  local label="$1"; shift
  local t0 t1
  t0=$(ts)
  "$@" >/dev/null 2>&1
  local rc=$?
  t1=$(ts)
  echo "$(( t1 - t0 ))|$rc"
}
