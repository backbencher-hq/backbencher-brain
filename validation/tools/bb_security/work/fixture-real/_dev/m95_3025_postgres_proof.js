#!/usr/bin/env node
// ============================================================================
// M95 #3025 — business_reports RLS: reproduce the defect, then prove the repair
// ============================================================================
// The claim in #3025 is that all four CREATE POLICY statements FAIL, so the table
// ships with RLS enabled and zero policies — deny-all, and silent. This harness does
// not ask anyone to take that on trust:
//
//   1. DEFECT: the four statements are extracted FROM THEIR SOURCE
//      (database/migrations/20260707_create_business_reports.sql, verbatim) and
//      applied one at a time to a real PostgreSQL. All four must fail, and
//      pg_policy must report ZERO policies on a table with RLS enabled.
//   2. REPAIR: the corrective migration is applied from disk, unchanged. Four
//      policies must then exist.
//   3. GREEN: database/verify_m95_3025_business_reports_rls.sql must pass, exit 0.
//   4. RED: the read policy is made unconditional (`USING (true)`) and the probe
//      suite must FAIL — otherwise it is theatre.
//
// Throwaway databases, created and dropped by the harness. Refuses a non-local host.
//
// Usage:  node _dev/m95_3025_postgres_proof.js
//
// Author: Muhammad Ishaq Khan
// Issue: M95 #3025

'use strict';

const fs = require('fs');
const path = require('path');
const {spawnSync} = require('child_process');

/** Resolves `pg` from the backend, so the driver under test is the one that ships. */
function requirePg() {
  const attempts = ['pg', path.join(__dirname, '..', 'functions', 'node_modules', 'pg')];
  for (const candidate of attempts) {
    try {
      return require(candidate);
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error('pg was not found. Run `npm ci` in functions/ first.');
}

const {Pool} = requirePg();

const REPO_ROOT = path.join(__dirname, '..');
const VERIFY_SQL = path.join(
    REPO_ROOT, 'database', 'verify_m95_3025_business_reports_rls.sql');
const SCHEMA_SQL = path.join(REPO_ROOT, 'database', 'schema.sql');
const SOURCE_MIGRATION = path.join(
    REPO_ROOT, 'database', 'migrations', '20260707_create_business_reports.sql');
const REPAIR_MIGRATION = path.join(
    REPO_ROOT, 'supabase', 'migrations',
    '20260921000300_m95_3025_business_reports_rls_repair.sql');

const ADMIN_URL = process.env.MMS_PROOF_DB_URL ||
  'postgres://postgres:postgres@127.0.0.1:54322/postgres';
const BASE_DB = process.env.MMS_PROOF_DB_NAME || 'm95_3025_proof';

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
        `refusing to run: MMS_PROOF_DB_URL points at ${hostname}, which is not a local ` +
        'host. This harness DROPS the database it targets.',
    );
  }
}

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

const STUBS = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE OR REPLACE FUNCTION update_updated_at_column() RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb AS $$
    SELECT COALESCE(current_setting('request.jwt.claims', true), '{}')::jsonb;
$$ LANGUAGE sql STABLE;
-- Supabase's auth.uid(), INCLUDING its ::uuid cast — that cast is the first half of
-- the defect, so stubbing it away would make this harness prove nothing.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid AS $$
    SELECT NULLIF(auth.jwt() ->> 'sub', '')::uuid;
$$ LANGUAGE sql STABLE;
CREATE OR REPLACE FUNCTION requesting_user_id() RETURNS text AS $$
    SELECT auth.jwt() ->> 'sub';
$$ LANGUAGE sql STABLE;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS users (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    firebase_uid TEXT NOT NULL,
    email TEXT,
    role TEXT DEFAULT 'user'::text,
    PRIMARY KEY (id),
    UNIQUE (firebase_uid),
    CHECK (role IN ('user', 'business', 'employee', 'admin'))
);
CREATE TABLE IF NOT EXISTS business_profiles (
    business_id TEXT PRIMARY KEY,
    owner_uid TEXT NOT NULL,
    name TEXT,
    status TEXT DEFAULT 'verified',
    is_deleted BOOLEAN DEFAULT false
);
-- is_business_owner_or_manager() (schema.sql §12) reads this, so the repaired owner
-- policy needs it to exist. Columns taken from the real declaration.
CREATE TABLE IF NOT EXISTS business_employees (
    employee_id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES business_profiles(business_id),
    user_uid TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff',
    status TEXT NOT NULL DEFAULT 'active',
    terminated_at TIMESTAMPTZ,
    UNIQUE (business_id, user_uid)
);

-- schema.sql §12, SECURITY DEFINER. Declared AFTER the tables on purpose: a
-- LANGUAGE sql body is validated when the function is created, so it cannot precede
-- the relations it reads. The definer rights are why the repaired owner policy no
-- longer depends on the invoker's grants.
CREATE OR REPLACE FUNCTION is_business_owner_or_manager(p_business_id TEXT, p_user_id TEXT)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM business_profiles
        WHERE business_id = p_business_id AND owner_uid = p_user_id
    ) OR EXISTS (
        SELECT 1 FROM business_employees
        WHERE business_id = p_business_id AND user_uid = p_user_id
          AND role = 'manager' AND status = 'active'
    );
$$ LANGUAGE sql SECURITY DEFINER STABLE;
`;

/**
 * Cuts the business_reports declaration out of database/schema.sql, so the harness
 * builds the table from the FILE rather than from a paraphrase of it.
 *
 * @param {string} schemaText
 * @returns {string}
 */
function businessReportsDeclaration(schemaText) {
  const marker = 'CREATE TABLE IF NOT EXISTS business_reports (';
  const start = schemaText.indexOf(marker);
  if (start < 0) throw new Error('business_reports is no longer declared in schema.sql');
  const rest = schemaText.slice(start);
  const end = /^\s*\);\s*$/m.exec(rest);
  if (!end) throw new Error('could not find the end of the business_reports declaration');
  return rest.slice(0, end.index + end[0].length);
}

/**
 * Extracts the four CREATE POLICY statements VERBATIM from the migration that
 * introduced them. If this file were ever repaired in place, the harness would stop
 * reproducing the defect — and it fails loudly rather than silently finding nothing.
 *
 * @param {string} sourceText
 * @returns {string[]}
 */
function policyStatementsFrom(sourceText) {
  // Split on ';' and keep the chunks that CONTAIN a CREATE POLICY: each statement is
  // preceded by its own comment block, so the chunk does not begin with the keyword.
  // (No policy body contains a semicolon — they are CHECK/USING expressions — so
  // splitting is safe here.)
  const statements = sourceText
      .split(';')
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk.toUpperCase().includes('CREATE POLICY'))
      .map((chunk) => `${chunk.slice(chunk.toUpperCase().indexOf('CREATE POLICY'))};`);
  if (statements.length === 0) {
    throw new Error(
        `no CREATE POLICY statements found in ${path.basename(SOURCE_MIGRATION)} — ` +
        'this harness would otherwise prove nothing.',
    );
  }
  return statements;
}

/**
 * Cuts the corrected policy block out of database/schema.sql, so the harness can
 * prove the FILE is repaired too — not only the migration. Bounded by the next
 * section's comment, which makes it deterministic.
 *
 * @param {string} schemaText
 * @returns {string}
 */
function schemaPolicyBlock(schemaText) {
  const start = schemaText.indexOf(
      'ALTER TABLE business_reports ENABLE ROW LEVEL SECURITY;');
  if (start < 0) throw new Error('business_reports RLS block not found in schema.sql');
  const end = schemaText.indexOf(
      '-- 4b. RULE REPORTS TABLE', start);
  if (end < 0) throw new Error('the end of the business_reports block was not found');
  return schemaText.slice(start, end);
}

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
 * @param {import('pg').Pool} admin
 * @param {string} dbName
 * @param {Function} callback
 * @param {Object} [options]
 * @param {boolean} [options.fromFile] - build the RLS block from database/schema.sql
 *   instead of leaving the table policy-free. Proves the FILE was repaired, not just
 *   the migration.
 */
async function withAdmin(admin, dbName, callback, {fromFile = false} = {}) {
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${dbName}`;
  const pool = new Pool({connectionString: url.toString(), max: 4});
  pool.on('error', () => {});
  const schemaText = fs.readFileSync(SCHEMA_SQL, 'utf8');
  try {
    await pool.query(STUBS);
    await pool.query(businessReportsDeclaration(schemaText));
    if (fromFile) {
      // The COMMENTS and policies as database/schema.sql now declares them, plus the
      // two helpers those policies call. If the file were not repaired, the four
      // CREATE POLICY statements in it would fail exactly as they do today.
      await pool.query(helpersFromSchema(schemaText));
      await pool.query(schemaPolicyBlock(schemaText));
    } else {
      // NOT optional, and the probe suite's B3 exists because of it: schema.sql declares
      // `ALTER TABLE business_reports ENABLE ROW LEVEL SECURITY;` as a SEPARATE statement
      // after the table, so a harness that only took the declaration would leave RLS OFF
      // — every policy inert and the table wide open. The first run of this harness did
      // exactly that, and R2/R4/A1 failed while looking like a policy defect.
      await pool.query('ALTER TABLE business_reports ENABLE ROW LEVEL SECURITY;');
    }
    return await callback(pool, url.toString());
  } finally {
    await pool.end();
    await waitForNoBackends(admin, dbName);
  }
}

/**
 * The two helpers database/schema.sql's business_reports policies depend on, cut out
 * of the file itself so the file-side proof uses the file's own declarations.
 *
 * @param {string} schemaText
 * @returns {string}
 */
function helpersFromSchema(schemaText) {
  // is_platform_admin() is declared in §15; is_business_owner_or_manager() in §12.
  // Requesting them from the file (rather than the stubs) is the point: if either
  // declaration vanished, this build would fail instead of quietly succeeding.
  const admin = /CREATE OR REPLACE FUNCTION public\.is_platform_admin\(\)[\s\S]*?SET search_path TO 'public', 'pg_temp';/.exec(schemaText);
  const owner = /CREATE OR REPLACE FUNCTION is_business_owner_or_manager\([\s\S]*?\$\$ LANGUAGE sql SECURITY DEFINER STABLE;/.exec(schemaText);
  if (!admin || !owner) {
    throw new Error('schema.sql no longer declares the helpers the policies call');
  }
  // The file's is_platform_admin() is already identical to the stub's; replacing it is
  // harmless and keeps this proof honest about where the definition comes from.
  return `${admin[0]}\n${owner[0]}`;
}

function runProbe(dbUrl) {
  const result = spawnSync(
      'psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', VERIFY_SQL], {encoding: 'utf8'});
  if (result.error) throw result.error;
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  const summary = output.match(/\d+\/\d+ probes passed/);
  return {status: result.status ?? 1, output, summary: summary ? summary[0] : null};
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  refuseNonLocal(ADMIN_URL);
  const admin = new Pool({connectionString: ADMIN_URL, max: 4});
  admin.on('error', () => {});
  const databases = [];

  try {
    // -----------------------------------------------------------------------
    section('1. DEFECT — the source migration\'s own policies, applied verbatim');
    // -----------------------------------------------------------------------
    const defectDb = `${BASE_DB}_defect`;
    databases.push(defectDb);
    const statements = policyStatementsFrom(fs.readFileSync(SOURCE_MIGRATION, 'utf8'));
    check('the four policy statements were found in the source migration',
        statements.length === 4, `found ${statements.length}`);

    const outcomes = await withAdmin(admin, defectDb, async (pool) => {
      const results = [];
      for (const statement of statements) {
        const name = /"([^"]+)"/.exec(statement);
        try {
          await pool.query(statement);
          results.push({name: name ? name[1] : statement, ok: true, error: null});
        } catch (error) {
          results.push({name: name ? name[1] : statement, ok: false, error: error.message});
        }
      }
      const {rows} = await pool.query(`
        SELECT count(*)::int AS n FROM pg_policies
         WHERE schemaname = 'public' AND tablename = 'business_reports'`);
      const {rows: rls} = await pool.query(`
        SELECT c.relrowsecurity AS enabled FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = 'business_reports'`);
      return {results, policies: rows[0].n, rls: rls[0].enabled};
    });

    for (const outcome of outcomes.results) {
      check(`"${outcome.name}" fails to compile`, outcome.ok === false,
          outcome.error || 'IT COMPILED — the defect is not reproduced');
    }
    check('the table IS declared with RLS enabled', outcomes.rls === true,
        `relrowsecurity=${outcomes.rls}`);
    check('and therefore ships with ZERO policies — deny-all, and silent',
        outcomes.policies === 0, `${outcomes.policies} policies`);

    // -----------------------------------------------------------------------
    section('2. REPAIR — the corrective migration from disk, then the probe suite');
    // -----------------------------------------------------------------------
    const greenDb = `${BASE_DB}_green`;
    databases.push(greenDb);
    const green = await withAdmin(admin, greenDb, async (pool) => {
      await pool.query(fs.readFileSync(REPAIR_MIGRATION, 'utf8'));
      const {rows} = await pool.query(`
        SELECT count(*)::int AS n FROM pg_policies
         WHERE schemaname = 'public' AND tablename = 'business_reports'`);
      return rows[0].n;
    });
    check('the repair leaves four policies in place', green === 4, `${green} policies`);

    // Re-running must be safe: DROP POLICY IF EXISTS + CREATE.
    const idempotent = await withAdmin(admin, greenDb, async (pool) => {
      await pool.query(fs.readFileSync(REPAIR_MIGRATION, 'utf8'));
      await pool.query(fs.readFileSync(REPAIR_MIGRATION, 'utf8'));
      const {rows} = await pool.query(`
        SELECT count(*)::int AS n FROM pg_policies
         WHERE schemaname = 'public' AND tablename = 'business_reports'`);
      return rows[0].n;
    });
    check('the repair is idempotent (applied twice, still four)', idempotent === 4,
        `${idempotent} policies`);

    const dbUrl = new URL(ADMIN_URL);
    dbUrl.pathname = `/${greenDb}`;
    const probe = runProbe(dbUrl.toString());
    console.log(probe.output.split('\n').slice(-30).join('\n'));
    const ratio = /(\d+)\/(\d+) probes passed/.exec(probe.output);
    check('the committed probe suite passes (exit 0)', probe.status === 0,
        `exit=${probe.status} summary=${probe.summary}`);
    check('every probe held, and the suite ran the full set',
        ratio && Number(ratio[1]) === Number(ratio[2]) && Number(ratio[2]) >= 9,
        ratio ? `${ratio[1]}/${ratio[2]}` : '<no summary line>');

    // -----------------------------------------------------------------------
    section('2b. The FILE is repaired too, not only the migration');
    // -----------------------------------------------------------------------
    const fileDb = `${BASE_DB}_file`;
    databases.push(fileDb);
    const fileState = await withAdmin(admin, fileDb, async (pool) => {
      const {rows} = await pool.query(`
        SELECT count(*)::int AS n FROM pg_policies
         WHERE schemaname = 'public' AND tablename = 'business_reports'`);
      return rows[0].n;
    }, {fromFile: true});
    check('database/schema.sql\'s own policy block creates all four policies',
        fileState === 4, `${fileState} policies`);

    const fileUrl = new URL(ADMIN_URL);
    fileUrl.pathname = `/${fileDb}`;
    const fileProbe = runProbe(fileUrl.toString());
    const fileRatio = /(\d+)\/(\d+) probes passed/.exec(fileProbe.output);
    check('and the same probe suite passes against the FILE\'s policies',
        fileProbe.status === 0 && fileRatio && fileRatio[1] === fileRatio[2],
        `exit=${fileProbe.status} summary=${fileProbe.summary}`);

    // -----------------------------------------------------------------------
    section('3. RED — neutering the read policy must turn the suite red');
    // -----------------------------------------------------------------------
    const redDb = `${BASE_DB}_red`;
    databases.push(redDb);
    const red = await withAdmin(admin, redDb, async (pool) => {
      await pool.query(fs.readFileSync(REPAIR_MIGRATION, 'utf8'));
      await pool.query(`
        DROP POLICY "Customers can view own reports" ON business_reports;
        CREATE POLICY "Customers can view own reports" ON business_reports
            FOR SELECT TO authenticated USING (true);`);
      return true;
    });
    void red;
    const redUrl = new URL(ADMIN_URL);
    redUrl.pathname = `/${redDb}`;
    const redProbe = runProbe(redUrl.toString());
    const redFailure = /PROBE FAILURE: (\d+) probe/.exec(redProbe.output);
    check('an unconditional TRUE read policy -> suite FAILS',
        redProbe.status !== 0,
        `exit=${redProbe.status}` +
        (redFailure ? `, ${redFailure[0]}` : ', <no probe-failure line>'));

    // -----------------------------------------------------------------------
    section('4. Result');
    // -----------------------------------------------------------------------
    console.log(`\n${'='.repeat(76)}`);
    console.log(`  ${passed} passed, ${failures.length} failed`);
    if (failures.length > 0) {
      console.log(`  failures:\n    - ${failures.join('\n    - ')}`);
    }
    console.log('='.repeat(76));
  } finally {
    for (const dbName of databases) {
      await waitForNoBackends(admin, dbName);
      await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    }
    await admin.end();
  }

  process.exit(failures.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('\nHARNESS ERROR:', error && error.stack ? error.stack : error);
  process.exit(2);
});
