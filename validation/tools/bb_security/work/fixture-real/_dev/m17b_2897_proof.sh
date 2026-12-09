#!/usr/bin/env bash
# M17b #2897 — live proof runbook.
#
# Drives the production server against _dev/m17b_mock_postgrest.js so the theme
# config read fails while the business lookup succeeds, then records the
# rendered HTML and the markers that distinguish the two outcomes:
#
#   "retry surface"  → "We couldn't load this page" + "Try Again"  (correct)
#   bare default theme → configured theme absent, no retry surface (the bug)
#
# Usage:  bash _dev/m17b_2897_proof.sh <fail|ok> <label>
#   e.g.  bash _dev/m17b_2897_proof.sh fail before
#         bash _dev/m17b_2897_proof.sh fail after
#         bash _dev/m17b_2897_proof.sh ok   after
set -uo pipefail

MODE="${1:-fail}"
LABEL="${2:-run}"
ROOT="<corpus-root>/SampleApp"
APP="$ROOT/website"
EVID="$ROOT/_dev/m17b_evidence"
MOCK_PORT=54329
APP_PORT=3102
SLUG="mock-2897"

mkdir -p "$EVID"
OUT="$EVID/2897_${LABEL}_${MODE}.html"

cleanup() {
  # Bracket patterns so a `pkill -f` never matches this script's own cmdline.
  pkill -f "[n]ext-server" 2>/dev/null
  pkill -f "[n]ext start -p ${APP_PORT}" 2>/dev/null
  pkill -f "[m]17b_mock_postgrest" 2>/dev/null
  sleep 1
}
cleanup

echo "=== build on disk: $(cat "$APP/.next/BUILD_ID" 2>/dev/null || echo MISSING) ==="

MOCK_PORT=$MOCK_PORT MOCK_CONFIG_MODE="$MODE" nohup node "$ROOT/_dev/m17b_mock_postgrest.js" \
  > "/tmp/m17b_mock_${LABEL}.log" 2>&1 &
sleep 1

( cd "$APP" && \
  NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:${MOCK_PORT}" \
  NEXT_PUBLIC_SUPABASE_ANON_KEY="mock-anon-key" \
  NO_PROXY='*' no_proxy='*' \
  nohup ./node_modules/.bin/next start -p "$APP_PORT" \
  > "/tmp/m17b_server_${LABEL}.log" 2>&1 & )

# Readiness: the first SSR request is the slow one (route compile + fetch).
# Accept ANY HTTP status — the fault case legitimately answers 5xx, and waiting
# for 200 would spin until the loop budget was spent (#2897 harness bug).
READY_CODE=""
for i in $(seq 1 30); do
  code=$(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' --max-time 25 \
    "http://127.0.0.1:${APP_PORT}/b/${SLUG}" 2>/dev/null)
  if [ -n "$code" ] && [ "$code" != "000" ]; then READY_CODE="$code"; break; fi
  sleep 2
done
echo "=== readiness response: HTTP ${READY_CODE:-none} ==="

echo "=== mock: $(cat "/tmp/m17b_mock_${LABEL}.log" 2>/dev/null) ==="

HTTP=$(curl -s --noproxy '*' -o "$OUT" -w '%{http_code}' --max-time 40 \
  "http://127.0.0.1:${APP_PORT}/b/${SLUG}")

# Markers must come from RENDERED markup. The inlined i18n catalog in the RSC
# payload contains every string in the app, so grepping the raw HTML for copy
# is an instrument that lies (it matched "Try Again" on a 404 page). Extract
# the rendered heading + title instead, and count only real markup occurrences.
H1=$(python3 - "$OUT" <<'PY'
import re, sys
html = open(sys.argv[1], encoding='utf-8', errors='replace').read()
# Strip the RSC flight payload so only server-rendered markup remains.
markup = re.sub(r'<script[^>]*>.*?</script>', '', html, flags=re.S)
h1 = re.findall(r'<h1[^>]*>(.*?)</h1>', markup, flags=re.S)
print(' | '.join(re.sub(r'<[^>]+>', '', h.strip())[:80] for h in h1[:3]) or '(none)')
PY
)
TITLE=$(grep -o "<title>[^<]*</title>" "$OUT" 2>/dev/null | head -1)
# Theme identity from markup classes, not from the payload.
THEME=$(python3 - "$OUT" <<'PY'
import re, sys
html = open(sys.argv[1], encoding='utf-8', errors='replace').read()
markup = re.sub(r'<script[^>]*>.*?</script>', '', html, flags=re.S)
found = sorted(set(re.findall(r'classic-[a-z-]+', markup)))[:4]
print(' '.join(found) or '(no classic-* markers)')
PY
)
ATTEMPTS=$(grep -c "\[theme-config\]" "/tmp/m17b_server_${LABEL}.log" 2>/dev/null || true)
LOOKUP_FAIL=$(grep -c "business-lookup" "/tmp/m17b_server_${LABEL}.log" 2>/dev/null || true)
MOCK_REQS=$(grep -c "mock-postgrest\] #" "/tmp/m17b_mock_${LABEL}.log" 2>/dev/null || true)
CONFIG_REQS=$(grep -c "business_website_config" "/tmp/m17b_mock_${LABEL}.log" 2>/dev/null || true)

echo "=== RESULT [${LABEL} / config-mode=${MODE}] ==="
echo "HTTP=$HTTP"
echo "rendered_h1='${H1}'"
echo "title=$TITLE"
echo "theme_markup='${THEME}'"
echo "server_theme_config_logs=$ATTEMPTS  server_business_lookup_logs=$LOOKUP_FAIL"
echo "mock_requests_seen=$MOCK_REQS  of_which_config_reads=$CONFIG_REQS"
echo "html_saved=$OUT"
echo "--- mock request log (tail) ---"
tail -8 "/tmp/m17b_mock_${LABEL}.log" 2>/dev/null
echo "--- server log (theme-config + errors) ---"
grep -E "theme-config|business-site|Error" "/tmp/m17b_server_${LABEL}.log" 2>/dev/null | head -10

cleanup
exit 0
