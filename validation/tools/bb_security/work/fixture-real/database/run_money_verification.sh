#!/usr/bin/env bash
# ============================================================================
# M14 #2810 — MONEY VERIFICATION BATTERY (one command, must-pass gate)
# ============================================================================
# Author: Muhammad Ishaq Khan
# Created: 2026-09-04
#
# WHY: M14's money work (Stripe, currencies, refunds, wallet ledger, FX, fee
# policy) is live-verified, but the verification is scattered across jest
# suites, live-DB probes, and Flutter/website tests with no single entry
# point. Every agent touching a money file MUST run this battery and post
# the summary on their issue BEFORE the issue can close.
#
# Design rules (#2810 v2):
#   1. EXPLICIT MANIFEST — never a glob. Money tests live in FOUR directories
#      (root, test/utils, test/services, test/security). A missing/renamed
#      test file is a loud ERROR, never silence.
#   2. Invariant pack (money_invariants.test.js, I1–I8) is part of the
#      manifest — the 6-EUR-charged-as-6-HUF bug class must fail here.
#   3. DB legs (live probes) run only when `supabase db query --linked`
#      works; they SKIP LOUDLY otherwise. A skipped DB leg never blocks a
#      local run, but the summary always shows SKIP so nobody mistakes it
#      for a pass. [#3093] This extends to the PROBE level: if the CLI fails
#      to bootstrap (before any SQL was sent) the probe is reported SKIP with
#      its reason — never FAIL (a verdict about the environment, not the
#      money code) and never PASS (an unearned claim).
#   4. Single summary table at the end. Exit code: 0 only if every leg that
#      RAN passed; 1 on any failure.
#
# Usage:
#   bash database/run_money_verification.sh [--skip-db] [--skip-flutter] [--skip-website] [--skip-stripe]
#
# Exit: 0 = all executed legs green; 1 = any failure.
# ============================================================================
set -u -o pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

SKIP_DB=0; SKIP_FLUTTER=0; SKIP_WEBSITE=0; SKIP_ROUTES=0; SKIP_STRIPE=0
for arg in "$@"; do
  case "$arg" in
    --skip-db) SKIP_DB=1 ;;
    --skip-flutter) SKIP_FLUTTER=1 ;;
    --skip-website) SKIP_WEBSITE=1 ;;
    --skip-routes) SKIP_ROUTES=1 ;;
    --skip-stripe) SKIP_STRIPE=1 ;;
    *) echo "unknown arg: $arg"; exit 2 ;;
  esac
done

# Result aggregation: "name|status|detail"
declare -a RESULTS=()
record() { RESULTS+=("$1|$2|$3"); }

print_summary() {
  echo ""
  echo "════════════════════════════════════════════════════════════════"
  echo " M14 MONEY VERIFICATION BATTERY — SUMMARY"
  echo "════════════════════════════════════════════════════════════════"
  local overall=0
  for r in "${RESULTS[@]}"; do
    IFS='|' read -r name status detail <<<"$r"
    case "$status" in
      PASS) printf " ✅ %-16s %s\n" "$name" "$detail" ;;
      FAIL) printf " ❌ %-16s %s\n" "$name" "$detail"; overall=1 ;;
      SKIP) printf " ⏭️  %-16s %s\n" "$name" "$detail" ;;
    esac
  done
  echo "════════════════════════════════════════════════════════════════"
  if [ "$overall" -eq 0 ]; then
    echo " RESULT: GREEN (every executed leg passed; SKIPs are loud, above)"
  else
    echo " RESULT: RED — do NOT close any money issue with this output"
  fi
  echo "════════════════════════════════════════════════════════════════"
  return "$overall"
}

# ---------------------------------------------------------------------------
# LEG 1 — manifest existence check (fail closed BEFORE running anything)
# ---------------------------------------------------------------------------
FT="functions/test"
MANIFEST=(
  # root
  "$FT/stripe_service.test.js"
  "$FT/stripe_routes.test.js"
  "$FT/stripe_routes_jest.test.js"
  "$FT/stripe_routes_expansion.test.js"
  "$FT/stripe_routes_batch4a.test.js"
  "$FT/stripe_routes_batch4b.test.js"
  "$FT/stripe_routes_batch4c.test.js"
  "$FT/stripe_routes_batch4d.test.js"
  "$FT/stripe_routes_batch5.test.js"
  "$FT/stripe_routes_batch6.test.js"
  "$FT/stripe_routes_batch7.test.js"
  "$FT/stripe_webhooks.test.js"
  "$FT/stripe_webhook_events.test.js"
  "$FT/stripe_webhook_alias.test.js"
  "$FT/stripe_dispute_recovery.test.js"
  "$FT/stripe_e2e.test.js"
  "$FT/refund_routes.test.js"
  "$FT/refund_routes_batch2.test.js"
  "$FT/refund_decision_routes.test.js"
  "$FT/order_service.test.js"
  "$FT/order_service_cancel_refund.test.js"
  "$FT/oms_routes.test.js"
  "$FT/oms_routes_batch2.test.js"
  "$FT/oms_notification_service.test.js"
  "$FT/oms_order_bot_detection.test.js"
  "$FT/wallet_routes.test.js"
  "$FT/admin_wallet_routes.test.js"
  "$FT/admin_wallet_routes_batch2.test.js"
  "$FT/admin_wallet_routes_expansion.test.js"
  "$FT/deposit_routes.test.js"
  "$FT/exchange_routes.test.js"
  "$FT/exchange_routes_expansion.test.js"
  "$FT/m14_v17_exchange_contract.test.js" "$FT/m14_money_migrations.test.js" "$FT/m14_2805_payment_readiness_counter.test.js" "$FT/m14_2812_refund_counter_payment.test.js"
  # #3094: the card rail is a launch feature (owner decisions D-1/D-2), so the
  # country capability answer and the production reachability of the readiness
  # contract + the record-only counter payment are money-critical: a regression
  # here silently turns the card rail off in our launch markets (the pre-fix
  # code returned cardAvailable=false for US/GB/DE/FR/IN and true for unmapped
  # countries), or offers a `wallet` method whose routes 404.
  "$FT/m14_3094_card_rail_readiness.test.js"
  "$FT/payment_notification_service.test.js"
  "$FT/payment_provider_base.test.js"
  "$FT/rls_m14_money_policy.test.js"
  "$FT/rls_orders_cart_policy.test.js"
  "$FT/coms_queue_schema_contract.test.js"
  "$FT/money_invariants.test.js"
  # #3089: a succeeded charge with no order is the one silent money failure.
  # This suite owns the shape a SQL probe structurally cannot reach
  # ('missing_local_row' is defined by a Stripe read) plus the refusal paths of
  # an irreversible refund.
  "$FT/orphan_charge_service.test.js"
  # #3092: the residual of #3089 — a reserve accrual that failed inside the
  # webhook (swallowed by design there) used to leave the platform
  # UNDER-RESERVED. This suite owns the refusal paths and the exact accrue
  # contract; the live half (real accrue, real DB, seeded gap) is the node probe
  # in the db-probes leg.
  "$FT/reserve_accrual_service.test.js"
  # #3093: the battery's OWN reliability is part of the gate. A leg that cannot
  # execute must report SKIP, not FAIL (a false RED is a gate people ignore) and
  # not PASS (an unearned claim). This suite runs the real classification
  # functions extracted from this script under bash.
  "$FT/money_battery_db_leg.test.js"
  # ============ M16 FMS BILLING surface (#2829) — subscriptions are money ============
  # FMS subscriptions/refunds/coupons/sync charge real money and gate feature
  # access. Every FMS money suite below must exist AND stay green; deleting or
  # renaming one is a loud FAIL (manifest), and the workflow's required-member
  # guard also greps for these names so the manifest itself cannot shrink.
  "$FT/fms_routes.test.js"
  "$FT/fms_routes_integration.test.js"
  "$FT/fms_coupon_ledger_routes.test.js"
  "$FT/fms_coupon_ledger_migration.test.js"
  "$FT/fms_invoices_currency_guard.test.js"
  "$FT/fms_refund_retry_migration.test.js"
  "$FT/fms_stripe_api_version_guard.test.js"
  "$FT/services/fms_coupon_service.test.js"
  "$FT/services/fms_lifecycle_service.test.js"
  "$FT/services/fms_refund_retry_service.test.js"
  "$FT/services/fms_sync_service.test.js"
  # test/utils
  "$FT/utils/money_math.test.js"
  "$FT/utils/stripe_currency.test.js"
  "$FT/utils/stripe_fee_policy.test.js"
  "$FT/utils/currency_allowlist.test.js"
  "$FT/utils/currency_format.test.js"
  "$FT/utils/currency_readiness.test.js"
  "$FT/utils/stripe_config.test.js"
  "$FT/utils/stripe_links.test.js"
  # test/services
  "$FT/services/order_service_coverage.test.js"
  "$FT/services/order_service_promotions.test.js"
  "$FT/services/payment_provider_stripe.test.js"
  "$FT/services/payment_provider_factory.test.js"
  "$FT/services/refund_decision_service.test.js"
  "$FT/services/refund_reserve_service.test.js"
  "$FT/services/stripe_service_coverage.test.js"
  "$FT/services/wallet_obligations_service.test.js"
  "$FT/services/payment_providers/factory.test.js"
  # test/security
  "$FT/security/two_factor_wallet_gate.test.js"
  "$FT/security/wallet_gates_no_bypass.test.js"
  # [#2935] the backend half of "one campaign-length definition": the ad-serving
  # earnings credit is real money paid to a business, and it used to be derived
  # from one day fewer than the ad serves.
  "$FT/ad_duration_inclusive.test.js"
  # [#2935] a workflow file GitHub cannot parse is a gate that silently does not
  # exist (money-guardrail.yml was unparseable from 2026-09-18).
  "$FT/workflow_yaml_validity.test.js"
  # ============ M24 #2894 — the PLAN GATES (a plan limit is money) ============
  # An unenforced tier entitlement is a billing defect: the customer is sold a
  # limit that nothing honours. These suites pin the three gates wired by #2894
  # (wms.gallery, wms.custom_domain, ads.ad_duration) plus the shared resolver,
  # and add the NEGATIVE CONTROL for the pre-existing ems.employee_limit gate
  # (watched rejecting at/over the limit and allowing below it — the project
  # evidence rule). The live half of the same proof is in the db-probes leg.
  "$FT/fms_limit_service.test.js"
  "$FT/wms_gallery_plan_gate.test.js"
  "$FT/website_custom_domain_plan_gate.test.js"
  "$FT/ems_employee_limit_gate.test.js"
  # ============ M24 #2892 — a SUBSCRIPTION is ONE BUSINESS's subscription =====
  # An unattributed paid subscription cannot be answered when the business
  # asks "what am I paying for?" — the money left the owner's card but the row
  # said nothing about which business it bought. These suites pin the write
  # half (subscribe requires + ownership-verifies business_id, the completion
  # webhook writes the attribution on BOTH paths, the invoice self-heal race
  # inherits it) including the fail-CLOSED negative control. The structural
  # half lives in the DB and is proven in the db-probes leg.
  "$FT/fms_subscribe_business_attribution.test.js"
  "$FT/fms_webhook_business_attribution.test.js"
  # [#2955] the grace period: entry, anchor, clobber, recovery, expiry. An
  # entitled status with no writer was invisible for as long as it existed, so
  # the suite that pins the lifecycle has to be in the battery.
  "$FT/fms_grace_period.test.js"
)

MISSING=0
for f in "${MANIFEST[@]}"; do
  if [ ! -f "$ROOT_DIR/$f" ]; then
    echo "MANIFEST ERROR: missing money test file: $f" >&2
    MISSING=1
  fi
done
if [ "$MISSING" -ne 0 ]; then
  record "manifest" "FAIL" "missing/renamed money test files detected (see stderr) — loud, never silent"
  print_summary
  exit 1
fi
record "manifest" "PASS" "${#MANIFEST[@]} money test files present (root+utils+services+security)"

# ---------------------------------------------------------------------------
# LEG 2 — jest battery (functions)
# ---------------------------------------------------------------------------
echo ""
echo "▶ LEG 2: functions jest battery (${#MANIFEST[@]} suites)…"
cd "$ROOT_DIR/functions"
JEST_EXIT=0
# --forceExit is deliberate and documented: several money suites (e.g.
# deposit/order_service route suites) leave open handles (pooled clients /
# http keep-alive) after a green run. They previously "hung" full runs and
# were instead SILENTLY EXCLUDED from the repo's testPathIgnorePatterns —
# the exact dishonesty #2810 exists to prevent. Un-ignored 2026-09-04 and
# run with --forceExit so a green exit means every assertion ran.
RUN_MONEY_TESTS=1 npx jest --runInBand --silent --forceExit \
  "${MANIFEST[@]/#/$ROOT_DIR/}" 2>&1 | tail -6
JEST_EXIT=${PIPESTATUS[0]}
cd "$ROOT_DIR"
if [ "$JEST_EXIT" -eq 0 ]; then
  record "jest-battery" "PASS" "all money suites green (RUN_MONEY_TESTS=1)"
else
  record "jest-battery" "FAIL" "jest exited $JEST_EXIT"
fi

# ---------------------------------------------------------------------------
# LEG 3 — live-DB probe suites (loud SKIP without a linked project)
# ---------------------------------------------------------------------------
if [ "$SKIP_DB" -eq 1 ]; then
  record "db-probes" "SKIP" "--skip-db requested"
else
  # [#3093] THE CLI ITSELF CAN FAIL WITHOUT THE SQL EVER RUNNING.
  # `supabase db query --linked -f <probe>` intermittently dies in its own
  # bootstrap:
  #   Initialising login role...
  #   {"code":"LegacyDbConfigLoginRoleNetworkError","message":"failed to
  #    initialise login role: SchemaError(Expected object, got null)"}
  # Measured 2026-09-24 on three consecutive runs of ONE UNCHANGED file: a
  # known-good probe failed on run 3 while the new probe failed on the same run,
  # and `--debug` on the identical command succeeded. So it is transient, and it
  # is NOT a verdict about the probe.
  #
  # Why this matters enough to codify: the battery scores a probe green only when
  # exit 0 AND no FAIL marker (#2906 — a crashed probe once counted as a pass).
  # That rule is right, but it turns a transient CLI failure into a FALSE RED,
  # and a gate that goes red for environmental reasons is a gate people learn to
  # ignore. In the other direction, a flaky leg makes "the battery was green" a
  # weaker claim than an issue closure implies.
  #
  # The contract, therefore: a probe either RUNS (pass/fail on its own merits) or
  # is reported SKIP — never FAIL, and never PASS. Exit code 2 means "could not
  # execute", following the SKIP contract LEG 6 and LEG 7 already use.
  #
  # WHY NOT SIMPLY BYPASS THE CLI WITH psql (the other suggested fix): the
  # proof-of-pass for `db_probe_zero` is the CLI's JSON envelope — it greps
  # `"failed_checks": 0`, which is what `--output-format json` produces. VERIFIED
  # 2026-09-24: over psql the same probe prints a plain table
  # (` failed_checks \n 0`), so a psql fallback would make every zero-probe look
  # like a failure. Silently redefining what PASS means is a worse defect than an
  # honest SKIP. Retry + classify is the fix that keeps the existing proof intact.
  PROBE_CONNECT_FAIL_RE='LegacyDbConfigLoginRoleNetworkError|failed to initialise login role|Initialising login role|network is unreachable|connection refused|dial tcp|i/o timeout|no such host|TLS handshake|EOF$'
  PROBE_NOT_LINKED_RE='not linked|No linked project|no linked project|supabase link'
  PROBE_ATTEMPTS=${PROBE_ATTEMPTS:-3}

  # -------------------------------------------------------------------------
  # [#3093] ROOT CAUSE (found 2026-09-24, after the classification above was
  # already written): the intermittent "Initialising login role" failure is not
  # random. `--linked` makes the CLI fetch the login role through the Supabase
  # MANAGEMENT API, and this shell exports an authenticated http_proxy/ALL_PROXY
  # (routine in agent/CI containers). The proxy answers that API call with a
  # non-JSON body, the CLI parses it as null, and dies with
  # SchemaError(Expected object, got null) — BEFORE any SQL is sent.
  #
  # VERIFIED both ways on this host:
  #   with the proxy     -> supabase projects list: "response was not an array";
  #                         supabase db query --linked: LegacyDbConfigLoginRoleNetworkError
  #   proxy vars unset   -> supabase projects list: the linked project, then
  #                         supabase db query --linked: [{"?column?": 1}]
  #
  # So the fix is to find an environment that WORKS rather than to tolerate one
  # that does not: try as-is first (a locked-down CI may genuinely NEED the
  # proxy), then retry with the proxy vars unset. Whichever works is announced,
  # and the unsetting is reverted after the leg so no later leg is affected.
  # Retries and the exit-2 SKIP contract stay as defence in depth for a genuine
  # network blip — but they are no longer the only thing standing between us and
  # a permanently SKIPPED DB leg.
  # -------------------------------------------------------------------------
  PROXY_VARS=(http_proxy https_proxy all_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY)
  PROXY_SAVED=()
  for _v in "${PROXY_VARS[@]}"; do PROXY_SAVED+=("$_v=${!_v-}"); done
  unset_proxy_env() { for v in "${PROXY_VARS[@]}"; do unset "$v"; done; }
  restore_proxy_env() {
    local kv name val
    for kv in ${PROXY_SAVED[@]+"${PROXY_SAVED[@]}"}; do
      name="${kv%%=*}"; val="${kv#*=}"
      [ -n "$val" ] && export "$name=$val"
    done
    return 0
  }

  # Reachability, with the SAME distinction: "could not connect" is retried and
  # reported as a skip-with-reason; "not linked" is a definite verdict and is
  # returned at once. Before #3093 a single flake here silently demoted the
  # entire leg to "no linked DB", which reads like a setup problem and hides
  # that every probe suite below never ran.
  # ORDER MATTERS, and the order is measured, not guessed. On this host,
  # 2026-09-24, ten consecutive `supabase db query --linked SELECT 1` calls:
  #   WITH the shell's proxy    -> ok=0  bad=10
  #   with the proxy vars unset -> ok=10 bad=0
  # A set proxy is therefore a KNOWN hazard for this CLI path, so when one is
  # present the UNPROXIED attempt goes first and as-is becomes the fallback (kept
  # because a locked-down CI may genuinely need the proxy for egress — there the
  # unproxied attempt fails and we fall back, exactly as today). When no proxy is
  # set there is nothing to strip and as-is runs alone.
  DB_LEG_MODES=(as-is)
  for _v in "${PROXY_VARS[@]}"; do
    if [ -n "${!_v-}" ]; then DB_LEG_MODES=(unproxied as-is); break; fi
  done

  DB_LEG_MODE=unreachable
  db_reachable() {  # 0 = reachable (DB_LEG_MODE set); 1 = not reachable (reason on stderr)
    local mode attempt out
    for mode in "${DB_LEG_MODES[@]}"; do
      [ "$mode" = "unproxied" ] && unset_proxy_env
      attempt=1
      while : ; do
        if out="$(supabase db query --linked --output-format json "SELECT 1" 2>&1)"; then
          DB_LEG_MODE="$mode"
          if [ "$mode" = "unproxied" ]; then
            echo "  ℹ DB leg: a proxy is set and it breaks the CLI's Management-API bootstrap" >&2
            echo "    (measured 0/10 with it vs 10/10 without), so this leg runs with the" >&2
            echo "    proxy vars unset; they are restored afterwards." >&2
          fi
          return 0
        fi
        if grep -Eq "$PROBE_NOT_LINKED_RE" <<<"$out"; then
          printf '%s\n' "$out" >&2
          return 1
        fi
        if ! grep -Eq "$PROBE_CONNECT_FAIL_RE" <<<"$out"; then
          # Unrecognised failure: report the real text instead of dressing it up.
          printf '%s\n' "$out" >&2
          return 1
        fi
        if [ "$attempt" -ge "$PROBE_ATTEMPTS" ]; then
          printf '%s\n' "$out" >&2
          break
        fi
        sleep $((attempt * 2))
        attempt=$((attempt + 1))
      done
    done
    return 1
  }

  if ! db_reachable; then
    restore_proxy_env
    echo "DB SKIP (loud): no linked/reachable Supabase project — RLS/append-only/exchange probes NOT run" >&2
    record "db-probes" "SKIP" "no reachable linked DB (verify with: supabase link)"
  else
    DB_OK=0; DB_FAIL=0; DB_SKIP=0

    # [#2906] A probe is green only when ALL of these hold. Probe authors must
    # keep the marker convention and must not use psql meta-commands (\echo,
    # \set) — `supabase db query -f` does not understand them.
    #
    # WHY THE EXIT CODE IS PART OF THIS: the previous form was
    #     ! grep -q FAIL <(supabase db query ... -f <probe>)
    # A CRASHED probe prints no FAIL marker — its error message contains no
    # "FAIL" — so a probe that could not run at all scored PASS. That is exactly
    # how database/verify_fms_resolve_business_limit.sql stayed invisible here
    # after #2892 changed the schema underneath it: it exited 1 (violating the
    # new attribution CHECK) and the battery still reported it green. A probe
    # that does not run must never be counted as a probe that passed.
    # [#3093] Connector failures are retried and classified. Note what is NOT
    # retried: a SQL error. `supabase db query -f` exits 1 when the SQL runs and
    # fails, and that IS the probe's answer — retrying it would just cost time
    # before the same verdict.
    probe_out() {  # $1 = probe file; prints output; 0 = ran, 1 = SQL failed, 2 = could NOT execute
      local attempt=1 out
      while : ; do
        if out="$(supabase db query --linked --output-format json -f "$1" 2>&1)"; then
          printf '%s\n' "$out"
          return 0
        fi
        if ! grep -Eq "$PROBE_CONNECT_FAIL_RE" <<<"$out"; then
          printf '%s\n' "$out"
          return 1
        fi
        if [ "$attempt" -ge "$PROBE_ATTEMPTS" ]; then
          printf '%s\n' "$out"
          return 2
        fi
        sleep $((attempt * 2))
        attempt=$((attempt + 1))
      done
    }
    # The three wrappers below MUST pass exit 2 straight through: a wrapper that
    # collapsed it to 1 would report an environmental failure as a probe verdict,
    # which is the defect.
    db_probe_marked() {  # probe reports PASS/FAIL marker rows
      local out rc=0
      out="$(probe_out "$1")" || rc=$?
      [ "$rc" -eq 2 ] && { printf '%s\n' "$out"; return 2; }
      [ "$rc" -eq 0 ] || { printf '%s\n' "$out"; return 1; }
      ! grep -q 'FAIL' <<<"$out" || { printf '%s\n' "$out"; return 1; }
      return 0
    }
    db_probe_zero() {    # probe reports a single `failed_checks` count
      local out rc=0
      out="$(probe_out "$1")" || rc=$?
      [ "$rc" -eq 2 ] && { printf '%s\n' "$out"; return 2; }
      [ "$rc" -eq 0 ] || { printf '%s\n' "$out"; return 1; }
      grep -Eq '"failed_checks": *0' <<<"$out" || { printf '%s\n' "$out"; return 1; }
      return 0
    }
    db_probe_plain() {   # probe validates itself by RAISE-ing on failure
      local rc=0
      probe_out "$1" >/dev/null || rc=$?
      return "$rc"
    }

    for probe in \
      "bash database/verify_m14_money_rls_probes.sh" \
      "db_probe_plain database/verify_m14_append_only_probes.sql" \
      "db_probe_plain database/verify_m14_v17_exchange_probes.sql" \
      "db_probe_plain database/verify_wallet_ledger_integrity.sql" \
      "db_probe_plain database/verify_wallet_ledger_tamper_probe.sql" \
      "db_probe_plain database/verify_counter_refund_rpc_probe.sql" \
      "db_probe_plain database/verify_ledger_chain_walk_detection.sql" \
      "db_probe_marked database/verify_m14_refund_calc_probe.sql" \
      "db_probe_marked database/verify_m16_2827_annual_parked_probe.sql" \
      "db_probe_marked database/verify_fms_resolve_business_limit.sql" \
      "db_probe_marked database/verify_fms_ad_duration_gate.sql" \
      "db_probe_marked database/verify_fms_business_attribution.sql" \
      "db_probe_marked database/verify_m24_2953_one_live_subscription.sql" \
      "db_probe_plain database/verify_m24_2953_duplicate_refused.sql" \
      "db_probe_plain database/verify_m24_2955_grace_period_anchor.sql" \
      "db_probe_plain database/verify_m14_3035_impression_dedup.sql" \
      "db_probe_plain database/verify_m14_3089_orphan_charges.sql" \
      "node database/verify_m14_3092_reserve_reaccrual.js" \
      "db_probe_plain database/verify_m14_3041_ad_counter_hardening.sql" \
      "db_probe_zero database/verify_fms_catalog_rebuild.sql" \
      "db_probe_zero database/verify_fms_plan_decisions.sql" \
      "python3 database/verify_fms_price_anchor_doc.py" \
      "node database/verify_fms_catalog_truth.js" \
      "bash database/verify_schema_snapshot.sh"; do
      PROBE_RC=0
      PROBE_OUT="$(eval "$probe" 2>&1)" || PROBE_RC=$?
      if [ "$PROBE_RC" -eq 2 ]; then
        # Could not execute. Honest outcome is SKIP — a FAIL here would be a
        # verdict about the environment dressed up as a verdict about the money
        # code, and a PASS would be a claim nothing supported.
        echo "DB PROBE SKIPPED (could not execute — environmental, NOT a verdict): $probe" >&2
        printf '%s\n' "$PROBE_OUT" | tail -5 >&2
        DB_SKIP=$((DB_SKIP+1))
      elif [ "$PROBE_RC" -eq 0 ]; then
        DB_OK=$((DB_OK+1))
      else
        echo "DB PROBE FAILED: $probe" >&2
        printf '%s\n' "$PROBE_OUT" | tail -20 >&2
        DB_FAIL=$((DB_FAIL+1))
      fi
    done
    # Restore whatever the shell had before this leg decided to drop the proxy.
    restore_proxy_env

    # A refused/failed probe outranks a skip; a skip is never reported as PASS,
    # because "the battery was green" must not cover a probe that never ran.
    if [ "$DB_FAIL" -gt 0 ]; then
      record "db-probes" "FAIL" "$DB_FAIL of $((DB_OK+DB_FAIL+DB_SKIP)) probe suites red"
    elif [ "$DB_SKIP" -gt 0 ]; then
      echo "DB leg PARTIAL (loud): $DB_SKIP of $((DB_OK+DB_SKIP)) probe suites could not be executed" >&2
      record "db-probes" "SKIP" "$DB_OK green, $DB_SKIP SKIPPED (CLI could not connect after $PROBE_ATTEMPTS attempts) — re-run before closing anything"
    else
      record "db-probes" "PASS" "$DB_OK probe suites green (linked DB; cli env: $DB_LEG_MODE)"
    fi
  fi
fi

# ---------------------------------------------------------------------------
# LEG 4 — Flutter money tests (loud SKIP without flutter)
# ---------------------------------------------------------------------------
if [ "$SKIP_FLUTTER" -eq 1 ]; then
  record "flutter-money" "SKIP" "--skip-flutter requested"
elif ! command -v flutter >/dev/null 2>&1; then
  echo "FLUTTER SKIP (loud): flutter not on PATH — currency/price/plan-truth tests not run" >&2
  record "flutter-money" "SKIP" "flutter not available"
else
  # #2892 adds the subscription suites: the app's plan screen now reads the
  # subscription FOR A BUSINESS, so a regression there would show a paying
  # owner "Free" — a money-visible defect, not a cosmetic one.
  #
  # #2893 adds the model suite: it carries the TWO plan-truth guards that keep
  # this from rotting — the Dart tier enum is pinned against fms_tiers (a
  # catalogued tier with no enum case renders a paying subscriber "Free"), and
  # `priceInCents`/`priceString`/`SubscriptionLimits` may not reappear anywhere
  # in lib/. Both are the "display == charge" rule made executable.
  #
  # #2912 adds the entitlement caps: the plan caps a business already paid for
  # used to be hardcoded in the app (gallery refused the 21st image on EVERY
  # tier; the ad picker offered a flat 7..90 days). The guard suite fails if a
  # flat cap is reintroduced, and the allowance suite pins that the cap is
  # resolved per-business and fails open. A snapshot of today's numbers would
  # not catch this class of regression.
  # #2895 adds the plan-surface guards: no app surface may carry a client
  # invented plan claim (the withdrawn `API access`, the withheld PMS-dependent
  # `analytics`, the unbacked `priority support`) or a hand-written "what you'll
  # lose" list — the downgrade sheet resolves its losses from the live catalog,
  # and the sheet widget test pins that (including the provider placement, which
  # is what makes its `context.read<FmsService>()` work at all inside a modal).
  #
  # RUN IN TWO BATCHES (observed 2026-09-17): a single `flutter test` with all 13
  # suites was OOM-KILLED here (`bash: line 364: <pid> Killed  flutter test …`),
  # and the kill left an EMPTY log — so the leg reported RED while no test had
  # failed. Splitting the run keeps peak memory per invocation down, and the
  # "Killed" signature is now classified as a harness failure, not a verdict.
  # test/widget/orders/checkout_screen_test.dart is here because the checkout is
  # where money leaves the customer (#3085: it used to submit `cash` to a
  # card-only business from a state with no offered method at all). Its two
  # #3085 cases were verified to FAIL against the un-fixed screen.
  FL_TESTS_CORE="test/unit/core/utils/cms_currency_test.dart test/unit/services/currency/currency_converter_test.dart test/unit/services/currency/currency_service_test.dart test/unit/features/settings/currency/currency_cubit_test.dart test/widget/inventory/inventory_editor_currency_test.dart test/unit/services/subscription/subscription_service_test.dart test/widget/settings/subscription_option_b_states_test.dart test/unit/models/subscription/subscription_tier_test.dart test/widget/orders/checkout_screen_test.dart"
  # #2935: one campaign-length definition across app / website / backend / DB.
  # The DB half is database/verify_fms_ad_duration_gate.sql (N1/N2 + N4/N5 are a
  # discriminating pair); this suite pins the app half and fails if a second
  # day-count derivation reappears.
  # #2896 adds the Option B guard. It was the single most load-bearing plan
  # decision (web-only purchase, no IAP -> 0% store cut) and it was NOT in this
  # battery, so nothing stopped a future change from adding an in-app purchase
  # path and silently re-introducing a 15-30% store commission on every
  # subscription. The suite fails if any app Dart file references the
  # subscription checkout endpoint, a Stripe checkout URL, a client-side
  # subscription table, or a client-side Stripe SDK.
  FL_TESTS_PLAN="test/guard/plan_caps_not_hardcoded_test.dart test/guard/ad_duration_one_convention_test.dart test/unit/bloc/ads/ad_purchase_plan_allowance_test.dart test/unit/features/wms/gallery_manager_cubit_test.dart test/guard/plan_surface_claims_not_invented_test.dart test/guard/option_b_no_in_app_purchase_test.dart test/widget/subscription/downgrade_warning_sheet_test.dart"
  FL_TESTS="$FL_TESTS_CORE $FL_TESTS_PLAN"

  # ---- WHY THIS LEG STRIPS THE PROXY VARS (observed 2026-09-15) ------------
  # Flutter's test harness starts a listener on 127.0.0.1 and the test shell
  # connects to it over a WebSocket. If the shell exports http_proxy/ALL_PROXY
  # (routine in sandboxed agent/CI containers — this repo's agent shell does),
  # Dart's WebSocket client HONOURS them, routes the LOOPBACK connection through
  # the proxy, and the proxy answers 403. Every suite then reports
  #   "Failed to load …: WebSocketException … HTTP status code: 403"
  # (a segfault variant appears under load) — i.e. the suites never RAN, and a
  # RED here says nothing about the money code. Verified: the identical suites
  # pass with these vars unset. Neutralise them for THIS leg only (the DB/GitHub
  # legs may need a proxy) and keep loopback out of any proxy that survives.
  FL_ENV=(env)
  for v in http_proxy https_proxy all_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY; do
    FL_ENV+=(-u "$v")
  done
  FL_ENV+=(no_proxy=localhost,127.0.0.1,::1 NO_PROXY=localhost,127.0.0.1,::1)

  # The PASS message reports this count. It used to be the literal "13 suites",
  # which kept claiming 13 after a suite was added (#2935) — a summary that
  # disagrees with what ran is the same class of claim this battery exists to
  # refuse. Count the list instead of asserting it.
  FL_TEST_COUNT=0
  for _f in $FL_TESTS; do FL_TEST_COUNT=$((FL_TEST_COUNT + 1)); done

  FL_MISSING=0
  for f in $FL_TESTS; do [ -f "$ROOT_DIR/$f" ] || { echo "FLUTTER MANIFEST ERROR: $f missing" >&2; FL_MISSING=1; }; done
  if [ "$FL_MISSING" -ne 0 ]; then
    record "flutter-money" "FAIL" "manifest file missing"
  else
    # Run one batch; sets FL_HARNESS / FL_TESTS_FAILED instead of recording, so a
    # harness kill is never reported as a test failure.
    FL_HARNESS=0
    FL_TESTS_FAILED=0
    run_flutter_batch() {
      local label="$1" tests="$2" log
      log=$(mktemp)
      if "${FL_ENV[@]}" flutter test $tests >"$log" 2>&1; then
        echo "  ✔ flutter batch green: $label"
      elif grep -qE "Failed to load|not upgraded to websocket|segmentation fault|Killed|out of memory|OOM" "$log"; then
        # A MISSING PROOF, not a failing test — never let it read as a code failure.
        echo "FLUTTER HARNESS FAILURE ($label) — the suites never ran (kill/toolchain), not a money-code failure:" >&2
        tail -6 "$log" >&2
        FL_HARNESS=1
      else
        echo "FLUTTER TEST FAILURES ($label):" >&2
        tail -25 "$log" >&2
        FL_TESTS_FAILED=1
      fi
      rm -f "$log"
    }

    run_flutter_batch "currency + price + subscription" "$FL_TESTS_CORE"
    run_flutter_batch "entitlement + plan-surface guards" "$FL_TESTS_PLAN"

    if [ "$FL_HARNESS" -ne 0 ]; then
      record "flutter-money" "FAIL" "harness/toolchain failure: suites could not run (see stderr) — NOT a money-code verdict"
    elif [ "$FL_TESTS_FAILED" -ne 0 ]; then
      record "flutter-money" "FAIL" "flutter test exited non-zero (run: flutter test $FL_TESTS)"
    else
      record "flutter-money" "PASS" "$FL_TEST_COUNT suites green in 2 batches (currency/price/subscription + entitlement/plan-surface)"
    fi
  fi
fi

# ---------------------------------------------------------------------------
# LEG 5 — website money tests (loud SKIP without node_modules)
# ---------------------------------------------------------------------------
if [ "$SKIP_WEBSITE" -eq 1 ]; then
  record "website-money" "SKIP" "--skip-website requested"
elif [ ! -d "$ROOT_DIR/website/node_modules" ]; then
  echo "WEBSITE SKIP (loud): website/node_modules missing — ad-payment/webhook tests not run" >&2
  record "website-money" "SKIP" "website deps not installed"
else
  cd "$ROOT_DIR/website"
  # #2829 (M16-12): the website money surface now lives in the battery — FMS
  # checkout/invoices/portal/pricing relays, the theme checkout + catalog
  # price, the shared stripe webhook (theme/ads money), and the theme
  # entitlement/pricing lib tests. Editing any website money route or its test
  # trips the per-push guardrail (workflow path filters) and must stay green.
  WS_MONEY_TESTS=(
    "src/app/api/fms/checkout/__tests__/route.test.ts"
    # #2892: the website's business picker — checkout must never create a
    # session without a business the buyer owns (1 business auto-selects, many
    # requires an explicit choice, none blocks the purchase).
    "src/app/api/fms/checkout-context/__tests__/route.test.ts"
    "src/app/api/fms/invoices/__tests__/route.test.ts"
    "src/app/api/fms/portal/__tests__/route.test.ts"
    "src/app/api/fms/pricing/__tests__/route.test.ts"
    "src/app/api/webhooks/stripe/__tests__/route.test.ts"
    "__tests__/app/api/webhooks/stripe/route.test.ts"
    "__tests__/app/api/themes/checkout/route.test.ts"
    # #2931: the theme entitlement contract. The purchase surfaces must agree
    # with the flag (no pay button while purchases are OFF), the ledger must be
    # read/written with the service role (every theme_purchases policy is
    # `{authenticated}`, so an anon client sees 0 rows and is denied 42501 on
    # write), and a failed ledger write must never look like success. These four
    # suites are the regression fence for exactly that.
    "__tests__/lib/theme/purchase.test.ts"
    "__tests__/lib/theme/access.test.ts"
    "__tests__/app/api/themes/purchases/route.test.ts"
    "__tests__/components/dashboard/themes-page.test.tsx"
    "__tests__/lib/ads/payment.test.ts"
    "src/lib/theme/__tests__/pricing.test.ts"
    "src/lib/theme/__tests__/payment.test.ts"
    "src/lib/fms/__tests__/format.test.ts"
    # #2894: the website half of the ads.ad_duration gate. The app writes ads
    # straight to the table, so the AUTHORITATIVE enforcement is the DB trigger
    # proven by database/verify_fms_ad_duration_gate.sql in the db-probes leg;
    # this suite covers the readable pre-flight refusal in the submit action.
    "src/lib/ads/__tests__/ad-duration-gate.test.ts"
    # #3041: the ad counters are no longer caller-mintable. The counter RPCs are
    # revoked from anon/authenticated (proven live by
    # database/verify_m14_3041_ad_counter_hardening.sql in the db-probes leg), so
    # the website MUST track through the service-role client — this suite fails if
    # tracking silently goes back to the anon/cookie client, which after the
    # revocation cannot write a counter at all.
    "__tests__/lib/ads/display.test.ts"
    # #2935: the website charges a campaign's length too
    # (campaignDaysInclusive), and its submit gate measures the same number. This
    # suite pins the convention and fails if the retired
    # `Math.ceil((end - start) / 86_400_000)` (one day short) comes back.
    "src/lib/ads/__tests__/ad-duration-convention.test.ts"
    # #2937: /pricing is a LOCALIZED route — the #2893 plan-claim guard read only
    # `en.json`, so 36 locales kept selling the withdrawn annual price promise and
    # 35 kept promising 99.9% uptime to visitors who do not read English. This
    # suite extends the guard to every locale as a ratchet (the remaining debt is
    # listed in __tests__/config/pricing-claims-known-debt.json and can only
    # shrink). It runs here so copy cannot regress unnoticed, and the per-push
    # guardrail triggers on website/src/messages/** for the same reason.
    "__tests__/config/pricing-claims.test.ts"
    # #2937: the withdrawn-offer keys are gone from every locale, so those
    # requests fall back to the correct English (#2893's corrective copy). This
    # suite pins WHAT A LOCALE FILE MAY CONTAIN — every key must exist in
    # `en.json` and no value may be a stale copy of the English string — so the
    # 6,660-key drift that hid the fiction cannot silently return.
    "__tests__/config/locale-invariants.test.ts"
    # #3035: the ad-tracking key contract. The RPCs only dedup when client_key is
    # non-null, and the website's impression path never sent one, so the branch
    # was unreachable and every render counted. These two suites pin the digest
    # (PII-safe, kind-separated, stable) and that the slot forwards it.
    "__tests__/lib/ads/client-key.test.ts"
    "__tests__/components/ads/ad-slot.test.tsx"
  )
  WS_MISSING=0
  for f in "${WS_MONEY_TESTS[@]}"; do
    if [ ! -f "$ROOT_DIR/website/$f" ]; then
      echo "WEBSITE MANIFEST ERROR: missing money test file: $f" >&2
      WS_MISSING=1
    fi
  done
  if [ "$WS_MISSING" -ne 0 ]; then
    record "website-money" "FAIL" "missing/renamed website money test files (see stderr)"
  elif npx jest "${WS_MONEY_TESTS[@]}" --silent >/dev/null 2>&1; then
    cd "$ROOT_DIR"
    record "website-money" "PASS" "${#WS_MONEY_TESTS[@]} website money suites green (FMS/theme/stripe)"
  else
    cd "$ROOT_DIR"
    record "website-money" "FAIL" "website jest exited non-zero (FMS/theme money suites)"
  fi
fi

# ---------------------------------------------------------------------------
# LEG 6 — deployed MVP route gate (#3086; loud SKIP without network)
# ---------------------------------------------------------------------------
# WHY: every other leg proves a route WORKS with the router mounted by the test
# itself. None of them can prove the route is MOUNTED IN PRODUCTION — which is how
# the card-availability gate went dark in every country with all of them green.
# This leg asks the deployed service directly.
#
# SKIP semantics: exit 2 means the service was unreachable, i.e. we could not
# measure — reported as SKIP, never as PASS. Exit 1 is a real posture failure.
# The deployed API throttles ANONYMOUS bursts (measured 2026-09-24), so a heavily
# throttled run reports INCONCLUSIVE_RATE_LIMITED and fails rather than guessing.
# Set MVP_ROUTE_PROBE_TOKEN to also verify the auth-first flag-gated routes.
if [ "$SKIP_ROUTES" -eq 1 ]; then
  record "routes-live" "SKIP" "--skip-routes requested"
elif ! command -v node >/dev/null 2>&1; then
  echo "ROUTES SKIP (loud): node not available — deployed posture not verified" >&2
  record "routes-live" "SKIP" "node not available"
else
  echo ""
  echo "▶ LEG 6: deployed MVP route gate (#3086)…"
  set +e
  node "$ROOT_DIR/database/verify_mvp_routes_live.js" > /tmp/m14_money_routes.log 2>&1
  ROUTES_EXIT=$?
  set -e
  case "$ROUTES_EXIT" in
    0) record "routes-live" "PASS" "every MVP route mounted; every dark route dark on purpose" ;;
    2) echo "ROUTES SKIP (loud): deployed service unreachable — posture NOT verified" >&2
       record "routes-live" "SKIP" "deployed service unreachable (see /tmp/m14_money_routes.log)" ;;
    *) tail -n 25 /tmp/m14_money_routes.log >&2 || true
       record "routes-live" "FAIL" "deployed posture violated (see /tmp/m14_money_routes.log)" ;;
  esac
fi

# ---------------------------------------------------------------------------
# LEG 7 — Stripe-side payout-hold policy (#3088; loud SKIP without a key)
# ---------------------------------------------------------------------------
# WHY: the 7-day payout hold (the thing that makes "refunds always land before
# payout" true) is a setting that lives in STRIPE, not in our schema. Every
# DB probe in LEG 3 was green while 17 accounts sat on a 2-day hold — the drift
# was structurally invisible to them. This leg reads Stripe directly.
#
# Exit contract of the verifier: 0 = on policy, 1 = violation, 2 = could not
# measure (no key / Stripe error) -> reported as SKIP, never as PASS.
if [ "$SKIP_STRIPE" -eq 1 ]; then
  record "payout-hold" "SKIP" "--skip-stripe requested"
elif ! command -v node >/dev/null 2>&1; then
  echo "PAYOUT-HOLD SKIP (loud): node not available — Stripe-side policy not verified" >&2
  record "payout-hold" "SKIP" "node not available"
else
  echo ""
  echo "▶ LEG 7: Stripe-side payout-hold policy (#3088)…"
  set +e
  node "$ROOT_DIR/database/verify_stripe_payout_hold.js" > /tmp/m14_payout_hold.log 2>&1
  HOLD_EXIT=$?
  set -e
  case "$HOLD_EXIT" in
    0) record "payout-hold" "PASS" "every connected account on the policy hold" ;;
    2) echo "PAYOUT-HOLD SKIP (loud): Stripe unreachable or no key — policy NOT verified" >&2
       record "payout-hold" "SKIP" "no readable Stripe key (see /tmp/m14_payout_hold.log)" ;;
    *) tail -n 25 /tmp/m14_payout_hold.log >&2 || true
       record "payout-hold" "FAIL" "an account that can pay out is off policy (see /tmp/m14_payout_hold.log)" ;;
  esac
fi

# ---------------------------------------------------------------------------
# Summary + exit
# ---------------------------------------------------------------------------
print_summary
exit $?
