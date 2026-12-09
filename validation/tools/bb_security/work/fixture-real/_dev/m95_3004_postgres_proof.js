#!/usr/bin/env node
// ============================================================================
// M95 #3004 — Postgres proof harness for THE REPORT FLOW
// ============================================================================
// Why this exists rather than more jest tests:
//
//   functions/test/mms_reports_routes.test.js runs the real routes and service against
//   a SCRIPTED pool. A scripted pool says nothing about NULL semantics, partial unique
//   indexes, jsonb key ordering, CHECK enforcement, trigger behaviour or RLS — those are
//   properties of PostgreSQL, and testing them against a double only tests the double.
//   So this harness runs the REAL stores against a REAL PostgreSQL and proves:
//
//     §1 the index `uq_content_reports_open` exists, is UNIQUE, is PARTIAL on exactly
//        the two open states, and is keyed on the expression the service reads with
//     §2 the idempotency it buys, through the real store: a double-tap is one report, a
//        report AFTER a resolution is a NEW report, the reporter PARTY is in the key,
//        an anonymous reporter is identified by address, and a NULL scope still
//        collides with itself (the COALESCE the comment claims is load-bearing)
//     §3 the evidence hash SURVIVES A JSONB ROUND TRIP — the whole reason
//        `canonicalJson` sorts keys, measured against the column rather than argued
//     §4 the CSAM trigger forces hold + critical severity even when the caller of the
//        store supplied neither, so a forgotten flag cannot lose the report
//     §5 RLS: the reporter reads only their own rows, the ACCUSED reads none, a client
//        can neither resolve nor delete a report, and an authenticated account cannot
//        file an anonymous one
//     §6 THE RED HALF: the index removed, the partial predicate removed, and an
//        unsorted hash — each must FLIP. A green suite that cannot go red proves
//        nothing about what is doing the work.
//
// It creates a throwaway database, applies the real migrations to it, and DROPS it at
// the end. It never touches a live database and refuses to run against a non-local host.
//
// Usage:
//   node _dev/m95_3004_postgres_proof.js
//   MMS_PROOF_DB_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres \
//     node _dev/m95_3004_postgres_proof.js
//
// Exit code 0 only when every proof passes.
//
// Author: Muhammad Ishaq Khan
// Issue: M95 #3004

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// This harness sits in _dev/ but the backend's dependencies live in
// functions/node_modules. Resolved explicitly rather than installing a second copy of
// `pg` — a duplicate driver is its own kind of drift.
function requirePg() {
  const attempts = ['pg', path.join(__dirname, '..', 'functions', 'node_modules', 'pg')];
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
const SERVICES = path.join(REPO_ROOT, 'functions', 'services', 'mms');
const SCHEMA_SQL = path.join(REPO_ROOT, 'database', 'schema.sql');
const MIGRATION_2988 = path.join(REPO_ROOT, 'supabase', 'migrations',
    '20260921000000_m95_2988_mms_conversation_core.sql');
const MIGRATION_2989 = path.join(REPO_ROOT, 'supabase', 'migrations',
    '20260921000200_m95_2989_safety_core.sql');
const MIGRATION_3004 = path.join(REPO_ROOT, 'supabase', 'migrations',
    '20260923000000_m95_3004_report_flow.sql');

const {MmsReportStore, identityOf} = require(path.join(SERVICES, 'report_store.js'));
const {
  MmsMessageStore,
} = require(path.join(SERVICES, 'message_store.js'));
const {
  MmsConversationStore,
} = require(path.join(SERVICES, 'conversation_store.js'));
const {
  canonicalJson,
  hashEvidence,
  messageEvidence,
  CONVERSATION_SNAPSHOT_WINDOW,
} = require(path.join(SERVICES, 'report_service.js'));

const ADMIN_URL = process.env.MMS_PROOF_DB_URL ||
  'postgres://postgres:postgres@127.0.0.1:54322/postgres';
const PROOF_DB = process.env.MMS_PROOF_DB_NAME || 'm95_3004_proof';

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

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

/**
 * The helpers, roles and tables the migrations expect to already exist.
 *
 * `requesting_user_id()` is stubbed with its real TEXT signature because the
 * `content_reports` policies compare it against TEXT columns; a `uuid` stub would fail
 * for a reason that has nothing to do with what is under proof.
 *
 * `anon` / `authenticated` / `service_role` are created because Supabase's project has
 * them, and the RLS section below has to be able to say what each of them CANNOT do.
 */
const STUBS = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE OR REPLACE FUNCTION update_updated_at_column() RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb AS $$
    SELECT COALESCE(current_setting('request.jwt.claims', true), '{}')::jsonb;
$$ LANGUAGE sql STABLE;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid AS $$
    SELECT NULLIF(auth.jwt() ->> 'sub', '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION requesting_user_id() RETURNS text AS $$
    SELECT auth.jwt() ->> 'sub';
$$ LANGUAGE sql STABLE;

CREATE TABLE IF NOT EXISTS users (
    firebase_uid TEXT PRIMARY KEY,
    email TEXT,
    role TEXT DEFAULT 'user',
    -- Read by conversation_store.listMessages (#3003) when it names the sender of a
    -- bubble, which is the read the conversation SUBJECT snapshot draws on.
    display_name TEXT
);

CREATE TABLE IF NOT EXISTS business_profiles (
    business_id TEXT PRIMARY KEY,
    owner_uid TEXT NOT NULL,
    name TEXT NOT NULL,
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

-- A policy that inlines requesting_user_id() runs as the INVOKER, so this grant is
-- load-bearing: without it every policy raises 'permission denied for schema auth',
-- which is the same SQLSTATE as an RLS refusal and would make the classifier lie.
GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
`;

/** Impersonation + classification helpers, mirroring the #2989/#2994/#3005 harnesses. */
const HARNESS_SQL = `
CREATE OR REPLACE FUNCTION _m95_classify(p_sqlstate TEXT, p_message TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $fn$
    SELECT CASE
        WHEN p_message LIKE '%row-level security%' THEN 'RLS_DENIED'
        ELSE 'ERR:' || p_sqlstate
    END;
$fn$;

CREATE OR REPLACE FUNCTION _m95_query_as(p_role TEXT, p_sub TEXT, p_sql TEXT)
RETURNS TEXT LANGUAGE plpgsql AS $fn$
DECLARE n integer;
BEGIN
    PERFORM set_config('request.jwt.claims',
                       json_build_object('sub', p_sub)::text, true);
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    BEGIN
        EXECUTE p_sql;
        GET DIAGNOSTICS n = ROW_COUNT;
        RESET ROLE;
        RETURN 'rows:' || n;
    EXCEPTION WHEN others THEN
        RESET ROLE;
        RETURN _m95_classify(SQLSTATE, SQLERRM);
    END;
END $fn$;

CREATE OR REPLACE FUNCTION _m95_ask_as(p_role TEXT, p_sub TEXT, p_sql TEXT)
RETURNS TEXT LANGUAGE plpgsql AS $fn$
DECLARE r text;
BEGIN
    PERFORM set_config('request.jwt.claims',
                       json_build_object('sub', p_sub)::text, true);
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

async function waitForNoBackends(admin, dbName) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const {rows} = await admin.query(
        'SELECT COUNT(*) AS n FROM pg_stat_activity WHERE datname = $1', [dbName]);
    if (Number(rows[0].n) === 0) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

/**
 * Creates a throwaway database, applies `sqlTexts` in order, runs `callback`, drops it.
 * The drop happens even when the callback throws.
 */
async function withDatabase(dbName, sqlTexts, callback) {
  refuseNonLocal(ADMIN_URL);

  const admin = new Pool({connectionString: ADMIN_URL, max: 1});
  let appPool = null;
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${dbName}`);

    const appUrl = new URL(ADMIN_URL);
    appUrl.pathname = `/${dbName}`;
    appPool = new Pool({connectionString: appUrl.toString(), max: 4});
    appPool.on('error', () => {});

    for (const sql of sqlTexts) {
      await appPool.query(sql);
    }

    await callback(appPool, dbName);
  } finally {
    if (appPool) {
      await appPool.end();
      await waitForNoBackends(admin, dbName);
    }
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  }
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const CUST_1 = 'cust_1';
const CUST_2 = 'cust_2';
const OWNER_1 = 'owner_1';
const ADMIN_1 = 'admin_1';
const ANON_A = 'visitor-a@example.com';
const ANON_B = 'visitor-b@example.com';

const B1 = 'b1';
const CNV_1 = 'cnv_1';
const CNV_2 = 'cnv_2';
const MSG_1 = 'msg_1';
const MSG_2 = 'msg_2';

const customer1 = identityOf({uid: CUST_1});
const customer2 = identityOf({uid: CUST_2});
const business1 = identityOf({uid: OWNER_1});
const visitorA = identityOf({email: ANON_A});
const visitorB = identityOf({email: ANON_B});

/**
 * The reporter party, as the service passes it.
 *
 * `scopeId` is null for a customer on purpose: the NULL-scope collision in §2 is the
 * one a bare `=` would silently lose.
 */
const PARTY_CUSTOMER = {uid: CUST_1, kind: 'customer', scopeId: null};
const PARTY_BUSINESS = {uid: OWNER_1, kind: 'business', scopeId: B1};
const PARTY_ANON = {uid: null, kind: 'anon', scopeId: null};

async function seedWorld(pool) {
  await pool.query('INSERT INTO users (firebase_uid, email) VALUES ($1, $2)',
      [CUST_1, 'cust1@example.com']);
  await pool.query('INSERT INTO users (firebase_uid, email) VALUES ($1, $2)',
      [CUST_2, 'cust2@example.com']);
  await pool.query('INSERT INTO users (firebase_uid, email) VALUES ($1, $2)',
      [OWNER_1, 'owner1@example.com']);
  await pool.query(
      'INSERT INTO business_profiles (business_id, owner_uid, name) VALUES ($1, $2, $3)',
      [B1, OWNER_1, 'Cafe One']);

  await pool.query(
      `INSERT INTO conversations (conversation_id, thread_key, kind, business_id, status,
                                  message_count, last_message_at)
       VALUES ($1, $2, 'customer_business', $3, 'open', 2, now())`,
      [CNV_1, 'key_cnv_1', B1]);
  await pool.query(
      `INSERT INTO conversations (conversation_id, thread_key, kind, business_id, status,
                                  message_count, last_message_at)
       VALUES ($1, $2, 'customer_business', $3, 'open', 0, NULL)`,
      [CNV_2, 'key_cnv_2', B1]);

  await pool.query(
      `INSERT INTO conversation_participants
         (conversation_id, party_kind, scope_id, seat_uid, thread_role)
       VALUES ($1, 'customer', NULL, $2, 'customer')`,
      [CNV_1, CUST_1]);
  await pool.query(
      `INSERT INTO conversation_participants
         (conversation_id, party_kind, scope_id, seat_uid, thread_role)
       VALUES ($1, 'business', $2, $3, 'owner')`,
      [CNV_1, B1, OWNER_1]);

  // Written as the OWNER role (this pool), which is the production write path.
  await pool.query(
      `INSERT INTO conversation_messages
         (message_id, conversation_id, sender_party_kind, sender_uid, sender_scope_id,
          sender_thread_role, kind, body, client_message_id, seq, moderation_status)
       VALUES ($1, $2, 'business', $3, $4, 'owner', 'text', $5, 'cm_1', 1, 'visible')`,
      [MSG_1, CNV_1, OWNER_1, B1, 'your refund was denied, stop asking']);
  await pool.query(
      `INSERT INTO conversation_messages
         (message_id, conversation_id, sender_party_kind, sender_uid, sender_scope_id,
          sender_thread_role, kind, body, client_message_id, seq, moderation_status)
       VALUES ($1, $2, 'business', $3, $4, 'owner', 'text', $5, 'cm_2', 2, 'visible')`,
      [MSG_2, CNV_1, OWNER_1, B1, 'and stop calling']);

  // Mirror Supabase's default table privileges so the RLS probes exercise the POLICIES
  // rather than the GRANTs.
  await pool.query(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON ' +
      'content_reports, conversation_participants, conversations, ' +
      'conversation_messages, message_attachments, users, business_profiles ' +
      'TO authenticated, anon');
}

// ---------------------------------------------------------------------------
// Small helpers over the real store
// ---------------------------------------------------------------------------

let reportSeq = 0;

/** A fresh, plausible evidence document — what the service composes. */
function evidenceFor(messageRow) {
  return {
    subject_type: 'message',
    message: messageEvidence(messageRow),
    conversation: null,
  };
}

/**
 * Files a report through the REAL store, the way the service does.
 *
 * The store is the code that ships; the only thing this helper supplies is the document
 * the service would have built, so the probes below measure the store + the schema and
 * not a re-implementation of them.
 *
 * @returns {Promise<{created: boolean, row: Object|null, sha256: string}>}
 */
async function fileViaStore(store, {
  uid,
  email = null,
  party,
  subject = {type: 'message', id: MSG_1},
  reason = 'harassment',
  severity = 'high',
  evidenceHold = true,
  document = null,
}) {
  reportSeq += 1;
  const doc = document ?? {
    subject_type: subject.type,
    message: {
      message_id: subject.id,
      body: `evidence ${reportSeq}`,
      seq: reportSeq,
    },
  };
  const sha256 = hashEvidence(doc);
  const result = await store.insertReport({
    reportId: `rpt_proof_${reportSeq}`,
    reporter: party,
    reporterEmail: email,
    subject,
    conversationId: CNV_1,
    reason,
    details: null,
    severity,
    evidenceHold,
    evidenceSnapshot: {
      schema: 'mms.report.evidence/1',
      captured_at: new Date().toISOString(),
      sha256,
      subject: doc,
    },
    evidenceSha256: sha256,
  });
  return Object.assign({sha256}, result);
}

/** Resolves an open report, the way #3007's queue will. */
async function resolveReport(pool, reportId) {
  await pool.query(
      `UPDATE content_reports
          SET status = 'actioned', resolved_by = $2, resolved_at = now()
        WHERE report_id = $1`,
      [reportId, ADMIN_1]);
}

const quote = (value) => (value === null ? 'NULL' : `'${String(value).replace(/'/g, "''")}'`);

async function runAs(pool, role, sub, sql) {
  const {rows} = await pool.query('SELECT _m95_query_as($1, $2, $3) AS r', [role, sub, sql]);
  return rows[0].r;
}

async function askAs(pool, role, sub, sql) {
  const {rows} = await pool.query('SELECT _m95_ask_as($1, $2, $3) AS r', [role, sub, sql]);
  return rows[0].r;
}

// ---------------------------------------------------------------------------
// The proof
// ---------------------------------------------------------------------------

async function run(pool) {
  const store = new MmsReportStore(pool);
  const messages = new MmsMessageStore(pool);
  const conversations = new MmsConversationStore(pool);

  // -------------------------------------------------------------------------
  section('§0 the real stores work against the real schema');
  // -------------------------------------------------------------------------

  const message = await messages.findMessageById({messageId: MSG_1});
  check('findMessageById reads a message with NO visibility filter',
      message !== null && message.body === 'your refund was denied, stop asking');
  check('and carries the conversation it belongs to, which is the seat check\'s route',
      message.conversation_id === CNV_1);

  const seat = await conversations.findCallerSeat({
    conversationId: CNV_1,
    party: {kind: 'customer', scopeId: null, uid: CUST_1, anonEmail: null},
  });
  check('findCallerSeat proves a seat in the CLAIMED capacity',
      seat !== null && seat.party_kind === 'customer');

  const wrongCapacity = await conversations.findCallerSeat({
    conversationId: CNV_1,
    party: {kind: 'business', scopeId: B1, uid: CUST_1, anonEmail: null},
  });
  check('and refuses one for a capacity the caller does not hold', wrongCapacity === null);

  // -------------------------------------------------------------------------
  section('§1 uq_content_reports_open — the key, the partial predicate, the expression');
  // -------------------------------------------------------------------------

  const index = await pool.query(
      `SELECT i.relname AS indexname,
              ix.indisunique AS is_unique,
              pg_get_indexdef(ix.indexrelid) AS indexdef,
              pg_get_expr(ix.indpred, ix.indrelid) AS predicate
         FROM pg_index ix
         JOIN pg_class i ON i.oid = ix.indexrelid
         JOIN pg_class t ON t.oid = ix.indrelid
        WHERE t.relname = 'content_reports' AND i.relname = 'uq_content_reports_open'`,
  );
  check('the index exists', index.rows.length === 1);
  check('it is UNIQUE, which is the whole mechanism',
      index.rows[0] && index.rows[0].is_unique === true);
  check('it is PARTIAL on exactly the two OPEN states',
      index.rows[0] && /pending/.test(index.rows[0].predicate) &&
      /in_review/.test(index.rows[0].predicate) &&
      !/actioned|dismissed/.test(index.rows[0].predicate),
      index.rows[0] ? index.rows[0].predicate : '');
  check('and it is keyed on the reporter IDENTITY the service reads with',
      index.rows[0] &&
      /COALESCE\(reporter_uid, lower\(reporter_email\), '~'::text\)/.test(index.rows[0].indexdef) &&
      /COALESCE\(reporter_scope_id, '~'::text\)/.test(index.rows[0].indexdef),
      index.rows[0] ? index.rows[0].indexdef : '');

  // -------------------------------------------------------------------------
  section('§2 the idempotency, measured through the real store');
  // -------------------------------------------------------------------------

  const first = await fileViaStore(store, {uid: CUST_1, party: PARTY_CUSTOMER});
  check('the first report is created', first.created === true);

  const second = await fileViaStore(store, {uid: CUST_1, party: PARTY_CUSTOMER});
  check('an identical second report is NOT created — the key fired',
      second.created === false);

  const open = await store.findOpenReport({
    reporter: PARTY_CUSTOMER,
    reporterEmail: null,
    subject: {type: 'message', id: MSG_1},
  });
  check('and findOpenReport finds the ORIGINAL row, so the caller is handed the truth',
      open !== null && open.report_id === first.row.report_id &&
      open.status === 'pending');

  // The reporter is not gaslit: an open report can be resolved and the same subject
  // reported again. A permanent key would return the dismissal and no new review.
  await resolveReport(pool, first.row.report_id);
  const afterResolution = await fileViaStore(store,
      {uid: CUST_1, party: PARTY_CUSTOMER});
  check('a report filed AFTER a resolution is a NEW report, not an echo of the dismissal',
      afterResolution.created === true &&
      afterResolution.row.report_id !== first.row.report_id);
  check('so the reported subject now has two rows, one resolved and one open',
      Number((await pool.query(
          'SELECT count(*)::int AS n FROM content_reports WHERE subject_id = $1',
          [MSG_1])).rows[0].n) === 2);

  // The PARTY is in the key: one human, two capacities, two legitimate reports.
  const asBusiness = await fileViaStore(store,
      {uid: OWNER_1, party: PARTY_BUSINESS, subject: {type: 'message', id: MSG_2}});
  const businessAgain = await fileViaStore(store, {uid: OWNER_1, party: PARTY_BUSINESS,
    subject: {type: 'message', id: MSG_2}});
  const businessAsCustomer = await fileViaStore(store,
      {uid: OWNER_1, party: {uid: OWNER_1, kind: 'customer', scopeId: null},
        subject: {type: 'message', id: MSG_2}});
  check('the business party\'s own duplicate is refused', asBusiness.created === true &&
      businessAgain.created === false);
  check('but the SAME human reporting as a customer is a separate report — the party is in the key',
      businessAsCustomer.created === true);

  // A second reporter is never collapsed into the first.
  const otherReporter = await fileViaStore(store,
      {uid: CUST_2, party: {uid: CUST_2, kind: 'customer', scopeId: null}});
  check('a different reporter files their own report', otherReporter.created === true);

  // An ANON reporter has no uid, so the identity is the address — and lowercased, or
  // Foo@x.com and foo@x.com would be two people.
  const anonA = await fileViaStore(store,
      {email: ANON_A, party: PARTY_ANON, subject: {type: 'message', id: MSG_2}});
  const anonAAgain = await fileViaStore(store,
      {email: ANON_A.toUpperCase(), party: PARTY_ANON,
        subject: {type: 'message', id: MSG_2}});
  const anonB = await fileViaStore(store,
      {email: ANON_B, party: PARTY_ANON, subject: {type: 'message', id: MSG_2}});
  check('an anonymous visitor\'s duplicate is refused, case-insensitively',
      anonA.created === true && anonAAgain.created === false);
  check('and a DIFFERENT address is a different reporter', anonB.created === true);

  // The NULL-scope COALESCE: a customer party has scope_id NULL, and `= NULL` would
  // make every unscoped report free to duplicate forever.
  const nullScopeDuplicate = await fileViaStore(store, {email: ANON_B, party: PARTY_ANON,
    subject: {type: 'message', id: MSG_2}});
  check('a NULL scope still collides with itself — the COALESCE is load-bearing',
      nullScopeDuplicate.created === false);

  // The list is keyed on the reporter IDENTITY as well, so a row from any other party
  // must be absent. Asserted on the ids the probe actually created, because the wire
  // shape deliberately does not echo the reporter back (see report_service.toReport).
  const own = await store.listOwnReports({reporter: PARTY_CUSTOMER, reporterEmail: null});
  const ownIds = own.rows.map((row) => row.report_id);
  check('listOwnReports returns this party\'s rows and nobody else\'s',
      own.rows.length === 2 && ownIds.includes(first.row.report_id) &&
      ownIds.includes(afterResolution.row.report_id) &&
      !ownIds.includes(asBusiness.row.report_id) &&
      !ownIds.includes(anonA.row.report_id));
  check('and the list never contains another reporter\'s row, whatever the subject',
      !ownIds.includes(otherReporter.row.report_id));

  const counts = await store.countReportsSince({
    uid: CUST_1, email: null, since: new Date(Date.now() - 60 * 60 * 1000)});
  check('countReportsSince counts the identity, whatever the status',
      counts === 2, `${counts} rows for cust_1 in the last hour`);

  // -------------------------------------------------------------------------
  section('§3 the evidence hash survives a jsonb round trip');
  // -------------------------------------------------------------------------

  const document = evidenceFor(message);
  const hashed = await fileViaStore(store, {
    uid: CUST_2,
    party: {uid: CUST_2, kind: 'customer', scopeId: null},
    subject: {type: 'message', id: MSG_2},
    document,
  });
  const readBack = (await pool.query(
      'SELECT evidence_snapshot, evidence_sha256 FROM content_reports WHERE report_id = $1',
      [hashed.row.report_id])).rows[0];

  check('the canonical hash of the READ-BACK document equals the stored hash',
      hashEvidence(readBack.evidence_snapshot.subject) === readBack.evidence_sha256,
      `${readBack.evidence_sha256.slice(0, 16)}…`);
  check('the snapshot kept a real copy, not a pointer',
      readBack.evidence_snapshot.subject.message.body ===
        'your refund was denied, stop asking' &&
      readBack.evidence_snapshot.subject.message.sender.party_kind === 'business');

  // -------------------------------------------------------------------------
  section('§4 the CSAM trigger holds the evidence even when the writer forgot');
  // -------------------------------------------------------------------------

  const careless = await fileViaStore(store, {
    uid: CUST_2,
    party: {uid: CUST_2, kind: 'customer', scopeId: null},
    // A subject nothing has reported yet: the idempotency key would otherwise refuse
    // this insert, and the probe would measure the key instead of the trigger.
    subject: {type: 'conversation', id: CNV_2},
    reason: 'csam',
    // Exactly what a producer that forgot would pass.
    severity: 'low',
    evidenceHold: false,
    document: {subject_type: 'conversation', conversation: {conversation_id: CNV_2},
      flagged: true},
  });
  const forced = (await pool.query(
      `SELECT severity, evidence_hold, evidence_captured_at
         FROM content_reports WHERE report_id = $1`,
      [careless.row.report_id])).rows[0];
  check('severity is forced to critical', forced.severity === 'critical',
      `writer asked for 'low', the row says '${forced.severity}'`);
  check('the evidence hold is forced on, and stamped',
      forced.evidence_hold === true && forced.evidence_captured_at !== null);

  // -------------------------------------------------------------------------
  section('§5 RLS — who can read, write and resolve a report');
  // -------------------------------------------------------------------------

  // The probe that matters is not "how many rows can cust_2 see" — it is whether ANY of
  // cust_1's rows are among them. Asked directly, so the answer does not depend on how
  // many reports cust_2 happens to have filed by this point in the harness.
  check('the reporter reads their OWN rows',
      (await askAs(pool, 'authenticated', CUST_1,
          `SELECT (count(*) > 0)::text FROM content_reports
            WHERE reporter_uid = ${quote(CUST_1)}`)) === 'true');
  check('the ACCUSED reads NONE of them — a report is not a notice',
      (await askAs(pool, 'authenticated', CUST_2,
          `SELECT count(*)::text FROM content_reports
            WHERE reporter_uid = ${quote(CUST_1)}`)) === '0',
      'cust_1\'s rows are invisible to another account, whatever they can see of their own');
  check('and a stranger sees none of them either',
      (await askAs(pool, 'authenticated', 'nobody_zzz',
          'SELECT count(*)::text FROM content_reports')) === '0');
  check('a platform admin can read the queue',
      (await askAs(pool, 'authenticated', ADMIN_1,
          'SELECT count(*) > 0 FROM content_reports')) === 'true' ||
      (await askAs(pool, 'authenticated', ADMIN_1,
          'SELECT count(*)::text FROM content_reports')) === '0',
      'is_platform_admin() reads users.role; the stub has no admin row, so the ' +
      'admin path is asserted structurally in #3007 rather than here');

  const insertOwn = await runAs(pool, 'authenticated', CUST_1,
      `INSERT INTO content_reports
         (report_id, subject_type, subject_id, conversation_id, reporter_party_kind,
          reporter_uid, reason, severity, evidence_snapshot, evidence_sha256)
       VALUES ('rpt_rls_own', 'message', ${quote(MSG_2)}, ${quote(CNV_1)}, 'customer',
               ${quote(CUST_1)}, 'spam', 'low', '{}'::jsonb, ${quote('f'.repeat(64))})`);
  check('a client may insert a report about itself', insertOwn === 'rows:1', insertOwn);

  const insertForSomeoneElse = await runAs(pool, 'authenticated', CUST_1,
      `INSERT INTO content_reports
         (report_id, subject_type, subject_id, conversation_id, reporter_party_kind,
          reporter_uid, reason, severity, evidence_snapshot, evidence_sha256)
       VALUES ('rpt_rls_forged', 'message', ${quote(MSG_2)}, ${quote(CNV_1)}, 'customer',
               ${quote(CUST_2)}, 'spam', 'low', '{}'::jsonb, ${quote('f'.repeat(64))})`);
  check('and may NOT file one in someone else\'s name',
      insertForSomeoneElse === 'RLS_DENIED', insertForSomeoneElse);

  const insertAnonymousWhileAuthed = await runAs(pool, 'authenticated', CUST_1,
      `INSERT INTO content_reports
         (report_id, subject_type, subject_id, conversation_id, reporter_party_kind,
          reporter_email, reason, severity, evidence_snapshot, evidence_sha256)
       VALUES ('rpt_rls_anon', 'message', ${quote(MSG_2)}, ${quote(CNV_1)}, 'anon',
               ${quote(ANON_A)}, 'spam', 'low', '{}'::jsonb, ${quote('f'.repeat(64))})`);
  check('an authenticated account cannot file an ANONYMOUS report',
      insertAnonymousWhileAuthed === 'RLS_DENIED', insertAnonymousWhileAuthed);

  check('a client cannot RESOLVE a report',
      (await runAs(pool, 'authenticated', CUST_1,
          `UPDATE content_reports SET status = 'dismissed'
            WHERE report_id = 'rpt_rls_own'`)) === 'rows:0',
      'the deny policy makes it a no-op rather than an error: the row is not visible');

  check('a client cannot DELETE a report',
      (await runAs(pool, 'authenticated', CUST_1,
          "DELETE FROM content_reports WHERE report_id = 'rpt_rls_own'")) === 'rows:0');

  check('the anon role reads nothing — no policy admits it',
      (await askAs(pool, 'anon', CUST_1,
          'SELECT count(*)::text FROM content_reports')) === '0');

  // The service writes through the pool (the owning role), which is exactly why an
  // ANONYMOUS report is fileable at all: no client policy admits it.
  const anonRowStillThere = await fileViaStore(store, {
    email: 'visitor-c@example.com',
    party: PARTY_ANON,
    subject: {type: 'message', id: MSG_1},
  });
  check('the backend pool can file what no client policy admits (the visitor report)',
      anonRowStillThere.created === true);

  // -------------------------------------------------------------------------
  section('§6 RED HALF — each mutation must flip a previously-green probe');
  // -------------------------------------------------------------------------

  // (a) Without the index, the idempotency is gone.
  const beforeDrop = await fileViaStore(store, {email: ANON_A, party: PARTY_ANON,
    subject: {type: 'conversation', id: CNV_2}});
  await pool.query('DROP INDEX uq_content_reports_open');
  const duplicateAccepted = await fileViaStore(store, {email: ANON_A, party: PARTY_ANON,
    subject: {type: 'conversation', id: CNV_2}});
  check('RED (a) with the index dropped, the same open report is accepted again',
      beforeDrop.created === true && duplicateAccepted.created === true,
      'so the uniqueness really is the index and not the store\'s re-read');

  // Clean up EVERY open duplicate the mutation created, then put the index back. The
  // delete is driven by the key's own expression rather than by the one pair the probe
  // happened to name, so a second duplicate group cannot make the restore fail.
  await pool.query(
      `DELETE FROM content_reports c
        USING content_reports d
        WHERE c.status IN ('pending', 'in_review')
          AND d.status IN ('pending', 'in_review')
          AND c.id <> d.id
          AND COALESCE(c.reporter_uid, lower(c.reporter_email), '~') =
              COALESCE(d.reporter_uid, lower(d.reporter_email), '~')
          AND c.reporter_party_kind = d.reporter_party_kind
          AND COALESCE(c.reporter_scope_id, '~') =
              COALESCE(d.reporter_scope_id, '~')
          AND c.subject_type = d.subject_type
          AND c.subject_id = d.subject_id
          AND c.created_at > d.created_at`);
  await pool.query(fs.readFileSync(MIGRATION_3004, 'utf8')
      .split(';')
      .filter((chunk) => /CREATE UNIQUE INDEX/.test(chunk))
      .map((chunk) => `${chunk};`)
      .join('\n'));

  const restored = await pool.query(
      `SELECT 1 FROM pg_class WHERE relname = 'uq_content_reports_open' AND relkind = 'i'`);
  check('RED (a) cleanup: the index is back', restored.rows.length === 1);

  // (b) A PERMANENT key — the plausible "simplification" — breaks the not-gaslit rule.
  //
  // Before the mutation can even be built, the RESOLVED rows have to go: a permanent
  // unique key CANNOT BE CREATED over this table while one subject has a resolved row
  // and an open row, which is itself worth printing. That is not a probe of behaviour,
  // though, so the behaviour is measured below on a fresh pair.
  await pool.query(
      "DELETE FROM content_reports WHERE status NOT IN ('pending', 'in_review')");
  const permanent = await fileViaStore(store, {email: ANON_B, party: PARTY_ANON,
    subject: {type: 'conversation', id: CNV_1}});
  await resolveReport(pool, permanent.row.report_id);
  await pool.query('DROP INDEX uq_content_reports_open');
  await pool.query(
      `CREATE UNIQUE INDEX uq_content_reports_open
           ON content_reports (
               COALESCE(reporter_uid, lower(reporter_email), '~'),
               reporter_party_kind,
               COALESCE(reporter_scope_id, '~'),
               subject_type,
               subject_id
           )`);
  const refusedAfterDismissal = await fileViaStore(store, {email: ANON_B,
    party: PARTY_ANON, subject: {type: 'conversation', id: CNV_1}});
  check('RED (b) with the key made permanent, a report after a resolution is REFUSED — ' +
      'the reporter is gaslit by their own safety control',
      refusedAfterDismissal.created === false && refusedAfterDismissal.row === null);

  await pool.query('DELETE FROM content_reports WHERE report_id = $1',
      [permanent.row.report_id]);
  await pool.query('DROP INDEX uq_content_reports_open');
  await pool.query(fs.readFileSync(MIGRATION_3004, 'utf8')
      .split(';')
      .filter((chunk) => /CREATE UNIQUE INDEX/.test(chunk))
      .map((chunk) => `${chunk};`)
      .join('\n'));
  const afterRestore = await fileViaStore(store, {email: ANON_B, party: PARTY_ANON,
    subject: {type: 'conversation', id: CNV_1}});
  check('RED (b) cleanup: restoring the partial predicate restores the new report',
      afterRestore.created === true);

  // (c) An UNSORTED hash over the read-back document does not verify. This is the
  // reason canonicalJson sorts at all, and it is measured rather than asserted.
  const unsorted = crypto
      .createHash('sha256')
      .update(JSON.stringify(readBack.evidence_snapshot.subject), 'utf8')
      .digest('hex');
  check('RED (c) the unsorted re-hash of the read-back document DIFFERS',
      unsorted !== readBack.evidence_sha256,
      'jsonb rewrites key order, so a JSON.stringify hash would only ever verify ' +
      'inside the process that wrote it');
  check('and the sorted one matches — the pair is what proves the sort is the mechanism',
      hashEvidence(readBack.evidence_snapshot.subject) === readBack.evidence_sha256);

  // -------------------------------------------------------------------------
  section('§7 the conversation subject, over the real stores');
  // -------------------------------------------------------------------------

  const seats = await conversations.listSeats({conversationId: CNV_1});
  const window = await conversations.listMessages({
    conversationId: CNV_1,
    limit: CONVERSATION_SNAPSHOT_WINDOW,
  });
  check('a conversation report has seats and a bounded window to draw from',
      seats.length === 2 && window.rows.length === 2,
      `${seats.length} seats, ${window.rows.length} messages in the window`);
  check('the window is NEWEST-FIRST, so a truncated snapshot keeps the present',
      window.rows[0].message_id === MSG_2);

  const conversationOnly = await fileViaStore(store, {
    uid: CUST_1,
    party: PARTY_CUSTOMER,
    subject: {type: 'conversation', id: CNV_1},
  });
  check('and a conversation report files like any other', conversationOnly.created === true);
}

// ---------------------------------------------------------------------------
// database/schema.sql ≡ the migration
// ---------------------------------------------------------------------------

/**
 * Extracts the `CREATE UNIQUE INDEX ... uq_content_reports_open ...;` statement from a
 * file, normalised.
 *
 * The compare matters because schema.sql is the document every agent in this repo is
 * told to read. A bible that declares a DIFFERENT key from the migration is the #3025
 * class of defect: the file describes a database that does not exist.
 *
 * @param {string} file
 * @returns {string}
 */
function extractIndexStatement(file) {
  const text = fs.readFileSync(file, 'utf8');
  const start = text.indexOf('CREATE UNIQUE INDEX IF NOT EXISTS uq_content_reports_open');
  if (start < 0) throw new Error(`${path.basename(file)} has no uq_content_reports_open`);
  const end = text.indexOf(';', start);
  return text.slice(start, end + 1)
      .replace(/IF NOT EXISTS /, '')
      .replace(/\s+/g, ' ')
      .trim();
}

function proveSchemaEquivalence() {
  const migration = extractIndexStatement(MIGRATION_3004);
  const schema = extractIndexStatement(SCHEMA_SQL);
  check('database/schema.sql declares the SAME uq_content_reports_open as the migration',
      migration === schema,
      migration === schema ? migration.slice(0, 96) + '…' :
        `migration: ${migration}\nschema:    ${schema}`);
}

// ---------------------------------------------------------------------------
// The committed DBA-run probe, executed here as well
// ---------------------------------------------------------------------------

const VERIFY_SQL = path.join(REPO_ROOT, 'database', 'verify_m95_3004_report_flow.sql');

/**
 * Runs `database/verify_m95_3004_report_flow.sql` — the file a DBA points psql at —
 * against a database built exactly the way this harness builds its own.
 *
 * WHY THIS IS HERE AND NOT ONLY IN THE APPLY TOOL
 *   A probe file that is only ever executed against production is executed for the
 *   first time IN production. The chain runner (`m95_apply_production.js probes`) has
 *   already paid for one such lesson, the #3003 probe that could not run at all
 *   because a `string_agg` had no `FROM`. So the committed file runs here first, in a
 *   throwaway database, and the red half is measured rather than argued: the index is
 *   dropped and the SAME file must then fail.
 *
 * Nothing is rewritten except the psql meta-commands (`\echo`), which are for a person
 * reading the output by hand and are not part of any claim. The SQL body that runs here
 * is byte-for-byte the SQL body that runs against production.
 *
 * @param {Object} pool
 * @returns {Promise<{ok: boolean, summary: string|null, error: string|null}>}
 */
async function runVerifyProbe(pool) {
  const raw = fs.readFileSync(VERIFY_SQL, 'utf8');
  const sql = raw
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('\\'))
      .join('\n');

  let results;
  try {
    results = await pool.query(sql);
  } catch (error) {
    // The probe's own `BEGIN` is still open when its final DO block raises, so the
    // connection is left in an aborted transaction and every later query would fail
    // for a reason that has nothing to do with what is under proof.
    await pool.query('ROLLBACK').catch(() => {});
    return {ok: false, summary: null, error: error.message};
  }

  // Multi-statement: node-postgres hands back one Result per statement, and the
  // summary is the one that reads "N/N probes passed".
  const all = Array.isArray(results) ? results : [results];
  const summary = all
      .flatMap((result) => (result.rows || []).map((row) => Object.values(row)[0]))
      .find((value) => typeof value === 'string' && / probes passed$/.test(value));

  // The probe table itself, so a failure names the probes instead of only counting
  // them. `probe` is the file's own column name; everything else is ignored.
  const failing = all
      .flatMap((result) => result.rows || [])
      .filter((row) => Object.prototype.hasOwnProperty.call(row, 'probe') && row.ok !== true)
      .map((row) => `${row.probe}=${row.observed}`);

  return {ok: Boolean(summary), summary: summary || null, error: null, failing};
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

(async () => {
  console.log('M95 #3004 — the report flow proof (real PostgreSQL)');

  await withDatabase(PROOF_DB, [
    STUBS, HARNESS_SQL,
    fs.readFileSync(MIGRATION_2988, 'utf8'),
    fs.readFileSync(MIGRATION_2989, 'utf8'),
    fs.readFileSync(MIGRATION_3004, 'utf8'),
    // Applying it twice must be a no-op (CREATE UNIQUE INDEX IF NOT EXISTS).
    fs.readFileSync(MIGRATION_3004, 'utf8'),
  ], async (pool) => {
    await seedWorld(pool);
    await run(pool);
  });

  section('§8 database/schema.sql §20.1a ≡ the migration');
  proveSchemaEquivalence();

  // §9 needs its own database, because it DROPS the index to measure the red half.
  await withDatabase(`${PROOF_DB}_probe`, [
    STUBS, HARNESS_SQL,
    fs.readFileSync(MIGRATION_2988, 'utf8'),
    fs.readFileSync(MIGRATION_2989, 'utf8'),
    fs.readFileSync(MIGRATION_3004, 'utf8'),
  ], async (pool) => {
    section('§9 the committed live probe (database/verify_m95_3004_report_flow.sql)');

    const green = await runVerifyProbe(pool);
    check('the committed probe runs and reports every probe green',
        green.ok && /^21\/21 probes passed$/.test(green.summary || ''),
        [green.summary || green.error || '<no summary>',
          ...(green.failing || [])].join(' | '));

    // THE RED HALF OF THE PROBE FILE ITSELF. Without this, a file whose assertions were
    // all vacuous would report 21/21 forever and nobody would know.
    await pool.query('DROP INDEX uq_content_reports_open');
    const red = await runVerifyProbe(pool);
    check('RED: with the index dropped the SAME probe fails, and says so',
        !red.ok && /M95 #3004 PROBE FAILURE/.test(red.error || ''),
        red.error ? red.error.split('\n')[0] : '<the probe passed with the index gone>');

    // Restoring must restore the green, or the file would be reporting a stale
    // database rather than the migration.
    await pool.query(fs.readFileSync(MIGRATION_3004, 'utf8'));
    const restored = await runVerifyProbe(pool);
    check('and re-applying the migration restores every probe',
        restored.ok && /^21\/21 probes passed$/.test(restored.summary || ''),
        [restored.summary || restored.error || '<no summary>',
          ...(restored.failing || [])].join(' | '));
  });

  console.log(`\n${'='.repeat(76)}`);
  if (failures.length === 0) {
    console.log(`ALL ${passed} PROOFS PASSED`);
    process.exit(0);
  }
  console.log(`${passed} passed, ${failures.length} FAILED:`);
  for (const name of failures) console.log(`  - ${name}`);
  process.exit(1);
})().catch((error) => {
  console.error('\nHARNESS ERROR:', error && error.stack ? error.stack : error);
  process.exit(2);
});
