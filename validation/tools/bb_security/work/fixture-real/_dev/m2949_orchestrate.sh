#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════════
#  #2949 device run — single-call orchestrator
# ══════════════════════════════════════════════════════════════════════
# A backgrounded driver gets reaped between tool calls on this host (observed
# twice: once mid-Gradle, once while only waiting), so everything happens
# inside ONE call, in this order:
#
#   1. start the device harness in the background of THIS shell
#   2. wait for E2E2949_PARTICIPANT_READY (harness holds the frame)
#   3. fire the REAL stale-session sweep (the fixture's `send`)
#   4. automate the tray tap via adb and report what the tap produced
#   5. wait out the harness and print the verdict markers
#
# Time-boxed by the caller. Nothing is echoed that should not be.
set -uo pipefail

ROOT=<corpus-root>/SampleApp
LOG=/tmp/m2949_run.log
DEVICE="${DEVICE:-R5CN909XW1M}"
HOLD="${HOLD:-150}"
PKG=com.sampleapp.app
DEADLINE=$(( $(date +%s) + ${BUDGET:-540} ))

cd "$ROOT"
: > "$LOG"

if [ ! -f /tmp/m2949_pw.env ]; then
  echo "FATAL: /tmp/m2949_pw.env missing — run the fixture seed first"; exit 2
fi
# shellcheck disable=SC1091
source /tmp/m2949_pw.env

# ── 1a. headroom gate ──────────────────────────────────────────────────
# The harness failed to load once purely because this host was starved
# (446 MB free / load 26): "Connection closed before test suite loaded". That
# is a host-side symptom, not an app one, so wait for a real window before
# spending the build+install. Bounded by GATE so a busy host cannot eat the
# whole call.
GATE=$(( $(date +%s) + ${GATE_BUDGET:-200} ))
MIN_MB=${MIN_MB:-1600}
# This host runs a permanent agent fleet (load 15-26 is normal here), so the
# load criterion is only a sanity ceiling: the observed failure mode was free
# memory, not CPU. The previous failed load ran at 150-446 MB free.
MIN_LOAD_HEADROOM=${MIN_LOAD_HEADROOM:-40}
while [ "$(date +%s)" -lt "$GATE" ]; do
  AVAIL=$(free -m | awk '/^Mem:/{print $7}')
  LOAD1=$(cut -d' ' -f1 /proc/loadavg | cut -d. -f1)
  if [ "$AVAIL" -ge "$MIN_MB" ] && [ "$LOAD1" -lt "$MIN_LOAD_HEADROOM" ]; then
    echo "### gate open: avail=${AVAIL}MB load=${LOAD1}"
    break
  fi
  echo "### gate wait: avail=${AVAIL}MB load=${LOAD1} (need ${MIN_MB}MB / load<${MIN_LOAD_HEADROOM})"
  sleep 15
done

echo "### avail=$(free -m | awk '/^Mem:/{print $7}')MB load=$(cut -d' ' -f1 /proc/loadavg)"
echo "### starting harness (hold=${HOLD}s)"

# Up to two launch attempts: on a starved host the app process can be torn down
# before the suite reports in ("Connection closed before test suite loaded").
# That is a load symptom, not a harness defect, so retrying once (the APK is
# already built and installed after the first attempt) is legitimate and cheap —
# the difference is recorded in the log either way.
ready=0
for attempt in 1 2; do
  echo "### harness attempt ${attempt}"
  flutter test integration_test/connections/session_auto_ended_e2e_test.dart \
    -d "$DEVICE" \
    --dart-define=E2E_2949_PARTICIPANT_PASSWORD="$E2E_2949_PARTICIPANT_PASSWORD" \
    --dart-define=SESSION_HOLD_SECONDS="$HOLD" >> "$LOG" 2>&1 &
  TEST_PID=$!
  echo "### harness pid=$TEST_PID"

  # ── 2. wait for the hold ──────────────────────────────────────────────
  while [ "$(date +%s)" -lt "$DEADLINE" ]; do
    if ! kill -0 "$TEST_PID" 2>/dev/null; then break; fi
    if grep -q "E2E2949_PARTICIPANT_READY" "$LOG" 2>/dev/null; then ready=1; break; fi
    sleep 5
  done

  [ "$ready" -eq 1 ] && break

  wait "$TEST_PID" 2>/dev/null
  if grep -q "Connection closed before test suite loaded" "$LOG" 2>/dev/null && [ "$attempt" -eq 1 ]; then
    echo "### attempt ${attempt} died before the suite loaded (host pressure) — relaunching"
    continue
  fi
  break
done

if [ "$ready" -ne 1 ]; then
  echo "### NOT_READY — harness exited or budget elapsed before the hold"
  echo "### ---- log tail ----"; tail -25 "$LOG"
  exit 3
fi

grep -E "E2E2949_PARTICIPANT_(TOKEN|PERM)" "$LOG" | sed 's/^/### /'
echo "### READY — firing the real sweep"

# ── 3. the REAL production sweep ────────────────────────────────────────
cd "$ROOT/functions"
env -u http_proxy -u https_proxy \
  GOOGLE_APPLICATION_CREDENTIALS="$ROOT/mcp-servers/firebase-service-account.json" \
  node ../_dev/m2949_session_auto_ended_fixture.js send 2>&1 | sed 's/^/### SEND /'

# ── 4. tap the tray entry ───────────────────────────────────────────────
cd "$ROOT"

# FCM delivery is not instantaneous, so poll the shade for the entry instead of
# betting on one fixed sleep. Expand, dump, search; repeat until found or the
# poll budget runs out.
found=0
for attempt in $(seq 1 8); do
  sleep 5
  adb -s "$DEVICE" shell cmd statusbar expand-notifications >/dev/null 2>&1
  sleep 2
  adb -s "$DEVICE" shell uiautomator dump /sdcard/m2949_ui.xml >/dev/null 2>&1
  adb -s "$DEVICE" pull /sdcard/m2949_ui.xml /tmp/m2949_ui.xml >/dev/null 2>&1
  if grep -q "Session ended due to inactivity" /tmp/m2949_ui.xml 2>/dev/null; then
    found=1
    echo "### tray entry found on poll attempt ${attempt}"
    break
  fi
  echo "### poll ${attempt}/8: entry not in the shade yet"
done

if [ "$found" -eq 1 ]; then
  echo "### tray entry FOUND"
  BOUNDS=$(grep -o 'text="Session ended due to inactivity"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' /tmp/m2949_ui.xml \
    | grep -o 'bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' | head -1)
  if [ -z "$BOUNDS" ]; then
    BOUNDS=$(grep -o 'bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' /tmp/m2949_ui.xml | head -1)
    echo "### (exact-node bounds missing; falling back to first node)"
  fi
  echo "### $BOUNDS"
  COORDS=$(echo "$BOUNDS" | grep -o '[0-9]\+' | paste -sd' ')
  read -r X1 Y1 X2 Y2 <<< "$COORDS"
  if [ -n "${X1:-}" ] && [ -n "${Y1:-}" ]; then
    CX=$(( (X1 + X2) / 2 )); CY=$(( (Y1 + Y2) / 2 ))
    echo "### tapping ($CX,$CY)"
    adb -s "$DEVICE" shell input tap "$CX" "$CY"
  else
    echo "### could not derive coordinates"
  fi
else
  echo "### tray entry NOT FOUND in the shade dump (first 300 chars of xml):"
  head -c 300 /tmp/m2949_ui.xml 2>/dev/null | sed 's/^/### /'
fi

adb -s "$DEVICE" shell cmd statusbar collapse >/dev/null 2>&1

# ── 5. verdict ──────────────────────────────────────────────────────────
while kill -0 "$TEST_PID" 2>/dev/null && [ "$(date +%s)" -lt "$DEADLINE" ]; do sleep 5; done

echo "### ---- E2E markers ----"
grep -E "E2E2949_" "$LOG" | sed 's/^/### /'
echo "### ---- result ----"
grep -E "All tests passed|Some tests failed|EXIT=|Test failed" "$LOG" | tail -6 | sed 's/^/### /'
echo "### ---- log tail ----"
tail -12 "$LOG" | sed 's/^/### /'
