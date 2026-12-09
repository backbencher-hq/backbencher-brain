#!/usr/bin/env node
/**
 * [M24 #2896] CLAIMS LEDGER — every payment / plan / subscription claim this
 * milestone makes, recorded as `{claim, source tier, probe, negative control}`
 * and printed as **VERIFIED / UNPROVEN / FALSIFIED**.
 *
 * WHY THIS EXISTS
 *   A milestone can pass a battery of tests and still ship a plan table that
 *   lies (the #2905 SMS phantom was sold on every tier while the suite was
 *   green). Tests prove code works; they do not prove the CLAIMS we make about
 *   the money are true. This ledger is the list of claims, and each one must be
 *   backed by something executable that could have falsified it.
 *
 * EVIDENCE TIERS — a claim declares the MINIMUM tier it needs:
 *   T0  stored data      a DB row / JSON file says so                 NEVER ENOUGH
 *   T1  string-exists    the text appears in a source file            NEVER ENOUGH
 *   T2  executed path    real product code ran and produced the effect
 *   T3  deployed e2e     the DEPLOYED system was driven end to end,
 *                        with a negative control attached
 *
 * DESIGN RULES
 *   1. A T3 claim is only VERIFIED from the E2E's machine-written artifact
 *      (`_dev/m24_2896_artifacts/last-run.json`) — never from prose — and the
 *      artifact must be FRESH and GREEN.
 *   2. Every claim must carry a negative control: something that would FAIL if
 *      the claim were false. A claim with no control is reported UNPROVEN, not
 *      VERIFIED, however plausible it looks.
 *   3. The ledger never edits the tree. The one control that needs a broken
 *      state (CATALOG-01) uses the verifier's own env-gated injection mode.
 *
 * Usage:  node database/m24_claims_ledger.js
 * Exit:   0 = every claim VERIFIED; non-zero = at least one not VERIFIED.
 */

'use strict';

const path = require('path');
const fs = require('fs');
const { execFileSync, execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FUNCTIONS = path.join(ROOT, 'functions');
const WEBSITE = path.join(ROOT, 'website');
const ARTIFACT = path.join(ROOT, '_dev/m24_2896_artifacts/last-run.json');
const MAX_ARTIFACT_AGE_H = 12;

// ── env (values never printed) ─────────────────────────────────────────────
function loadEnv() {
  const text = fs.readFileSync(path.join(ROOT, '.env.master'), 'utf8');
  for (const line of text.split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m) continue;
    const value = m[2].replace(/^["']|["']$/g, '');
    if (process.env[m[1]] === undefined || process.env[m[1]] === '') process.env[m[1]] = value;
  }
}
loadEnv();

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/+$/, '');
const DB_URL = process.env.SUPABASE_DB_URL || process.env.SUPABASE_DB_SESSION_URL;
const FB_KEY =
  process.env.FIREBASE_API_KEY ||
  (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(ROOT, 'android/app/google-services.json'), 'utf8'))
        .client[0].api_key[0].current_key;
    } catch (_) {
      return null;
    }
  })();

const { Pool } = require(path.join(FUNCTIONS, 'node_modules', 'pg'));
const pool = new Pool({ connectionString: DB_URL, ssl: { rejectUnauthorized: false }, max: 2 });

const TIER_NAME = { T0: 'T0 stored-data', T1: 'T1 string-exists', T2: 'T2 executed-path', T3: 'T3 deployed-e2e' };

// ── helpers ────────────────────────────────────────────────────────────────
function sh(cmd, opts = {}) {
  // `2>&1` is deliberate: jest prints its "Tests: N passed" summary to STDERR,
  // so a successful run captured as stdout-only looks like it produced nothing —
  // which is how CATALOG-02 first reported UNPROVEN for a suite that had passed.
  try {
    const out = execSync(`${cmd} 2>&1`, { cwd: opts.cwd || ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...(opts.env || {}) } });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status === undefined ? 1 : e.status, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
}

/** Run ONE functions jest suite. Green means the suite's own negative controls held. */
function jestFunctions(file) {
  return sh(`npx jest --runInBand --silent --forceExit ${JSON.stringify(file)}`, {
    cwd: FUNCTIONS,
    env: { RUN_MONEY_TESTS: '1' },
  });
}
/** Run one or more website jest suites (each path must be its own argv entry —
 *  quoting them into a single string makes jest treat them as one regex). */
function jestWebsite(files) {
  const list = Array.isArray(files) ? files : [files];
  return sh(`npx jest --silent ${list.map((f) => JSON.stringify(f)).join(' ')}`, { cwd: WEBSITE });
}
/** Run ONE Flutter guard suite (host, proxy vars stripped — see CLAUDE.md). */
function flutterTest(file) {
  const env = { no_proxy: 'localhost,127.0.0.1,::1', NO_PROXY: 'localhost,127.0.0.1,::1' };
  for (const v of ['http_proxy', 'https_proxy', 'all_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY']) delete env[v];
  const clean = { ...process.env };
  for (const v of ['http_proxy', 'https_proxy', 'all_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY']) delete clean[v];
  Object.assign(clean, env);    try {
    const out = execFileSync('flutter', ['test', file], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: clean, timeout: 420_000 });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status === undefined ? 1 : e.status, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
}
async function q(sql, params) {
  const r = await pool.query(sql, params);
  return r.rows;
}
/** Mint a REAL Firebase ID token for the live negative controls. */
async function liveToken(tag) {
  const email = `m24-ledger-${tag}@sampleapp.test`;
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FB_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: `E2e!${tag}Aa9`, returnSecureToken: true }),
  });
  const j = await res.json();
  if (!j.idToken) throw new Error(`could not mint a live token: ${JSON.stringify(j).slice(0, 160)}`);
  await q(
    `INSERT INTO users (firebase_uid, email, display_name) VALUES ($1,$2,$3)
     ON CONFLICT (firebase_uid) DO NOTHING`,
    [j.localId, email, `M24 ledger ${tag}`]
  );
  return { uid: j.localId, token: j.idToken };
}
async function apiReq(method, url, { token, body } = {}) {
  const res = await fetch(url, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {}
  return { status: res.status, json, text };
}
function artifact() {
  if (!fs.existsSync(ARTIFACT)) throw new Error(`no E2E artifact at ${path.relative(ROOT, ARTIFACT)} — run _dev/m24_2896_closeout_e2e.js first`);
  const a = JSON.parse(fs.readFileSync(ARTIFACT, 'utf8'));
  const ageH = (Date.now() - new Date(a.finishedAt).getTime()) / 36e5;
  if (ageH > MAX_ARTIFACT_AGE_H) throw new Error(`E2E artifact is ${ageH.toFixed(1)}h old (> ${MAX_ARTIFACT_AGE_H}h) — re-run the E2E`);
  if (!a.pass) throw new Error(`E2E artifact records a FAILING run (${a.passed}/${a.total})`);
  return a;
}
function assertion(id) {
  const a = artifact();
  const hit = (a.assertions || []).find((x) => x.id === id);
  if (!hit) throw new Error(`E2E artifact has no assertion ${id}`);
  if (!hit.ok) throw new Error(`E2E assertion ${id} FAILED: ${hit.detail}`);
  return `${hit.detail} [e2e ${a.tag} ${id}]`;
}

// ── the ledger ─────────────────────────────────────────────────────────────
// probe():          runs, returns a detail string on success, throws on failure.
// negativeControl(): the control that WOULD have falsified the claim. If it
//                    throws, the claim cannot be VERIFIED (we could not show
//                    the claim could have been false).
const CLAIMS = [
  {
    id: 'ATTRIB-01',
    tier: 'T3',
    claim:
      'A subscription bought through the deployed website is stored ATTRIBUTED to the business that paid (business_id set, scope=‘business’).',
    probe: async () => assertion('E1'),
    negativeControl: async () => {
      // Fail CLOSED: with no business_id the deployed endpoint must refuse and
      // must never reach Stripe. If this returned 200 the attribution gate
      // would be decorative.
      const t = await liveToken(`${Date.now()}-attrib`);
      const r = await apiReq('POST', `${API}/api/fms/subscribe`, {
        token: t.token,
        body: { tier_id: 'pro', success_url: 'https://example.test/s', cancel_url: 'https://example.test/c' },
      });
      await q(`DELETE FROM users WHERE firebase_uid = $1`, [t.uid]);
      if (r.status !== 400 || r.json?.code !== 'BUSINESS_REQUIRED') {
        throw new Error(`expected 400 BUSINESS_REQUIRED, got ${r.status} ${String(r.text).slice(0, 120)}`);
      }
      // Defence in depth: even a route that forgot the check cannot write an
      // unattributed BUSINESS row, because the live schema refuses it. A route -
      // only control would let a future refactor reopen the hole silently.
      const [inv] = await q(
        `SELECT count(*)::int AS n FROM pg_constraint
          WHERE conrelid = 'fms_subscriptions'::regclass AND contype = 'c'
            AND pg_get_constraintdef(oid) LIKE '%business_id IS NOT NULL%'`
      );
      if (!inv.n) throw new Error('the live schema does NOT enforce business_id on a business-scoped row');
      return `live: no business_id → 400 ${r.json.code} (fails closed) + the schema CHECK refuses an unattributed business row`;
    },
  },
  {
    id: 'ATTRIB-02',
    tier: 'T3',
    claim: 'Cancelling a subscription records the paying business on the audit row.',
    probe: async () => assertion('H2'),
    negativeControl: async () => {
      const r = jestFunctions('test/fms_webhook_business_attribution.test.js');
      if (r.code !== 0) throw new Error(`webhook attribution suite red (its NULL control did not hold)\n${r.out.slice(-600)}`);
      return 'jest fms_webhook_business_attribution: the NULL/never-invent-a-business control holds';
    },
  },
  {
    id: 'ATTRIB-03',
    tier: 'T3',
    claim: 'Requesting a refund records the paying business on the refund row.',
    probe: async () => assertion('H3'),
    negativeControl: async () => {
      const r = jestFunctions('test/fms_subscribe_business_attribution.test.js');
      if (r.code !== 0) throw new Error(`subscribe attribution suite red\n${r.out.slice(-600)}`);
      return 'jest fms_subscribe_business_attribution: the 400/empty/non-string controls hold';
    },
  },
  {
    id: 'CANCEL-01',
    tier: 'T3',
    claim:
      'Cancelling at period end does NOT destroy paid-for access — entitlement survives to the real period end.',
    probe: async () => assertion('H1'),
    negativeControl: async () => {
      // Read the live STATUS DOMAIN from the schema, not from rows: reading rows
      // would be vacuous the moment the table is empty (which is exactly what
      // caught this control the first time). 'active' must be a real, distinct
      // state AND 'canceled'/'expired' must exist as the states a cancel could
      // wrongly move to — otherwise "still active" would mean nothing.
      const [row] = await q(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE conrelid = 'fms_subscriptions'::regclass AND contype = 'c'
            AND pg_get_constraintdef(oid) LIKE '%active%'`
      );
      if (!row) throw new Error('no status CHECK constraint found — cannot tell a pending cancel from a terminal one');
      const domain = (row.def.match(/'([a-z_]+)'/g) || []).map((s) => s.replace(/'/g, ''));
      for (const s of ['active', 'canceled', 'expired']) {
        if (!domain.includes(s)) throw new Error(`the live status domain has no '${s}': {${domain.join(', ')}}`);
      }
      return `live schema status domain {${domain.join(', ')}}: 'active' is distinct from 'canceled'/'expired', so "still active after a pending cancel" is a real assertion`;
    },
  },
  {
    id: 'PRICE-01',
    tier: 'T3',
    claim:
      'The charged currency is the BUSINESS’s own currency and the amount comes from Stripe’s price catalog, not from a client constant.',
    probe: async () => `${assertion('C2')} | ${assertion('C3')}`,
    negativeControl: async () => {
      // If a price were a client constant, every business would charge the same
      // currency. Prove the catalog is genuinely per-currency AND that the
      // withdrawn annual offer is not sellable.
      const rows = await q(
        `SELECT tier_id, currency, is_active, billing_interval, price_cents,
                (stripe_price_id IS NULL OR stripe_price_id = '') AS no_stripe_price
           FROM fms_tier_prices`
      );
      // A SELLABLE row must point at a real Stripe price — otherwise the price
      // is ours, not Stripe's, and a client constant could contradict it. The
      // free tier is legitimately $0 and needs no Stripe object; requiring one
      // there would be a false alarm (it was one, until this control was fixed).
      const sellable = rows.filter((r) => r.is_active && Number(r.price_cents) > 0);
      const noStripe = sellable.filter((r) => r.no_stripe_price);
      if (noStripe.length) {
        throw new Error(
          `${noStripe.length} SELLABLE (>0) active row(s) with no Stripe price id: ${noStripe
            .map((r) => `${r.tier_id}/${r.currency}`)
            .join(', ')}`
        );
      }
      if (sellable.length < 4) throw new Error(`only ${sellable.length} sellable rows — the catalog looks truncated`);
      const activeAnnual = rows.filter((r) => r.is_active && r.billing_interval !== 'month');
      if (activeAnnual.length) throw new Error(`${activeAnnual.length} ACTIVE non-monthly row(s) — the withdrawn annual offer is sellable`);
      const currencies = [...new Set(sellable.map((r) => r.currency))];
      if (currencies.length < 4) throw new Error(`only ${currencies.length} currencies sellable — per-currency pricing looks hardcoded`);
      return `live: ${sellable.length} sellable rows across {${currencies.sort().join(', ')}}, each pointing at a Stripe price; 0 active annual`;
    },
  },
  {
    id: 'ENFORCE-01',
    tier: 'T3',
    claim:
      'A sold plan limit is enforced server-side on a REAL write path, and it changes with the plan the business bought.',
    probe: async () => `${assertion('B2')} | then ${assertion('G2')}`,
    negativeControl: async () => {
      // The control that makes the 200 mean something: a business with no
      // subscription on the SAME write path must still be refused. Without it a
      // 200 could just mean the gate was never wired in.
      const ctl = assertion('G3');
      const jest = jestFunctions('test/wms_gallery_plan_gate.test.js');
      if (jest.code !== 0) throw new Error(`gallery gate suite red\n${jest.out.slice(-600)}`);
      return `${ctl} | jest wms_gallery_plan_gate green`;
    },
  },
  {
    id: 'ENFORCE-02',
    tier: 'T2',
    claim:
      'A custom domain is a PAID entitlement gated on the real endpoint — not ownership alone.',
    probe: async () => {
      const r = jestFunctions('test/website_custom_domain_plan_gate.test.js');
      if (r.code !== 0) throw new Error(`custom-domain gate suite red\n${r.out.slice(-800)}`);
      return 'jest website_custom_domain_plan_gate: refuses below the granted tier, allows at it';
    },
    negativeControl: async () => {
      // A gate is only real if the catalog actually differentiates the tiers. A
      // flat 1 (or a flat 0) would make the endpoint's check meaningless.
      const rows = await q(
        `SELECT l.tier_id, l.limit_value FROM fms_feature_limits l
          WHERE l.feature_id = 'wms.custom_domain' ORDER BY l.tier_id`
      );
      const map = Object.fromEntries(rows.map((r) => [r.tier_id, r.limit_value]));
      const granted = Object.values(map).filter((v) => Number(v) >= 1).length;
      const denied = Object.values(map).filter((v) => !v || Number(v) === 0).length;
      if (!granted || !denied) throw new Error(`not tier-differentiated: ${JSON.stringify(map)}`);
      return `live catalog differentiates: granted on ${granted} tier(s), 0 on ${denied} — free=${map.free} pro=${map.pro} pro_plus=${map.pro_plus}`;
    },
  },
  {
    id: 'SCOPE-01',
    tier: 'T2',
    claim:
      'Plans gate the BUSINESS only: customers and employees are free (no code path resolves an entitlement from a customer or employee).',
    probe: async () => {
      const [fn] = await q(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'fms_resolve_business_limit'`);
      if (!fn.n) throw new Error('fms_resolve_business_limit does not exist — the scope rule has no single resolver');
      const shop = await q(
        `SELECT count(*)::int AS n FROM fms_features
          WHERE id ~ '^(user|employee|customer)\\.' OR system IN ('ums','ems_customer')`
      );
      if (shop[0].n) throw new Error(`${shop[0].n} customer/employee-scoped feature row(s) exist`);
      const scopes = await q(
        `SELECT DISTINCT scope FROM fms_subscriptions WHERE scope IS NOT NULL ORDER BY scope`
      );
      return `resolver present; 0 customer/employee feature rows; subscription scopes in use: {${scopes
        .map((s) => s.scope)
        .join(', ')}}`;
    },
    negativeControl: async () => {
      // The claim would be false if an entitlement could resolve WITHOUT a
      // business. Prove the single resolver (a) exists, (b) takes a business id
      // as its first argument, and (c) is the RPC the DB exposes under that name.
      const svc = path.join(FUNCTIONS, 'services/fms_limit_service.js');
      if (!fs.existsSync(svc)) throw new Error(`the resolver module is missing: ${path.relative(ROOT, svc)}`);
      const src = fs.readFileSync(svc, 'utf8');
      if (!/export[s]?\.?[\s\S]{0,80}resolveBusinessFeatureLimit|function resolveBusinessFeatureLimit/.test(src)) {
        throw new Error('resolveBusinessFeatureLimit is not defined in fms_limit_service.js');
      }
      if (!/resolveBusinessFeatureLimit\s*\(\s*pool\s*,\s*businessId/.test(src)) {
        throw new Error('the resolver does not take (pool, businessId, …) — it could resolve without a business');
      }
      const [rpc] = await q(
        `SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'fms_resolve_business_limit'`
      );
      if (!rpc.n) throw new Error('no fms_resolve_business_limit function in the live DB');
      return 'the only path takes (pool, businessId, …) and the live DB exposes it as fms_resolve_business_limit';
    },
  },
  {
    id: 'CATALOG-01',
    tier: 'T2',
    claim:
      'Only a row that is CAPABILITY + PRICED + ENFORCED + IN-MVP can be advertised; every live catalog row is classified for launch.',
    probe: async () => {
      const r = sh(`node ${path.join(ROOT, 'database/verify_fms_catalog_truth.js')}`);
      if (r.code !== 0) throw new Error(`catalog-truth verifier RED (exit ${r.code})\n${r.out.slice(-900)}`);
      const swept = /(\d+) docs swept/.exec(r.out);
      const unclassified = /UNCLASSIFIED LIVE FEATURES/.test(r.out);
      if (unclassified) throw new Error('a live row is unclassified');
      if (!swept || Number(swept[1]) < 10) throw new Error(`doc sweep looks vacuous (${swept ? swept[1] : '?'} docs)`);
      return `verifier exit 0 · ${swept[1]} docs swept · 0 unclassified live rows`;
    },
    negativeControl: async () => {
      // Break the gate → it MUST refuse. The verifier's env-gated injection mode
      // adds a phantom registry id; the inverse check has to fail the run.
      const r = sh(`node ${path.join(ROOT, 'database/verify_fms_catalog_truth.js')}`, {
        env: { M24_CATALOG_TRUTH_NEGATIVE_CONTROL: 'wms.phantom_negative_control' },
      });
      if (r.code === 0) throw new Error('the verifier ACCEPTED an injected phantom — it cannot be trusted to refuse one');
      if (!/wms\.phantom_negative_control/.test(r.out)) throw new Error('the verifier failed but did not name the phantom');
      return 'injected phantom → exit 1, named in the output (it refuses an invented benefit)';
    },
  },
  {
    id: 'CATALOG-02',
    tier: 'T2',
    claim:
      'No user-facing surface may cite a phantom, withheld or withdrawn plan claim — in any locale.',
    probe: async () => {
      const r = jestWebsite([
        '__tests__/config/pricing-claims.test.ts',
        '__tests__/config/locale-invariants.test.ts',
      ]);
      if (r.code !== 0) throw new Error(`website pricing/locale guards red\n${r.out.slice(-900)}`);
      const m = /Tests:\s+(\d+) passed, (\d+) total/.exec(r.out);
      if (!m || Number(m[1]) < 10) throw new Error(`the guard run looks vacuous (${m ? m[1] : '?'} tests)`);
      if (Number(m[2]) !== Number(m[1])) throw new Error(`some pricing/locale guard tests did not run (${m[2]} total vs ${m[1]} passed)`);
      return `website pricing-claims + locale-invariants green (${m[1]} tests) across every locale`;
    },
    negativeControl: async () => {
      // The ratchet is only a control if its baseline is EMPTY: any offender in
      // any locale must fail. A non-empty baseline would mean we allowlisted the
      // very claim we say cannot appear.
      const p = path.join(WEBSITE, '__tests__/config/pricing-claims-known-debt.json');
      const debt = JSON.parse(fs.readFileSync(p, 'utf8'));
      // The file carries metadata keys (prefixed `_`) plus one list per claim. What
      // matters is the LISTS: an empty list means every offender fails. Counting
      // all keys would have flagged the file's own documentation as allowlisted
      // debt — which is how this control first reported a false finding.
      const lists = Object.entries(debt).filter(([k]) => !k.startsWith('_'));
      if (!lists.length) throw new Error('the baseline has no claim lists at all — the guard cannot tell what it is ratcheting');
      const nonEmpty = lists.filter(([, v]) => !Array.isArray(v) || v.length > 0);
      if (nonEmpty.length) {
        throw new Error(
          `the known-debt baseline allowlists offenders in: ${nonEmpty.map(([k, v]) => `${k}(${Array.isArray(v) ? v.length : typeof v})`).join(', ')} — those locales would pass`
        );
      }
      return `known-debt baseline lists are all EMPTY {${lists.map(([k]) => k).join(', ')}}: any locale carrying either claim fails by construction`;
    },
  },
  {
    id: 'OPTIONB-01',
    tier: 'T2',
    claim:
      'Subscriptions are bought on the WEB only — no in-app purchase anywhere, so no app-store commission applies.',
    probe: async () => {
      const r = flutterTest('test/guard/option_b_no_in_app_purchase_test.dart');
      if (r.code !== 0) throw new Error(`Option B guard red\n${r.out.slice(-900)}`);
      const line = /\+(\d+):\s*All tests passed/.exec(r.out);
      return `Option B guard green (${line ? line[1] : '?'} assertions): no app file references the checkout endpoint, a Stripe URL, a client-side subscription table, or a client Stripe SDK`;
    },
    negativeControl: async () => {
      // The claim would be false if the app shipped an IAP dependency at all.
      const pub = fs.readFileSync(path.join(ROOT, 'pubspec.yaml'), 'utf8');
      if (/^\s*in_app_purchase\s*:/m.test(pub)) throw new Error('pubspec.yaml declares in_app_purchase — an app-store purchase path exists');
      const dart = sh(`grep -rl "in_app_purchase\\|BillingClient\\|SKPaymentQueue" ${path.join(ROOT, 'lib')} 2>/dev/null | head -3`);
      if (dart.out.trim()) throw new Error(`app-store billing API referenced in: ${dart.out.trim()}`);
      return 'pubspec.yaml has no in_app_purchase dependency; no app-store billing API referenced in lib/';
    },
  },
  {
    id: 'WALLET-01',
    tier: 'T2',
    claim:
      'Order payment is CASH-ONLY at launch: the card readiness gate answers 404, so no platform cut moves on an order and the M14 fee model is dormant.',
    probe: async () => {
      const r = await apiReq('GET', `${API}/api/wallet/payment-readiness?business_id=probe`);
      if (r.status !== 404) throw new Error(`expected 404 (PMS gate off), got ${r.status}`);
      return 'deployed GET /api/wallet/payment-readiness → 404';
    },
    negativeControl: async () => {
      // A 404 alone could be a typo'd path or a dead API. Prove the API is UP on
      // the same base by getting a 200 from an always-mounted route.
      const up = await apiReq('GET', `${API}/api/fms/pricing`);
      if (up.status !== 200) throw new Error(`the API is not healthy: /api/fms/pricing returned ${up.status} — the 404 above proves nothing`);
      return '/api/fms/pricing → 200 on the same base, so the 404 is a deliberate gate, not a dead route';
    },
  },
  {
    id: 'UPGRADE-01',
    tier: 'T2',
    claim:
      'Upgrading a business re-prices its EXISTING Stripe subscription in place — the customer is charged only the prorated delta and never holds two live subscriptions.',
    probe: async () => {
      const sub = jestFunctions('test/fms_subscribe_business_attribution.test.js');
      if (sub.code !== 0) throw new Error(`the subscribe suite is red — the in-place path cannot be claimed\n${sub.out.slice(-600)}`);
      const hook = jestFunctions('test/fms_webhook_business_attribution.test.js');
      if (hook.code !== 0) throw new Error(`the completion-webhook suite is red — the duplicate guard cannot be claimed\n${hook.out.slice(-600)}`);
      return 'jest fms_subscribe + fms_webhook: the in-place branch, the session guard and the duplicate-write refusal are green';
    },
    negativeControl: async () => {
      // EXECUTED against the live schema, not read from a file. The endpoint's
      // guard is not enough on its own: if the index were dropped, any future
      // route that forgot the check would silently recreate the double-billing
      // this claim says cannot happen.
      await q(`DO $$
        DECLARE uid UUID; biz TEXT := 'm24-ledger-upgrade-ctl'; ok BOOLEAN := FALSE;
        BEGIN
          SELECT id INTO uid FROM users LIMIT 1;
          IF uid IS NULL THEN RAISE EXCEPTION 'no users row to satisfy the user_id FK'; END IF;
          DELETE FROM fms_subscriptions WHERE business_id LIKE biz || '%';
          INSERT INTO fms_subscriptions (user_id, tier_id, scope, business_id, status, stripe_subscription_id)
            VALUES (uid,'pro','business',biz,'active','sub_ledger_upg_1');
          BEGIN
            INSERT INTO fms_subscriptions (user_id, tier_id, scope, business_id, status, stripe_subscription_id)
              VALUES (uid,'business','business',biz,'active','sub_ledger_upg_2');
          EXCEPTION WHEN unique_violation THEN ok := TRUE;
          END;
          DELETE FROM fms_subscriptions WHERE business_id LIKE biz || '%';
          IF NOT ok THEN RAISE EXCEPTION 'the live schema ACCEPTED a second live subscription for one business'; END IF;
        END $$;`);
      return 'live: a second LIVE subscription for one business is REFUSED by the partial unique index (synthetic rows removed) ';
    },
  },
  {
    id: 'GRACE-01',
    tier: 'T2',
    claim:
      'A failed renewal keeps the business ENTITLED for a 7-day window that ends on its own anchor, instead of removing every paid feature on the first retry.',
    probe: async () => {
      const r = jestFunctions('test/fms_grace_period.test.js');
      if (r.code !== 0) throw new Error(`the grace suite is red\n${r.out.slice(-600)}`);
      // EXECUTING the real resolver is the point. Reading the word 'grace_period'
      // out of the source would only be a T1 claim, and this is the exact function
      // that used to send Stripe's past_due to the NON-entitled 'past_due'.
      const map = require(path.join(FUNCTIONS, 'utils/stripe_subscription'));
      const mapped = map.resolveSubscriptionStatus('past_due');
      if (mapped !== 'grace_period') {
        throw new Error(`the real mapping sends Stripe past_due to '${mapped}', which is not the entitled status`);
      }
      return `jest fms_grace_period green; the real resolver maps Stripe past_due → grace_period; window = ${map.GRACE_PERIOD_HOURS}h`;
    },
    negativeControl: async () => {
      // A 'grace_period' row with NO anchor is the state that grants paid
      // features forever. The live schema must refuse to represent it.
      await q(`DO $$
        DECLARE uid UUID; ok BOOLEAN := FALSE;
        BEGIN
          SELECT id INTO uid FROM users LIMIT 1;
          IF uid IS NULL THEN RAISE EXCEPTION 'no users row to satisfy the user_id FK'; END IF;
          DELETE FROM fms_subscriptions WHERE stripe_subscription_id = 'sub_ledger_grace_ctl';
          BEGIN
            INSERT INTO fms_subscriptions (user_id, tier_id, scope, business_id, status, stripe_subscription_id)
              VALUES (uid,'pro','user',NULL,'grace_period','sub_ledger_grace_ctl');
          EXCEPTION WHEN check_violation THEN ok := TRUE;
          END;
          DELETE FROM fms_subscriptions WHERE stripe_subscription_id = 'sub_ledger_grace_ctl';
          IF NOT ok THEN RAISE EXCEPTION 'the live schema ACCEPTED a grace_period row with NO anchor'; END IF;
        END $$;`);
      return 'live: an unanchored grace_period row is REFUSED by fms_subscriptions_grace_period_has_expiry (synthetic row removed)';
    },
  },
];

async function main() {
  console.log('M24 CLAIMS LEDGER (#2896)');
  console.log(`deployed API: ${API}`);
  console.log('');
  console.log('Evidence tiers: T0 stored-data · T1 string-exists (neither can verify) · T2 executed-path · T3 deployed-e2e + control');
  console.log('');

  const rows = [];
  for (const c of CLAIMS) {
    let verdict = 'UNPROVEN';
    let probeDetail = '';
    let ncDetail = '';
    try {
      probeDetail = (await c.probe()) || '';
      if (!c.negativeControl) {
        verdict = 'UNPROVEN';
        ncDetail = 'no negative control attached — a claim without one cannot be VERIFIED';
      } else {
        ncDetail = (await c.negativeControl()) || '';
        verdict = 'VERIFIED';
      }
    } catch (e) {
      // A probe that ran and disagreed with the claim is FALSIFIED; a probe that
      // could not run at all is UNPROVEN. The probe's own message decides.
      const msg = e.message || String(e);
      // #2955: a STALE artifact is "could not run", not "the claim is wrong".
      // The age message ("E2E artifact is 45.5h old (> 12h) — re-run the E2E")
      // didn't match any pattern here, so six perfectly good T3 claims were
      // reported FALSIFIED the moment the artifact aged out past 12h. Calling
      // that a falsification is the mirror of the dishonesty this ledger exists
      // to stop: it accuses the product of something the evidence never tested.
      verdict = /could not|no E2E artifact|is not healthy|does not exist|no migration|has no assertion|looks vacuous|h old|re-run the E2E/i.test(msg)
        ? 'UNPROVEN'
        : 'FALSIFIED';
      if (!probeDetail) probeDetail = msg.split('\n')[0];
      else ncDetail = msg.split('\n')[0];
    }
    rows.push({ ...c, verdict, probeDetail, ncDetail });
    console.log(`${verdict === 'VERIFIED' ? '✅' : verdict === 'FALSIFIED' ? '❌' : '⚠️ '} ${c.id} [${TIER_NAME[c.tier]}] ${verdict}`);
    console.log(`    claim: ${c.claim}`);
    console.log(`    probe: ${probeDetail}`);
    console.log(`    control: ${ncDetail}`);
    console.log('');
  }

  const verified = rows.filter((r) => r.verdict === 'VERIFIED').length;
  const falsified = rows.filter((r) => r.verdict === 'FALSIFIED').length;
  const unproven = rows.filter((r) => r.verdict === 'UNPROVEN').length;

  // ── machine-generated record ────────────────────────────────────────────
  const out = [];
  out.push('# M24 — Claims Ledger (machine-generated)');
  out.push('');
  out.push(`> **Generated:** ${new Date().toISOString()}  `);
  out.push('> **Source:** `database/m24_claims_ledger.js` — do not hand-edit.  ');
  out.push('> **Rule:** every payment/plan/subscription claim is recorded as `{claim, source tier, probe, negative control}`.');
  out.push('> Nothing may close on a **T0** (stored data) or **T1** (string-exists) tier, and a claim without a');
  out.push('> negative control is **UNPROVEN**, not verified.');
  out.push('');
  out.push(
    `**${verified} VERIFIED · ${falsified} FALSIFIED · ${unproven} UNPROVEN** of ${rows.length} claims.`
  );
  out.push('');
  out.push('| # | Tier | Verdict | Claim | Probe | Negative control |');
  out.push('|---|---|---|---|---|---|');
  for (const r of rows) {
    out.push(
      `| \`${r.id}\` | ${r.tier} | **${r.verdict}** | ${String(r.claim).replace(/\|/g, '\\|')} | ${String(
        r.probeDetail
      ).replace(/\|/g, '\\|')} | ${String(r.ncDetail).replace(/\|/g, '\\|')} |`
    );
  }
  out.push('');
  out.push('## What this ledger does NOT cover');
  out.push('');
  out.push(
    '- It covers the claims **this milestone makes about payments, plans and subscriptions**. It is not a'
  );
  out.push('  certification that every product surface outside `fms_features` is launch-ready.');
  out.push(
    '- T3 claims are verified from the E2E artifact, so they are only as fresh as that run (the ledger'
  );
  out.push(`  refuses an artifact older than ${MAX_ARTIFACT_AGE_H}h, and refuses a failing one).`);
  out.push('- Stripe runs in **test mode** on the deployed project at this date; no live card was charged.');
  out.push('');
  const docPath = path.join(ROOT, 'docs/launch/M24_CLAIMS_LEDGER.md');
  fs.writeFileSync(docPath, out.join('\n'));
  console.log(`wrote ${path.relative(ROOT, docPath)}`);

  await pool.end();
  console.log('');
  console.log(`M24_CLAIMS_LEDGER RESULT: ${verified} VERIFIED · ${falsified} FALSIFIED · ${unproven} UNPROVEN of ${rows.length}`);
  console.log(falsified === 0 && unproven === 0 ? 'M24_CLAIMS_LEDGER: GREEN' : 'M24_CLAIMS_LEDGER: NOT GREEN');
  process.exit(falsified === 0 && unproven === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(`M24_CLAIMS_LEDGER CRASH: ${e.message}`);
  process.exit(1);
});
