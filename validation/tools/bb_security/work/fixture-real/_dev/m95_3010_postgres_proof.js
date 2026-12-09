#!/usr/bin/env node
// ============================================================================
// M95 #3010 — Postgres proof harness for the VISITOR CONTACT hold table
// (committed, repeatable)
// ============================================================================
// Why this exists rather than more jest tests:
//
//   `functions/test/m95_3010_visitor_contact.test.js` and
//   `functions/test/m95_3010_visitor_routes.test.js` run the REAL service and the REAL
//   routes, but against a SCRIPTED store. A scripted store proves nothing about
//   row-lock arbitration, EvalPlanQual re-evaluation under READ COMMITTED, CHECK
//   enforcement, partial indexes or RLS — those are properties of PostgreSQL, and
//   testing them against a mock only tests the mock. So this harness runs the REAL
//   MmsVisitorVerificationStore, the REAL migration and the REAL constraint set against
//   a REAL PostgreSQL, and proves:
//
//     1. the catalog is what the migration says — RLS enabled, all seven CHECK
//        constraints, both UNIQUE constraints, three partial indexes with the
//        predicates they claim, the touch trigger, the comments
//     2. every CHECK REFUSES the bad state it exists for, by NAME (a 23514 alone
//        cannot tell a body check from an email check), and UNIQUE arbitrates the
//        token hash — so the guarantee is the database's, not a caller's good faith
//     3. the store's own statements against real SQL: slug-or-id lookup, the
//        supersede DELETE, the windowed rate-limit counts, attempts, the touch trigger
//     4. **the confirmation token is SINGLE-USE UNDER A REAL RACE** — 8 simultaneous
//        `consume` calls on one token produce exactly ONE winner, because the UPDATE
//        re-evaluates its predicate after the winner commits. This is the property the
//        entire two-phase confirm rests on, and the one a scripted store cannot show
//     5. an EXPIRED confirmation is refused by the SQL, whatever the service believes
//     6. anon/authenticated cannot read, insert or update the table at all (RLS on,
//        no policy, grants revoked) while the service connection can
//     7. MUTATION PROOF (deterministic, three mutants loaded from the real source):
//        a. drop `consumed_at IS NULL` from [consume]   → 8 winners instead of 1
//        b. drop `expires_at > $2` from [consume]       → an expired token confirms
//        c. drop `consumed_at IS NULL` from [invalidateLiveFor]
//                                                       → supersede deletes a CONSUMED row
//        Each mutant is checked in-process, the source on disk is hashed before and
//        after, and the run refuses to report a mutation claim it could not flip.
//
// It creates a throwaway database, applies the real migration to it, and DROPS it at
// the end. It never touches a live database, and refuses to run against a non-local
// host.
//
// Usage:
//   node _dev/m95_3010_postgres_proof.js
//   MMS_PROOF_DB_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres \
//     node _dev/m95_3010_postgres_proof.js
//
// The default is the Supabase LOCAL stack (54322); the bare local Postgres on 5432 does
// NOT accept these credentials (verified while building the #2992 sibling harness).
//
// Exit code 0 only when every proof passes.
//
// Author: Muhammad Ishaq Khan
// Issue: M95 #3010

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Module = require('module');

// This harness sits in _dev/ but the backend's dependencies live in
// functions/node_modules. Resolved explicitly rather than installing a second copy of
// `pg` — a duplicate driver is its own kind of drift.
function requirePg() {
  const attempts = [
    'pg',
    path.join(__dirname, '..', 'functions', 'node_modules', 'pg'),
  ];
  for (const candidate of attempts) {
    try {
      return require(candidate);
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error(
      'pg was not found. Run `npm ci` in functions/ first — this harness uses the ' +
      'backend\'s own driver so the code under proof is the code that ships.',
  );
}

const {Pool} = requirePg();

const REPO_ROOT = path.join(__dirname, '..');
const STORE_PATH = path.join(
    REPO_ROOT, 'functions', 'services', 'mms', 'visitor_verification_store.js');
const MIGRATION_PATH = path.join(
    REPO_ROOT, 'supabase', 'migrations',
    '20260926000100_m95_3010_visitor_contact.sql');

const ADMIN_URL = process.env.MMS_PROOF_DB_URL ||
  'postgres://postgres:postgres@127.0.0.1:54322/postgres';
const PROOF_DB = process.env.MMS_PROOF_DB_NAME || 'm95_3010_proof';

// The store source is hashed at startup and again at teardown. The mutation proofs
// rewrite it IN MEMORY, so a mutation that accidentally wrote to disk (or a stray
// editor) would silently turn this harness into a proof of mutated code.
const SOURCE_SHA_AT_START = sha256(fs.readFileSync(STORE_PATH, 'utf8'));

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
    if (detail) console.log(`        ${detail}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}`);
    if (detail) console.log(`        ${detail}`);
  }
}

function section(title) {
  console.log(`\n${'-'.repeat(76)}\n${title}\n${'-'.repeat(76)}`);
}

function refuseNonLocal(url) {
  const {hostname} = new URL(url);
  const local = ['127.0.0.1', 'localhost', '::1', 'host.docker.internal'];
  if (!local.includes(hostname)) {
    throw new Error(
        `refusing to run: MMS_PROOF_DB_URL points at ${hostname}, which is not a ` +
        'local host. This harness DROPS the database it targets.',
    );
  }
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

/**
 * The tables and roles the migration and the store touch.
 *
 * `business_profiles` mirrors the columns `resolveBusiness` reads — including
 * `website_slug`, which is the half of that lookup the live schema carries and a stub
 * without it would make unreachable. The three Supabase roles are created because the
 * migration's REVOKE and this harness's RLS proofs are both role-guarded on a bare
 * PostgreSQL.
 */
const STUBS = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS business_profiles (
    business_id TEXT PRIMARY KEY,
    owner_uid TEXT NOT NULL DEFAULT 'owner_1',
    name TEXT NOT NULL,
    website_slug TEXT,
    status TEXT DEFAULT 'verified',
    is_deleted BOOLEAN DEFAULT false
);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role BYPASSRLS;
    END IF;
END $$;

GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
`;

/**
 * Classification helpers, mirroring the #2989 / #2994 / #2997 / #3005 harnesses.
 *
 * `_m95_classify` is the whole reason this shape exists: a refusal is only evidence if
 * it is the RIGHT refusal, and `42501` alone cannot tell a policy denial from a missing
 * privilege.
 */
const HARNESS_SQL = `
CREATE OR REPLACE FUNCTION _m95_classify(p_sqlstate TEXT, p_message TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $fn$
    SELECT CASE
        WHEN p_message LIKE '%row-level security%' THEN 'RLS_DENIED'
        WHEN p_message LIKE '%permission denied%' THEN 'PRIVILEGE_DENIED'
        ELSE 'ERR:' || p_sqlstate
    END;
$fn$;

CREATE OR REPLACE FUNCTION _m95_run_as(p_role TEXT, p_sql TEXT)
RETURNS TEXT LANGUAGE plpgsql AS $fn$
BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    BEGIN
        EXECUTE p_sql;
        RESET ROLE;
        RETURN 'ok';
    EXCEPTION WHEN others THEN
        RESET ROLE;
        RETURN _m95_classify(SQLSTATE, SQLERRM);
    END;
END $fn$;

CREATE OR REPLACE FUNCTION _m95_select_as(p_role TEXT, p_sql TEXT)
RETURNS TEXT LANGUAGE plpgsql AS $fn$
DECLARE r text;
BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    BEGIN
        EXECUTE p_sql INTO r;
        RESET ROLE;
        RETURN COALESCE(r, '<null>');
    EXCEPTION WHEN others THEN
        RESET ROLE;
        RETURN _m95_classify(SQLSTATE, SQLERRM);
    END;
END $fn$;
`;

const {MmsVisitorVerificationStore} = require(STORE_PATH);

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const EMAIL = 'visitor@example.com';
const BUSINESS_ID = 'b_ember';
const OTHER_BUSINESS_ID = 'b_other';
const EXPIRED_AT = new Date('2026-09-20T00:00:00.000Z');
const LIVE_AT = new Date('2027-09-20T00:00:00.000Z');

let counter = 0;
function nextTokenHash() {
  counter += 1;
  return sha256(`token-${counter}`);
}

async function seedWorld(pool) {
  await pool.query(
      `INSERT INTO business_profiles (business_id, owner_uid, name, website_slug)
       VALUES ($1, 'owner_1', 'Ember & Bean', 'ember-and-bean')`,
      [BUSINESS_ID],
  );
  await pool.query(
      `INSERT INTO business_profiles (business_id, name, is_deleted) VALUES ($1, 'Gone', true)`,
      [OTHER_BUSINESS_ID],
  );
}

function row(overrides = {}) {
  return Object.assign({
    verificationId: `vrf_${++counter}`,
    email: EMAIL,
    businessId: BUSINESS_ID,
    businessLabel: 'Ember & Bean',
    visitorName: 'Ada',
    messageBody: 'Do you deliver on Sundays?',
    tokenHash: nextTokenHash(),
    expiresAt: LIVE_AT,
    ipHash: sha256('ip-1'),
  }, overrides);
}

// ---------------------------------------------------------------------------
// Proof 1 — the catalog
// ---------------------------------------------------------------------------

async function proveCatalog(pool) {
  section('1. The catalog: RLS, the seven CHECKs, both UNIQUEs, three partial indexes');

  const rel = await pool.query(
      `SELECT c.relrowsecurity, obj_description(c.oid, 'pg_class') AS comment
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = 'mms_visitor_verifications'`);
  check('the table exists', rel.rows.length === 1);
  check('RLS is ENABLED on it', rel.rows[0]?.relrowsecurity === true);
  check('the table comment is recorded',
      /held here until the address is confirmed/i.test(rel.rows[0]?.comment || ''),
      (rel.rows[0]?.comment || '').slice(0, 90) + '…');

  const policies = await pool.query(
      `SELECT count(*)::int AS n FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'mms_visitor_verifications'`);
  check('and it has NO policy — internal table, service connection only',
      policies.rows[0].n === 0);

  const checks = await pool.query(
      `SELECT conname FROM pg_constraint
        WHERE conrelid = 'public.mms_visitor_verifications'::regclass AND contype = 'c'
        ORDER BY conname`);
  const names = checks.rows.map((r) => r.conname);
  const expected = [
    'chk_mms_visitor_verifications_attempts',
    'chk_mms_visitor_verifications_body',
    'chk_mms_visitor_verifications_consumed',
    'chk_mms_visitor_verifications_email',
    'chk_mms_visitor_verifications_name',
    'chk_mms_visitor_verifications_send',
    'chk_mms_visitor_verifications_status',
  ];
  check('exactly the seven CHECK constraints the migration declares',
      JSON.stringify(names) === JSON.stringify(expected), names.join(', '));

  const uniques = await pool.query(
      `SELECT conname FROM pg_constraint
        WHERE conrelid = 'public.mms_visitor_verifications'::regclass AND contype = 'u'
        ORDER BY conname`);
  check('both UNIQUE constraints (public id and token hash)',
      uniques.rows.map((r) => r.conname).join(',') ===
      'uq_mms_visitor_verifications_public_id,uq_mms_visitor_verifications_token');

  const indexes = await pool.query(
      `SELECT indexname, indexdef FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'mms_visitor_verifications'`);
  const byName = Object.fromEntries(indexes.rows.map((r) => [r.indexname, r.indexdef]));
  check('the live-row partial index, with its predicate',
      /WHERE \(consumed_at IS NULL\)/.test(byName.idx_mms_visitor_verifications_live || ''));
  check('the per-source partial index, excluding rows with no hash',
      /WHERE \(ip_hash IS NOT NULL\)/.test(byName.idx_mms_visitor_verifications_ip || ''));
  check('the pruning partial index',
      /WHERE \(consumed_at IS NULL\)/.test(byName.idx_mms_visitor_verifications_expiry || ''));

  const trigger = await pool.query(
      `SELECT tgname FROM pg_trigger
        WHERE tgrelid = 'public.mms_visitor_verifications'::regclass AND NOT tgisinternal`);
  check('the updated_at touch trigger exists',
      trigger.rows.map((r) => r.tgname)
          .includes('trigger_mms_visitor_verifications_updated_at'));
}

// ---------------------------------------------------------------------------
// Proof 2 — every CHECK refuses the state it exists for, BY NAME
// ---------------------------------------------------------------------------

/**
 * Runs a statement and reports the failure FACTS rather than throwing.
 *
 * @param {Object} pool
 * @param {string} sql
 * @param {Array} params
 * @returns {Promise<{ok: boolean, code: string|null, constraint: string|null, message: string}>}
 */
async function attempt(pool, sql, params = []) {
  try {
    await pool.query(sql, params);
    return {ok: true, code: null, constraint: null, message: ''};
  } catch (error) {
    return {
      ok: false,
      code: error.code || null,
      constraint: error.constraint || null,
      message: error.message || '',
    };
  }
}

const INSERT_SQL =
  `INSERT INTO mms_visitor_verifications
     (verification_id, email, business_id, business_label, visitor_name,
      message_body, token_hash, expires_at, consumed_at, consumed_conversation_id,
      email_status, email_error, email_sent_at, ip_hash)
   VALUES ($1, $2, $3, 'Ember & Bean', 'Ada', $4, $5, $6, $7, $8, $9, $10, $11, $12)`;

/** [params for INSERT_SQL] built from a row, with overrides. */
function insertParams(overrides = {}) {
  // `row(overrides)` FIRST (it mints the fresh id and token hash), then the column
  // defaults, then the overrides — the order matters: an earlier version dropped the
  // generated id and every case below failed on NOT NULL instead of on its own
  // constraint, which would have reported nine product failures that were really one
  // harness bug.
  const base = row(overrides);
  const merged = Object.assign({}, base, {
    consumedAt: null,
    consumedConversationId: null,
    emailStatus: 'pending',
    emailError: null,
    emailSentAt: null,
  }, overrides);
  return {
    values: [
      merged.verificationId, merged.email, merged.businessId, merged.messageBody,
      merged.tokenHash, merged.expiresAt, merged.consumedAt, merged.consumedConversationId,
      merged.emailStatus, merged.emailError, merged.emailSentAt, merged.ipHash,
    ],
    base: merged,
  };
}

async function proveConstraints(pool) {
  section('2. Every CHECK refuses its bad state BY NAME; UNIQUE arbitrates the token');

  const cases = [
    ['a non-lowercase address',
        insertParams({email: 'Visitor@Example.com'}), '23514', 'chk_mms_visitor_verifications_email'],
    ['an address with no deliverable shape',
        insertParams({email: 'not-an-address'}), '23514', 'chk_mms_visitor_verifications_email'],
    ['a whitespace-only message',
        insertParams({messageBody: '   '}), '23514', 'chk_mms_visitor_verifications_body'],
    // The vocabulary guard is the one that fires here, and it is the ONLY case where
    // `chk_..._status` decides: the send constraint is written as implications, so an
    // unknown status passes it and is refused by NAME here. With the branch form this
    // expectation was `chk_..._send` instead, i.e. `chk_..._status` was unreachable —
    // found by the first run of this harness.
    ['an email status nobody defined',
        insertParams({emailStatus: 'queued'}), '23514', 'chk_mms_visitor_verifications_status'],
    ['an unconsumed row that NAMES a thread',
        insertParams({consumedConversationId: 'cnv_1'}), '23514',
        'chk_mms_visitor_verifications_consumed'],
    ['a `sent` row with no timestamp',
        insertParams({emailStatus: 'sent'}), '23514', 'chk_mms_visitor_verifications_send'],
    ['a `failed` row with no reason',
        insertParams({emailStatus: 'failed'}), '23514', 'chk_mms_visitor_verifications_send'],
    ['a `pending` row that already carries an error',
        insertParams({emailStatus: 'pending', emailError: 'leftover'}), '23514',
        'chk_mms_visitor_verifications_send'],
  ];

  for (const [label, params, code, constraint] of cases) {
    const result = await attempt(pool, INSERT_SQL, params.values);
    check(`refuses ${label}`,
        result.ok === false && result.code === code && result.constraint === constraint,
        result.ok ? 'the row was INSERTED' :
          `${result.code} ${result.constraint} (${result.message.slice(0, 70)})`);
  }

  // THE LEGAL MIDDLE STATE, asserted as LEGAL rather than merely tolerated: `consume`
  // marks a row spent in one atomic UPDATE and the thread is created by the following
  // statements, so "consumed, thread not recorded yet" is a state the design depends on —
  // a second click landing here is told `confirmation_in_progress` rather than handed a
  // thread that does not exist. The FIRST version of the constraint forbade it, which made
  // `consume` violate its own table and would have failed every visitor confirmation on
  // first use; this harness could not run a single confirmation until it was fixed.
  const spent = insertParams({consumedAt: new Date('2026-09-26T12:00:00.000Z')});
  const spentResult = await attempt(pool, INSERT_SQL, spent.values);
  check('ACCEPTS a consumed row whose thread is not recorded yet (the confirm\'s middle step)',
      spentResult.ok === true,
      spentResult.ok ? '' : `${spentResult.code} ${spentResult.constraint}`);

  // The token hash is the credential's fingerprint, so two live rows may never share
  // one: the arbitration has to be the database's, not a caller's SELECT-then-INSERT.
  const first = insertParams();
  await pool.query(INSERT_SQL, first.values);
  const duplicate = await attempt(pool, INSERT_SQL, insertParams({
    tokenHash: first.base.tokenHash,
  }).values);
  check('refuses a second row with the SAME token hash',
      duplicate.code === '23505' &&
      duplicate.constraint === 'uq_mms_visitor_verifications_token',
      `${duplicate.code} ${duplicate.constraint}`);

  const duplicateId = await attempt(pool, INSERT_SQL, insertParams({
    verificationId: first.base.verificationId,
  }).values);
  check('refuses a second row with the same PUBLIC id',
      duplicateId.code === '23505' &&
      duplicateId.constraint === 'uq_mms_visitor_verifications_public_id',
      `${duplicateId.code} ${duplicateId.constraint}`);

  // …and the state the whole table exists to make impossible: a `sent` row carrying a
  // timestamp is ACCEPTED, so the constraint above refuses the shape and not the case.
  const good = await attempt(pool, INSERT_SQL, insertParams({
    emailStatus: 'sent', emailSentAt: new Date(),
  }).values);
  check('and ACCEPTS the well-formed `sent` row (so the refusals above are not blanket)',
      good.ok === true, good.ok ? '' : `${good.code}: ${good.message.slice(0, 80)}`);
}

// ---------------------------------------------------------------------------
// Proof 3 — the store's own statements, against real SQL
// ---------------------------------------------------------------------------

async function proveStore(pool) {
  section('3. The store against real SQL: slug lookup, supersede, windows, trigger');

  const store = new MmsVisitorVerificationStore(pool);

  const byId = await store.resolveBusiness(BUSINESS_ID);
  const bySlug = await store.resolveBusiness('ember-and-bean');
  const gone = await store.resolveBusiness(OTHER_BUSINESS_ID);
  check('resolveBusiness finds the business by its id', byId?.business_id === BUSINESS_ID);
  check('…and by its public website slug', bySlug?.business_id === BUSINESS_ID,
      `name=${bySlug?.name}`);
  check('…and refuses a soft-deleted one', gone === null);

  const created = await store.createRow(row({tokenHash: sha256('store-1')}));
  check('createRow writes a pending row', created.email_status === 'pending' &&
      created.consumed_at === null && created.attempts === 0);
  check('…with the body HELD (no conversation exists anywhere)',
      created.message_body === 'Do you deliver on Sundays?');

  await sleep(20);
  const sent = await store.recordSendOutcome({
    verificationId: created.verification_id, status: 'sent', sentAt: new Date(),
  });
  check('recordSendOutcome(sent) records the timestamp', sent.email_status === 'sent' &&
      sent.email_sent_at !== null);
  check('…and the touch trigger moved updated_at forward',
      new Date(sent.updated_at).getTime() > new Date(created.updated_at).getTime(),
      `${created.updated_at.toISOString()} → ${sent.updated_at.toISOString()}`);

  const failed = await store.recordSendOutcome({
    verificationId: created.verification_id, status: 'failed', error: 'smtp refused',
  });
  check('recordSendOutcome(failed) records the reason',
      failed.email_status === 'failed' && failed.email_error === 'smtp refused');

  // SUPERSEDE: a second submission for the same (address, business) deletes the older
  // LIVE row, leaves another business's live row alone, and never touches a CONSUMED row.
  const liveA = await store.createRow(row({tokenHash: sha256('supersede-a')}));
  const liveOther = await store.createRow(row({
    tokenHash: sha256('supersede-other'), businessId: OTHER_BUSINESS_ID,
  }));
  const consumedRow = insertParams({
    tokenHash: sha256('supersede-consumed'),
    consumedAt: new Date('2026-09-01T00:00:00.000Z'),
    consumedConversationId: 'cnv_old',
  });
  await pool.query(INSERT_SQL, consumedRow.values);
  // …and one that is mid-confirm (spent, thread not recorded yet). It is not a live row,
  // so supersede must leave it alone — the same middle state §2 asserts is legal.
  const midConfirm = insertParams({
    tokenHash: sha256('supersede-mid-confirm'),
    consumedAt: new Date('2026-09-26T12:00:00.000Z'),
  });
  await pool.query(INSERT_SQL, midConfirm.values);

  const removed = await store.invalidateLiveFor({email: EMAIL, businessId: BUSINESS_ID});
  // The COUNT is not the claim: earlier proofs in this file leave their own live rows for
  // the same (address, business), so the claim is about WHICH rows survived. An earlier
  // version asserted `removed === 1` and reported a product failure that was really the
  // harness forgetting its own fixtures.
  check('invalidateLiveFor removes the live rows for (address, business)',
      removed >= 1 && liveA.verification_id !== null &&
      (await store.findByTokenHash(sha256('supersede-a'))) === null,
      `removed=${removed}, including the row it was aimed at`);
  check('…leaving another business\'s live row untouched',
      (await store.findByTokenHash(sha256('supersede-other')))?.consumed_at === null);
  check('…and never touching a CONSUMED row',
      (await store.findByTokenHash(sha256('supersede-consumed')))
          ?.consumed_conversation_id === 'cnv_old');
  check('…including one still mid-confirm (consumed, no thread yet)',
      (await store.findByTokenHash(sha256('supersede-mid-confirm')))
          ?.consumed_conversation_id === null &&
      (await store.findByTokenHash(sha256('supersede-mid-confirm')))?.consumed_at !== null);

  // The two ceilings are WINDOWED counts, and the window is the caller's `since`.
  const old = insertParams({tokenHash: sha256('window-old'), ipHash: sha256('ip-window')});
  await pool.query(INSERT_SQL, old.values);
  await pool.query(
      `UPDATE mms_visitor_verifications SET created_at = now() - interval '2 hours'
        WHERE verification_id = $1`, [old.base.verificationId]);
  const fresh = insertParams({tokenHash: sha256('window-fresh'), ipHash: sha256('ip-window')});
  await pool.query(INSERT_SQL, fresh.values);

  const since = new Date(Date.now() - 3600 * 1000);
  check('countRecentByIpHash counts only what is inside the window',
      await store.countRecentByIpHash({ipHash: sha256('ip-window'), since}) === 1);
  check('countRecentForBusiness counts only what is inside the window',
      await store.countRecentForBusiness({businessId: BUSINESS_ID, since}) >= 1);

  await store.noteAttempt(sha256('window-fresh'));
  check('noteAttempt increments the forwarded-link count',
      (await store.findByTokenHash(sha256('window-fresh'))).attempts === 1);

  // `consume` FIRST, because `attachConversation` refines a row that is already spent:
  // `chk_..._consumed` refuses a row that names a thread without being consumed, and this
  // harness hit that refusal (23514) before consuming — the constraint doing its job on
  // the harness rather than the constraint being wrong. The service's own order is
  // consume → create → attach for exactly this reason.
  await store.consume({tokenHash: sha256('window-fresh'), now: new Date()});
  const attached = await store.attachConversation({
    verificationId: fresh.base.verificationId, conversationId: 'cnv_attached',
  });
  check('attachConversation names the thread the confirmation produced',
      attached.consumed_conversation_id === 'cnv_attached');

  check('consume on a hash nobody issued answers null',
      await store.consume({tokenHash: sha256('never-issued'), now: new Date()}) === null);
}

// ---------------------------------------------------------------------------
// Proof 4 — single use under a REAL race
// ---------------------------------------------------------------------------

/**
 * Fires `count` simultaneous `consume` calls and reports how many won.
 *
 * `Promise.all` on a pool with enough connections is what makes this a race rather than
 * a queue: every call is its own backend, and PostgreSQL arbitrates them on the row.
 *
 * @param {Object} Store - the class to use (real, or a mutant)
 * @param {Object} pool
 * @param {string} tokenHash
 * @param {number} count
 * @param {Date} now
 * @returns {Promise<{winners: number, rows: Array}>}
 */
async function raceConsume(Store, pool, tokenHash, count, now) {
  const store = new Store(pool);
  const results = await Promise.all(
      Array.from({length: count}, () => store.consume({tokenHash, now})));
  return {
    winners: results.filter((result) => result !== null).length,
    rows: results.filter((result) => result !== null),
  };
}

async function proveSingleUse(pool) {
  section('4. The confirmation token is SINGLE-USE under a real race');

  const store = new MmsVisitorVerificationStore(pool);
  const tokenHash = sha256('race-token');
  const created = await store.createRow(row({tokenHash}));

  const now = new Date();
  const race = await raceConsume(MmsVisitorVerificationStore, pool, tokenHash, 8, now);
  check('8 simultaneous confirmations produce EXACTLY ONE winner',
      race.winners === 1, `winners=${race.winners}`);
  check('…and the winner is the row that was waiting',
      race.rows[0]?.verification_id === created.verification_id);

  const after = await store.findByTokenHash(tokenHash);
  check('…the row is marked consumed, once',
      after.consumed_at !== null && after.attempts === 1,
      `attempts=${after.attempts}`);

  const second = await raceConsume(MmsVisitorVerificationStore, pool, tokenHash, 4, now);
  check('a later wave of 4 loses every time (the token is spent)',
      second.winners === 0 && (await store.findByTokenHash(tokenHash)).attempts === 1);

  // EXPIRY is the SQL's own predicate, not a service-side belief: an expired row cannot
  // be consumed even when the caller's clock says the token just arrived.
  const staleHash = sha256('expired-token');
  const stale = await store.createRow(row({tokenHash: staleHash, expiresAt: EXPIRED_AT}));
  const expired = await store.consume({tokenHash: staleHash, now: new Date()});
  check('an EXPIRED confirmation cannot be consumed by the SQL',
      expired === null &&
      (await store.findByTokenHash(staleHash)).consumed_at === null,
      `verification=${stale.verification_id}`);
}

// ---------------------------------------------------------------------------
// Proof 5 — RLS and grants
// ---------------------------------------------------------------------------

async function proveRls(pool) {
  section('5. anon/authenticated cannot touch the table at all');

  for (const role of ['anon', 'authenticated']) {
    const read = await pool.query(
        'SELECT _m95_select_as($1, $2) AS verdict',
        [role, 'SELECT count(*) FROM public.mms_visitor_verifications']);
    check(`${role} cannot SELECT it`, read.rows[0].verdict === 'PRIVILEGE_DENIED',
        read.rows[0].verdict);

    const insert = await pool.query(
        'SELECT _m95_run_as($1, $2) AS verdict',
        [role, `INSERT INTO public.mms_visitor_verifications
                  (verification_id, email, business_id, message_body, token_hash, expires_at)
                VALUES ('vrf_rls', 'x@example.com', '${BUSINESS_ID}', 'x', 'x', now())`]);
    check(`${role} cannot INSERT into it`, insert.rows[0].verdict === 'PRIVILEGE_DENIED',
        insert.rows[0].verdict);

    const update = await pool.query(
        'SELECT _m95_run_as($1, $2) AS verdict',
        [role, 'UPDATE public.mms_visitor_verifications SET attempts = 99']);
    check(`${role} cannot UPDATE it`, update.rows[0].verdict === 'PRIVILEGE_DENIED',
        update.rows[0].verdict);
  }

  const privilege = await pool.query(
      `SELECT has_table_privilege('anon', 'public.mms_visitor_verifications', 'SELECT') AS a,
              has_table_privilege('authenticated', 'public.mms_visitor_verifications', 'SELECT') AS b`);
  check('the grants say so as well, not just the attempted statements',
      privilege.rows[0].a === false && privilege.rows[0].b === false);

  // …and the connection the routes actually use still reads it, so the proofs above are
  // about a revoked client, not about a table nobody can reach.
  const service = await pool.query(
      'SELECT count(*)::int AS n FROM public.mms_visitor_verifications');
  check('the service connection reads it normally', service.rows[0].n > 0,
      `${service.rows[0].n} rows`);
}

// ---------------------------------------------------------------------------
// Proof 6 — deterministic mutations of the REAL source
// ---------------------------------------------------------------------------

/**
 * Compiles the store with one exact source substitution and returns its class.
 *
 * Throws when the target is absent (a proof that would silently prove nothing) or when
 * the substitution changed nothing.
 *
 * @param {string} from
 * @param {string} to
 * @param {string} label
 * @returns {Function} the mutant class
 */
function loadStoreMutant(from, to, label) {
  const original = fs.readFileSync(STORE_PATH, 'utf8');
  if (SOURCE_SHA_AT_START !== sha256(original)) {
    throw new Error(
        `${label}: visitor_verification_store.js changed on disk during this run — ` +
        'refusing to mutate a source that is not the one that was hashed at startup.',
    );
  }
  if (!original.includes(from)) {
    throw new Error(
        `the mutation target for ${label} was not found in visitor_verification_store.js ` +
        '— this proof would silently prove nothing. Update the exact string.',
    );
  }
  const mutated = original.replace(from, to);
  if (mutated === original) throw new Error(`${label}: mutation produced identical source`);

  const mod = new Module(STORE_PATH, null);
  mod.filename = STORE_PATH;
  mod.paths = Module._nodeModulePaths(path.dirname(STORE_PATH));
  mod._compile(mutated, STORE_PATH);
  return mod.exports.MmsVisitorVerificationStore;
}

async function proveMutations(pool) {
  section('6. Mutation proofs — the guarantees live in the SQL, not in a caller');

  // (a) Without `consumed_at IS NULL` the UPDATE matches a row that is already spent, so
  //     every racing confirmation wins. This is the mutant that would ship a link which
  //     can be used forever — the exact failure single-use exists to prevent.
  const noSingleUse = loadStoreMutant(
      '            AND consumed_at IS NULL\n            AND expires_at > $2',
      '            AND expires_at > $2',
      'consume/single-use',
  );
  const singleUseHash = sha256('mutant-race-token');
  await new MmsVisitorVerificationStore(pool).createRow(row({tokenHash: singleUseHash}));
  const mutantRace = await raceConsume(
      noSingleUse, pool, singleUseHash, 8, new Date());
  check('MUTATION (a): dropping `consumed_at IS NULL` makes 8 confirmations win',
      mutantRace.winners === 8, `winners=${mutantRace.winners}`);
  // The CONTROL: the real class, the same setup, the same eight simultaneous calls. A
  // control that raced a DIFFERENT token would not be a control, so this one is created
  // the same way and raced identically.
  const controlHash = sha256('mutant-race-token-baseline');
  await new MmsVisitorVerificationStore(pool).createRow(row({tokenHash: controlHash}));
  const controlRace = await raceConsume(
      MmsVisitorVerificationStore, pool, controlHash, 8, new Date());
  check('…and the REAL store on the same setup yields exactly 1',
      controlRace.winners === 1,
      `winners=${controlRace.winners} — so the 8 above is the mutation, not the setup`);

  // (b) Without the expiry predicate an expired confirmation confirms. Proven on a row
  //     whose window has closed, against the same real row a real visitor would hold.
  const noExpiry = loadStoreMutant(
      '            AND consumed_at IS NULL\n            AND expires_at > $2',
      '            AND consumed_at IS NULL',
      'consume/expiry',
  );
  const expiryHash = sha256('mutant-expiry-token');
  await new MmsVisitorVerificationStore(pool).createRow(
      row({tokenHash: expiryHash, expiresAt: EXPIRED_AT}));
  check('MUTATION (b): dropping the expiry predicate lets an EXPIRED token confirm',
      (await new noExpiry(pool).consume({tokenHash: expiryHash, now: new Date()})) !== null);

  // (c) Without `consumed_at IS NULL` the supersede rule DELETES a row that already
  //     produced a thread — it would erase the record that proves which thread a
  //     confirmation made, and silently drop the sent-message marker with it.
  const noLivePredicate = loadStoreMutant(
      `          WHERE email = $1
            AND business_id = $2
            AND consumed_at IS NULL`,
      `          WHERE email = $1
            AND business_id = $2`,
      'invalidateLiveFor/live-predicate',
  );
  const consumedParams = insertParams({
    tokenHash: sha256('mutant-supersede-consumed'),
    consumedAt: new Date('2026-09-01T00:00:00.000Z'),
    consumedConversationId: 'cnv_mutant',
  });
  await pool.query(INSERT_SQL, consumedParams.values);
  const mutantRemoved = await new noLivePredicate(pool)
      .invalidateLiveFor({email: EMAIL, businessId: BUSINESS_ID});
  check('MUTATION (c): dropping `consumed_at IS NULL` makes supersede delete a CONSUMED row',
      mutantRemoved >= 1 &&
      (await new MmsVisitorVerificationStore(pool)
          .findByTokenHash(sha256('mutant-supersede-consumed'))) === null,
      `removed=${mutantRemoved} (baseline removes 0 consumed rows — proven in §3)`);

  // NO RESIDUE: every mutation above was compiled in memory. If the file on disk differs
  // from the startup hash, one of them escaped — and every claim in this run would be a
  // claim about code nobody is running.
  const residue = sha256(fs.readFileSync(STORE_PATH, 'utf8'));
  check('no residue: visitor_verification_store.js on disk is untouched',
      residue === SOURCE_SHA_AT_START, `sha256=${residue.slice(0, 16)}…`);
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

async function waitForNoBackends(admin) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const {rows} = await admin.query(
        'SELECT COUNT(*) AS n FROM pg_stat_activity WHERE datname = $1', [PROOF_DB]);
    if (Number(rows[0].n) === 0) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

async function main() {
  refuseNonLocal(ADMIN_URL);

  console.log(`m95 #3010 visitor contact postgres proof`);
  console.log(`  admin      : ${ADMIN_URL}`);
  console.log(`  proof db   : ${PROOF_DB} (created, migrated, dropped)`);
  console.log(`  migration  : ${path.relative(REPO_ROOT, MIGRATION_PATH)}`);
  console.log(`  store sha  : ${SOURCE_SHA_AT_START.slice(0, 16)}…`);

  const admin = new Pool({connectionString: ADMIN_URL, max: 1});
  let pool = null;

  try {
    await admin.query(`DROP DATABASE IF EXISTS ${PROOF_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${PROOF_DB}`);

    const appUrl = new URL(ADMIN_URL);
    appUrl.pathname = `/${PROOF_DB}`;
    // max 12: §4 holds eight connections open at once, and a pool that throttled below
    // that would serialize the race and make the proof vacuous.
    pool = new Pool({connectionString: appUrl.toString(), max: 12});
    // An idle-client error with no listener kills the process; teardown races are
    // expected (see waitForNoBackends) and must not turn a passing run into a failing one.
    pool.on('error', () => {});

    await pool.query(STUBS);
    await pool.query(fs.readFileSync(MIGRATION_PATH, 'utf8'));
    await pool.query(HARNESS_SQL);
    await seedWorld(pool);

    await proveCatalog(pool);
    await proveConstraints(pool);
    await proveStore(pool);
    await proveSingleUse(pool);
    await proveRls(pool);
    await proveMutations(pool);
  } finally {
    if (pool) {
      await pool.end();
      await waitForNoBackends(admin);
    }
    await admin.query(`DROP DATABASE IF EXISTS ${PROOF_DB} WITH (FORCE)`);
    await admin.end();
  }

  console.log(`\n${'='.repeat(76)}`);
  if (failures.length === 0) {
    console.log(`RESULT: GREEN (${passed}/${passed} checks passed)`);
    console.log('='.repeat(76));
    process.exit(0);
  }
  console.log(`RESULT: RED (${passed} passed, ${failures.length} failed)`);
  for (const name of failures) console.log(`  - ${name}`);
  console.log('='.repeat(76));
  process.exit(1);
}

main().catch((error) => {
  // The stack, not just the message: a failing proof is nearly always a harness bug, and
  // the statement it died on is the only way to tell that from a product bug.
  console.error('\nharness error:', error && error.message ? error.message : error);
  if (error && error.stack) console.error(error.stack.split('\n').slice(1, 6).join('\n'));
  process.exit(2);
});
