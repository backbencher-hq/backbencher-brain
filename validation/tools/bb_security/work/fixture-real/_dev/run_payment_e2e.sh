#!/usr/bin/env bash
# =============================================================================
# [M15 #2664] Host runner for the Stripe payment E2E (real device, test mode)
# =============================================================================
# Usage: bash _dev/run_payment_e2e.sh
#
# Prereqs:
#   - .env.master holds the key NAMES/VALUES (this script never prints values)
#   - device attached (adb), e2e fixture business biz-oms-test-001 live
#
# Creates/uses the dedicated E2E account via the Firebase identitytoolkit REST
# API, then runs the on-device suite with --dart-define secrets that are never
# echoed to the log.
set -uo pipefail

cd "$(dirname "$0")/.."

# ── Load env (key names only in output) ──────────────────────────────────────
declare -A ENVV=()
while IFS='=' read -r k v; do
  [[ "$k" =~ ^[A-Z0-9_]+$ ]] && ENVV["$k"]="$v"
done < <(tr -d '\r' < .env.master)

API_KEY="${ENVV[FIREBASE_API_KEY]:-}"
PUB_KEY="${ENVV[NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY]:-${ENVV[STRIPE_TEST_PUBLISHABLE_KEY]}}"

for required in FIREBASE_API_KEY STRIPE_PUBLISHABLE; do
  :
done
if [[ -z "$API_KEY" ]]; then echo "FATAL: FIREBASE_API_KEY missing in .env.master"; exit 1; fi
if [[ -z "$PUB_KEY" ]]; then echo "FATAL: Stripe publishable key missing"; exit 1; fi

EMAIL="e2e-payments@sampleapp.test"
PASSWORD="E2ePay!2026test"

# ── Ensure the E2E account exists (idempotent) ──────────────────────────────
echo "── ensuring E2E account exists (identitytoolkit signUp, idempotent) ──"
HTTP_CODE=$(curl -s -o /tmp/e2e_signup.json -w "%{http_code}" \
  -X POST "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"${EMAIL}\",\"password\":\"${PASSWORD}\",\"returnSecureToken\":true}")
if [[ "$HTTP_CODE" != "200" ]]; then
  # 400 EMAIL_EXISTS → fine; anything else is fatal
  if ! grep -q "EMAIL_EXISTS" /tmp/e2e_signup.json; then
    echo "FATAL: account bootstrap failed (HTTP $HTTP_CODE)"
    rm -f /tmp/e2e_signup.json
    exit 1
  fi
fi
rm -f /tmp/e2e_signup.json
echo "── account ready ──"

# The flutter tool ↔ app harness WebSocket talks to localhost; a system
# proxy would intercept and break the upgrade handshake. Scrub proxy vars.
export PATH="$PATH:$HOME/Android/Sdk/platform-tools"
export NO_PROXY="localhost,127.0.0.1"
export no_proxy="localhost,127.0.0.1"
export http_proxy= https_proxy= HTTP_PROXY= HTTPS_PROXY=
DEVICE=$(adb devices | awk '/device$/{print $1; exit}')
if [[ -z "$DEVICE" ]]; then echo "FATAL: no adb device"; exit 1; fi
echo "── device: $DEVICE ──"

# ── Run the on-device suite (dart-defines are NOT echoed) ───────────────────
flutter test integration_test/user/stripe_payment_e2e_test.dart \
  --dart-define=E2E_PAYMENT_EMAIL="$EMAIL" \
  --dart-define=E2E_PAYMENT_PASSWORD="$PASSWORD" \
  --dart-define=STRIPE_PUBLISHABLE_KEY="$PUB_KEY" \
  -d "$DEVICE" \
  2>&1 | tee /tmp/pay_e2e.log | grep -E "PAY_E2E|All tests passed|Some tests failed|EXCEPTION|FATAL"

exit "${PIPESTATUS[0]}"
