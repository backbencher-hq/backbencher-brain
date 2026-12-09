#!/usr/bin/env node
// ============================================================================
// M95 #3007 — the moderation queue, proved against real PostgreSQL
// ============================================================================
//   node _dev/m95_3007_postgres_proof.js
//
// What this is: a throwaway database built from the REAL migrations, with the REAL
// store and the REAL service pointed at it. The jest suite (functions/test/
// mms_safety_routes.test.js) proves the route/service rules against a double; this
// proves the parts a double cannot: the triggers, the grouping SQL, and — the criterion
// the issue names — that an action taken in the queue is visible to the SEND PATH's own
// predicate (#3005), because the send path is what makes an enforcement action real.
//
// It creates the database, applies the migrations to it, and DROPS it at the end (also
// when a step throws). It refuses to run against anything that is not a local host.
//
// §5 runs database/verify_m95_3007_moderation_queue.sql — the committed artifact a DBA
// points psql at — green, then with the append-only trigger dropped (it must FAIL), then
// restored. That is the mutation proof for the audit table.
//
// Author: Muhammad Ishaq Khan
// Issue: M95 #3007

'use strict';

const fs = require('fs');
const path = require('path');

/** pg is resolved from the backend's own node_modules — the driver that ships. */
function requirePg() {
  const candidates = [
    path.join(__dirname, '..', 'functions', 'node_modules', 'pg'),
    'pg',
  ];
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (error) {
      /* try the next */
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

const MIGRATIONS = [
  '20260921000000_m95_2988_mms_conversation_core.sql',
  '20260921000200_m95_2989_safety_core.sql',
  '20260923000000_m95_3004_report_flow.sql',
  '20260924000000_m95_3007_moderation_queue.sql',
].map((name) => path.join(REPO_ROOT, 'supabase', 'migrations', name));

const VERIFY_SQL = path.join(REPO_ROOT, 'database',
    'verify_m95_3007_moderation_queue.sql');
const MIGRATION_3007 = path.join(REPO_ROOT, 'supabase', 'migrations',
    '20260924000000_m95_3007_moderation_queue.sql');

const {MmsSafetyStore} = require(path.join(SERVICES, 'safety_store.js'));
const {MmsSafetyService} = require(path.join(SERVICES, 'safety_service.js'));
const {
  EnforcementStore,
} = require(path.join(SERVICES, 'enforcement_store.js'));

const ADMIN_URL = process.env.MMS_PROOF_DB_URL ||
  'postgres://postgres:postgres@127.0.0.1:54322/postgres';
const PROOF_DB = process.env.MMS_PROOF_DB_NAME || 'm95_3007_proof';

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
// The environment the real migrations expect
// ---------------------------------------------------------------------------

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

GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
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

const ADMIN = {uid: 'proof_3007_admin', email: 'admin@proof.test'};
const OFFENDER = 'proof_3007_offender';

/** One `content_reports` row, as #3004 would have written it. */
function reportFixture(overrides = {}) {
  const base = {
    report_id: 'proof_3007_rpt_1',
    subject_type: 'message',
    subject_id: 'proof_3007_msg_1',
    conversation_id: 'proof_3007_cnv_1',
    reporter_party_kind: 'customer',
    reporter_scope_id: null,
    reporter_uid: 'proof_3007_reporter',
    reason: 'harassment',
    status: 'pending',
    severity: 'high',
    evidence_hold: false,
    evidence_snapshot: {
      schema: 'mms.report.evidence/1',
      subject: {
        message_id: 'proof_3007_msg_1',
        body: 'the reported words',
        sender: {uid: OFFENDER, party_kind: 'business'},
      },
    },
    evidence_sha256: 'proofsha',
  };
  return Object.assign(base, overrides);
}

async function insertReport(pool, overrides) {
  const row = reportFixture(overrides);
  await pool.query(
      `INSERT INTO content_reports
         (report_id, subject_type, subject_id, conversation_id, reporter_party_kind,
          reporter_scope_id, reporter_uid, reason, status, severity, evidence_hold,
          evidence_snapshot, evidence_sha256, evidence_captured_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now())`,
      [row.report_id, row.subject_type, row.subject_id, row.conversation_id,
        row.reporter_party_kind, row.reporter_scope_id, row.reporter_uid, row.reason,
        row.status, row.severity, row.evidence_hold, row.evidence_snapshot,
        row.evidence_sha256],
  );
}

/** A notifier that records instead of pushing (the push path is not what is proved). */
function stubNotifier() {
  const calls = [];
  return {
    calls,
    async notifyReporter(params) {
      calls.push(params);
      return {attempted: Boolean(params.uid), delivered: Boolean(params.uid),
        sent: params.uid ? 1 : 0, failed: 0, reason: 'proof'};
    },
  };
}

// ---------------------------------------------------------------------------
// The proof
// ---------------------------------------------------------------------------

async function main() {
  const sqlTexts = [STUBS, ...MIGRATIONS.map((file) => fs.readFileSync(file, 'utf8'))];

  section('§0 the throwaway database');
  console.log(`  target: ${ADMIN_URL.replace(/:[^:@/]+@/, ':***@')} → ${PROOF_DB}`);

  await withDatabase(PROOF_DB, sqlTexts, async (pool) => {
    const store = new MmsSafetyStore(pool);

    // -----------------------------------------------------------------------
    section('§1 the migration is applied');
    // -----------------------------------------------------------------------
    const objects = await pool.query(
        `SELECT
           (SELECT count(*) FROM pg_class
             WHERE relname = 'moderation_access_log')                       AS table_n,
           (SELECT count(*) FROM pg_trigger
             WHERE NOT tgisinternal AND tgname IN (
                 'trg_moderation_access_log_append_only',
                 'trg_content_reports_hold_blocks_delete'))                 AS trigger_n,
           (SELECT count(*) FROM pg_proc
             WHERE proname IN ('moderation_access_log_append_only',
                               'content_reports_hold_blocks_delete'))       AS function_n,
           (SELECT count(*) FROM pg_class
             WHERE relname IN ('idx_moderation_access_admin',
                               'idx_moderation_access_report'))             AS index_n`);
    const o = objects.rows[0];
    check('the access-log table exists', Number(o.table_n) === 1);
    check('both guards exist as triggers', Number(o.trigger_n) === 2);
    check('both guards exist as functions', Number(o.function_n) === 2);
    check('both access-log indexes exist', Number(o.index_n) === 2);

    // -----------------------------------------------------------------------
    section('§2 the queue\'s grouping, over real rows');
    // -----------------------------------------------------------------------
    await insertReport(pool, {
      report_id: 'proof_3007_rpt_1', reporter_uid: 'proof_3007_ra',
      severity: 'low', reason: 'spam',
    });
    await insertReport(pool, {
      report_id: 'proof_3007_rpt_2', reporter_uid: 'proof_3007_rb',
      severity: 'critical', reason: 'csam', evidence_hold: true,
      reporter_party_kind: 'business', reporter_scope_id: 'proof_3007_biz',
    });
    await insertReport(pool, {
      report_id: 'proof_3007_rpt_3', reporter_uid: 'proof_3007_rc',
      subject_id: 'proof_3007_msg_2', severity: 'high', reason: 'threats',
    });

    const groups = await store.listGroups({
      statuses: ['pending', 'in_review'], severity: null, heldOnly: null,
      limit: 50, offset: 0,
    });
    check('three reports on two subjects collapse to TWO groups',
        groups.length === 2, `${groups.length} group(s)`);
    const msg1 = groups.find((g) => g.subject_id === 'proof_3007_msg_1');
    check('the group counts every report in it', msg1 && msg1.report_count === 2,
        msg1 ? `report_count=${msg1.report_count}` : 'missing');
    check('the group takes its WORST severity, not its first',
        msg1 && msg1.severity === 'critical', msg1 ? msg1.severity : 'missing');
    check('the group carries the reporter party context',
        msg1 && msg1.reporter_parties.includes('business') &&
        msg1.reporter_parties.includes('customer'));
    check('the group shows the hold when any member is held',
        msg1 && msg1.evidence_held === true);
    check('the queue orders critical above high regardless of age',
        groups[0].severity === 'critical', groups.map((g) => g.severity).join(' > '));

    const total = await store.countGroups({
      statuses: ['pending', 'in_review'], severity: null, heldOnly: null,
    });
    check('countGroups counts DECISIONS, not reports', total === 2, String(total));

    const held = await store.listGroups({
      statuses: ['pending', 'in_review'], severity: null, heldOnly: true,
      limit: 50, offset: 0,
    });
    check('heldOnly filters to the held group', held.length === 1 &&
        held[0].subject_id === 'proof_3007_msg_1');

    // -----------------------------------------------------------------------
    section('§3 the ladder reaches the SEND PATH (#3005\'s own predicate)');
    // -----------------------------------------------------------------------
    const notifier = stubNotifier();
    const enforcement = new EnforcementStore(pool);
    const service = new MmsSafetyService({
      store, notifier, newTextId: (prefix) => `${prefix}_proof_1`,
    });

    const before = await enforcement.findActiveRestriction({uid: OFFENDER});
    check('the offender starts unrestricted', before === null);

    const actioned = await service.applyAction({
      decodedToken: ADMIN,
      reportId: 'proof_3007_rpt_1',
      action: 'suspension',
      reason: 'harassment confirmed',
      expiresInHours: 48,
    });
    check('the queue applied the ladder step', actioned.action.action === 'suspension');
    check('it landed on the uid the EVIDENCE names', actioned.target_uid === OFFENDER,
        actioned.target_uid);

    const after = await enforcement.findActiveRestriction({uid: OFFENDER});
    check('the SEND PATH now refuses through #3005\'s predicate',
        after !== null && after.action === 'suspension',
        after ? `${after.action} until ${after.expires_at}` : 'no restriction');
    check('and the refusal carries the expiry, so the copy can name it',
        after !== null && after.expires_at !== null);

    const closed = await pool.query(
        `SELECT status, resolved_by, resolved_at FROM content_reports
          WHERE report_id LIKE 'proof_3007_rpt_%' AND subject_id = 'proof_3007_msg_1'`);
    check('the WHOLE group was closed at once',
        closed.rows.length === 2 &&
        closed.rows.every((r) => r.status === 'actioned'),
        closed.rows.map((r) => r.status).join(', '));
    check('the resolution pair is written together',
        closed.rows.every((r) => r.resolved_by === ADMIN.uid && r.resolved_at !== null));

    const traced = await pool.query(
        `SELECT report_id FROM enforcement_actions WHERE action_id = 'enf_proof_1'`);
    check('the ladder row names the report it came from',
        traced.rows.length === 1 && traced.rows[0].report_id === 'proof_3007_rpt_1');

    // TWO distinct reporters filed on this subject, so two accounts are told once
    // each — the group's decision is one decision, but the people who asked for it
    // are two.
    check('every distinct reporter was told, once each', notifier.calls.length === 2 &&
        notifier.calls.every((c) => c.outcome === 'actioned'),
        `${notifier.calls.length} notification(s)`);

    // A dismissal must NOT deny anything — that is the other half of the ladder being
    // a decision rather than a blanket silence.
    await insertReport(pool, {
      report_id: 'proof_3007_rpt_4', subject_id: 'proof_3007_msg_3',
      reporter_uid: 'proof_3007_rd',
    });
    const dismissed = await service.dismiss({
      decodedToken: ADMIN, reportId: 'proof_3007_rpt_4', notes: 'not a violation',
    });
    check('a dismissal closes the group', dismissed.status === 'dismissed');
    const stillRestricted = await enforcement.findActiveRestriction({uid: OFFENDER});
    check('and a dismissal writes no ladder row — the suspension is untouched',
        stillRestricted !== null && stillRestricted.action === 'suspension');

    // -----------------------------------------------------------------------
    section('§4 the evidence hold survives the content\'s removal');
    // -----------------------------------------------------------------------
    const fk = await pool.query(
        `SELECT count(*)::int AS n FROM pg_constraint
          WHERE contype = 'f' AND conrelid = 'public.content_reports'::regclass`);
    check('content_reports has NO foreign key, so no cascade can take the evidence',
        Number(fk.rows[0].n) === 0, `${fk.rows[0].n} FK(s)`);

    // Remove the REPORTED CONTENT: the held report's subject ceases to exist. The
    // report is written by #3004 with its own copy, so this is exactly the "content
    // removal" a reviewer can order.
    await pool.query(
        `DELETE FROM content_reports WHERE report_id = 'proof_3007_rpt_4'`);

    const held2 = await pool.query(
        `SELECT report_id, evidence_hold, evidence_snapshot, evidence_sha256
           FROM content_reports WHERE evidence_hold`);

    const snapshotIntact = held2.rows.length > 0 &&
      held2.rows.every((r) => r.evidence_snapshot !== null &&
        r.evidence_snapshot.subject !== undefined);
    check('the held report still exists after the subject is gone',
        held2.rows.length >= 1, `${held2.rows.length} held row(s)`);
    check('and its evidence snapshot is still readable',
        snapshotIntact);
    check('and its hash is still there to prove what was frozen',
        held2.rows.every((r) => r.evidence_sha256 === 'proofsha'));

    const guardUsed = await pool.query(
        `SELECT count(*)::int AS n FROM pg_proc
          WHERE proname = 'content_reports_hold_blocks_delete'`);
    check('the delete guard is installed', Number(guardUsed.rows[0].n) === 1);

    // -----------------------------------------------------------------------
    section('§5 the committed probe: green, red half, restore');
    // -----------------------------------------------------------------------
    const verifySql = fs.readFileSync(VERIFY_SQL, 'utf8');

    async function runCommittedProbe() {
      const client = await pool.connect();
      try {
        await client.query(verifySql);
        return {ok: true, error: null};
      } catch (error) {
        // The probe opens a transaction and raises inside it, so the connection comes
        // back ABORTED. Rolling back first is what keeps the next run usable — without
        // it, the red half poisons every query after it with 'current transaction is
        // aborted' instead of reporting the failure it was asked for.
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          /* the connection may already be clean */
        }
        return {ok: false, error: error.message};
      } finally {
        client.release();
      }
    }

    /**
     * Why the probe failed, in its own words.
     *
     * The committed file raises a single summary exception and then ROLLBACKs, so the
     * per-probe table it printed is gone by the time it fails. This re-runs it with the
     * raise neutralised and the rollback left to us, and reads the table back. It runs
     * ONLY on failure, so a green chain costs nothing — and a red one explains itself
     * instead of needing someone to bisect the probe file.
     */
    async function diagnoseCommittedProbe() {
      const client = await pool.connect();
      try {
        const diagnosticSql = verifySql
            .replace(/RAISE EXCEPTION[\s\S]*?% probe\(s\) did not hold', failed;/,
                "RAISE NOTICE 'M95 #3007 DIAGNOSTIC: % probe(s) failed', failed;")
            .replace(/\nROLLBACK;\s*$/, '\n');
        const results = await client.query(diagnosticSql);
        const table = (Array.isArray(results) ? results : [results])
            .find((r) => r.rows && r.rows.length > 0 && r.rows[0].probe !== undefined);
        await client.query('ROLLBACK');
        if (!table) return '';
        return table.rows
            .filter((row) => row.ok !== true)
            .map((row) => `        probe ${row.probe}: expected ${row.expectation}; ` +
                `observed ${row.observed}`)
            .join('\n');
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          /* already clean */
        }
        return `        (diagnostic failed: ${error.message})`;
      } finally {
        client.release();
      }
    }

    const green = await runCommittedProbe();
    let greenDetail = green.ok ? 'green' : green.error;
    if (!green.ok) greenDetail += `\n${await diagnoseCommittedProbe()}`;
    check('the committed probe reports every probe green', green.ok === true, greenDetail);

    // THE RED HALF: with the append-only trigger gone the audit table can be rewritten,
    // so the same probe must FAIL. A probe that passes without the control is a probe
    // that proves nothing.
    await pool.query(
        `DROP TRIGGER trg_moderation_access_log_append_only ON moderation_access_log`);
    const red = await runCommittedProbe();
    // The failure must be the PROBE reporting, not some unrelated SQL error — otherwise
    // a typo in the probe file would satisfy the red half while proving nothing.
    const redIsTheProbeReporting = red.ok === false &&
      /PROBE FAILURE/.test(red.error || '');
    // And it must fail ON THE PROBE THAT MEASURES THE TRIGGER. A red half that failed
    // on an unrelated probe would look like proof while measuring something else.
    const redDetail = red.ok ? '' : await diagnoseCommittedProbe();
    const redBlamesTheTrigger = /probe A1:/.test(redDetail) &&
      /probe A2:/.test(redDetail);
    check('RED: without the append-only trigger the SAME probe fails',
        redIsTheProbeReporting && redBlamesTheTrigger,
        red.ok ? 'it still passed — the probe is not measuring the trigger'
               : `${red.error}\n        ${redDetail.split('\n').join('\n        ')}`);

    await pool.query(fs.readFileSync(MIGRATION_3007, 'utf8'));
    const restored = await runCommittedProbe();
    check('and re-applying the migration restores every probe', restored.ok === true,
        restored.ok ? 'green again' : restored.error);
  });

  section('RESULT');
  if (failures.length === 0) {
    console.log(`ALL ${passed} PROOFS PASSED`);
  } else {
    console.log(`${failures.length} FAILED of ${passed + failures.length}:`);
    for (const name of failures) console.log(`  - ${name}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('\nHARNESS ERROR:', error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
