#!/usr/bin/env node
// ============================================================================
// M95 #2989 — Postgres proof harness for the SAFETY CORE (committed, repeatable)
// ============================================================================
// The safety schema is constraints and row-level policies, so nothing a mocked
// client can prove matters: what has to hold is what POSTGRESQL refuses. This
// harness therefore does not re-implement the probes — it runs the real
// `database/verify_m95_2989_safety_core.sql` against real PostgreSQL, applies the
// migration files from disk (never a copy), and then AUTOMATES THE RED HALF.
//
//   1. green: the committed probe suite passes, exit 0, against a database built
//      from supabase/migrations/20260921000000_m95_2988_mms_conversation_core.sql
//      and 20260921000200_m95_2989_safety_core.sql exactly as committed
//   2. the probe suite leaves nothing behind — its own leftover counts must be 0,
//      which is what proves the rollback actually rolled back
//   3. RED (a): remove the append-only trigger        -> the suite must FAIL
//   4. RED (b): make the report insert policy `true`  -> the suite must FAIL
//   5. RED (c): give content_reports a CASCADE foreign key to the conversation
//      -> the suite must FAIL. This is the design decision the H* section exists
//      for, so it must be the one that breaks most loudly.
//
// WHY THE RED RUNS ARE IN THE HARNESS AND NOT ONLY IN A COMMENT
//   A probe file that cannot fail is theatre, and a comment that says "I ran this
//   once" is not evidence a later agent can re-run. Each mutation gets its own
//   database, so no red run can be blamed on residue from the green one.
//
// Throwaway databases, created and dropped by the harness. Refuses a non-local host.
//
// Usage:  node _dev/m95_2989_postgres_proof.js
//
// Author: Muhammad Ishaq Khan
// Issue: M95 #2989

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
const VERIFY_SQL = path.join(REPO_ROOT, 'database', 'verify_m95_2989_safety_core.sql');
const SCHEMA_SQL = path.join(REPO_ROOT, 'database', 'schema.sql');
const MIGRATIONS = [
  path.join(REPO_ROOT, 'supabase', 'migrations',
      '20260921000000_m95_2988_mms_conversation_core.sql'),
  path.join(REPO_ROOT, 'supabase', 'migrations',
      '20260921000200_m95_2989_safety_core.sql'),
];

const ADMIN_URL = process.env.MMS_PROOF_DB_URL ||
  'postgres://postgres:postgres@127.0.0.1:54322/postgres';
const BASE_DB = process.env.MMS_PROOF_DB_NAME || 'm95_2989_proof';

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

/** Reports the first line where two fingerprints diverge. */
function firstDifference(left, right) {
  const a = left.split('\n');
  const b = right.split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) return `    migration: ${a[i] || '<missing>'}\n    schema.sql: ${b[i] || '<missing>'}`;
  }
  return '    <no line differs — the strings differ only in ordering>';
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
// Environment — a faithful prelude, then the REAL migration files
// ---------------------------------------------------------------------------
// The prelude is only what schema.sql and Supabase already provide: the auth
// helpers, requesting_user_id() (schema.sql:5408), update_updated_at_column(),
// and the two tables the safety core references. The safety objects themselves
// are never stubbed — they are read from the committed migration, so this harness
// cannot pass against a schema that differs from what ships.

const STUBS_CORE = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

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

-- schema.sql:5408 — returns TEXT, which is why the admin predicate compares
-- firebase_uid and not auth.uid() (see #3025 for what happens when it does not).
CREATE OR REPLACE FUNCTION requesting_user_id() RETURNS text AS $$
    SELECT auth.jwt() ->> 'sub';
$$ LANGUAGE sql STABLE;

-- The roles Supabase ships, AND Supabase's grant of USAGE on the auth schema.
-- That grant is load-bearing rather than cosmetic: requesting_user_id() is a plain
-- SQL function that PostgreSQL inlines into the policies, so it runs as the INVOKER,
-- and without it every policy raises 'permission denied for schema auth' (42501) --
-- the same SQLSTATE as a row-level-security refusal. The probe suite grants it too,
-- and classifies refusals separately, so this cannot masquerade as a policy denial.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon;
    END IF;
END $$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon;
`;

// database/schema.sql — the columns the safety core touches. The users table has NO
// uid column, which is the whole point of #3025. This half is separate so that the
// schema.sql comparison can take `users` from the FILE instead: `CREATE TABLE IF NOT
// EXISTS` would otherwise skip the file's declaration entirely and its new age columns
// would silently never exist, which is a green that proves nothing.
const STUBS_USERS = `
CREATE TABLE IF NOT EXISTS users (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    firebase_uid TEXT NOT NULL,
    email TEXT,
    display_name TEXT,
    role TEXT DEFAULT 'user'::text,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id),
    UNIQUE (firebase_uid),
    CHECK (role IN ('user', 'business', 'employee', 'admin'))
);
`;

const STUBS_BUSINESS_PROFILES = `
CREATE TABLE IF NOT EXISTS business_profiles (
    business_id TEXT PRIMARY KEY,
    owner_uid TEXT NOT NULL,
    name TEXT,
    status TEXT DEFAULT 'verified',
    is_deleted BOOLEAN DEFAULT false
);
`;

/** Everything a full build needs. */
const STUBS = `${STUBS_CORE}${STUBS_USERS}${STUBS_BUSINESS_PROFILES}`;

/**
 * Cuts a declaration out of database/schema.sql, from a marker line to the first
 * line that closes it. Used to prove that what the FILE declares and what the
 * MIGRATION creates are the same objects — the "schema.sql updated and matching"
 * criterion, tested instead of asserted.
 *
 * @param {string} sql
 * @param {string} marker - a literal substring that must be unique in the file
 * @returns {string}
 */
function extractFromSchema(sql, marker) {
  const start = sql.indexOf(marker);
  if (start < 0) {
    throw new Error(`database/schema.sql no longer contains: ${marker}`);
  }
  if (sql.indexOf(marker, start + 1) !== -1) {
    throw new Error(`the marker is ambiguous in database/schema.sql: ${marker}`);
  }
  const sqlFromMarker = sql.slice(start);
  const end = /^\s*\);?\s*$/m.exec(sqlFromMarker);
  if (!end) throw new Error(`could not find the end of the declaration at: ${marker}`);
  // Include the terminating line, and strip the leading comment block so the
  // fragment starts at the statement itself.
  const body = sqlFromMarker.slice(0, end.index + end[0].length);
  return body.slice(body.indexOf('CREATE TABLE'));
}

/**
 * Extracts a single function declaration by name, ending at its closing qualifier.
 *
 * Needed because is_platform_admin() is declared in database/schema.sql §15 (RLS
 * helpers) rather than in §20: §4b uses it and CREATE POLICY resolves calls at
 * creation time, so the definition must PRECEDE its first use. The §20 fragment below
 * therefore cannot be applied without it.
 *
 * @param {string} sql
 * @param {string} name
 * @returns {string}
 */
function extractFunction(sql, name) {
  const pattern = new RegExp(
      `CREATE OR REPLACE FUNCTION public\\.${name}\\(\\)[\\s\\S]*?` +
      'SET search_path TO \'public\', \'pg_temp\';');
  const match = pattern.exec(sql);
  if (!match) {
    throw new Error(`database/schema.sql no longer declares public.${name}()`);
  }
  return match[0];
}

/**
 * A canonical text fingerprint of every safety object in a database. Two databases
 * built from two different sources must produce the SAME string if the file and the
 * migration agree.
 *
 * @param {import('pg').Pool} pool
 * @param {string[]} tables
 * @returns {Promise<string>}
 */
async function catalogFingerprint(pool, tables) {
  const {rows} = await pool.query(`
    WITH objs AS (
      SELECT 'col' AS kind, c.relname || '.' || a.attname || ' '
             || format_type(a.atttypid, a.atttypmod)
             || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END AS detail
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = ANY($1)
         AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL
      SELECT 'con', conrelid::regclass::text || ' ' || conname || ' '
             || pg_get_constraintdef(oid)
        FROM pg_constraint WHERE conrelid::regclass::text = ANY($1)
      UNION ALL
      SELECT 'idx', indexname || ' ' || indexdef
        FROM pg_indexes WHERE schemaname = 'public' AND tablename = ANY($1)
      UNION ALL
      SELECT 'pol', tablename || ' ' || policyname || ' ' || cmd || ' '
             || coalesce(qual, '<none>') || ' ' || coalesce(with_check, '<none>')
        FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY($1)
      UNION ALL
      SELECT 'rls', c.relname || ' enabled=' || c.relrowsecurity::text
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = ANY($1)
      UNION ALL
      SELECT 'trg', c.relname || ' ' || t.tgname || ' ' || pg_get_triggerdef(t.oid)
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = ANY($1) AND NOT t.tgisinternal
    )
    SELECT coalesce(string_agg(kind || '|' || detail, E'\n' ORDER BY kind, detail),
                    '<empty>') AS fingerprint
    FROM objs`, [tables]);
  return rows[0].fingerprint;
}

/** The mutations. Each MUST turn the committed probe suite red. */
const MUTATIONS = {
  'RED-a: the append-only ladder loses its trigger': `
    DROP TRIGGER trg_enforcement_actions_append_only ON enforcement_actions;`,

  'RED-b: the report insert policy becomes unconditional TRUE': `
    DROP POLICY content_reports_insert_own ON content_reports;
    CREATE POLICY content_reports_insert_own ON content_reports
        FOR INSERT TO authenticated WITH CHECK (true);`,

  'RED-c: content_reports gains a CASCADE foreign key to the conversation': `
    ALTER TABLE content_reports
        ADD CONSTRAINT fk_probe_cascade
        FOREIGN KEY (conversation_id) REFERENCES conversations(conversation_id)
        ON DELETE CASCADE;`,
};

/**
 * Waits for the proof DB's backends to disappear before dropping it — `WITH (FORCE)`
 * terminates backends `pg` may still hold, and pg-pool re-emits that as an unhandled
 * 'error' event that kills a run which has already printed its summary. Same teardown
 * as the #2993/#2995/#2996 harnesses; the failure mode was hit once and is not repeated.
 */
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
 * Builds a throwaway database, optionally applies extra SQL, and returns its URL.
 *
 * @param {import('pg').Pool} admin
 * @param {string} dbName
 * @param {Object} [options]
 * @param {string|null} [options.afterSql] - SQL applied last (a mutation, or a
 *   declaration cut out of database/schema.sql)
 * @param {boolean} [options.skipMigrations] - build from `afterSql` ALONE. Needed
 *   for the schema.sql comparison: applying the migrations first and then the file's
 *   own declarations would collide on every policy and prove nothing.
 * @returns {Promise<string>} the database URL
 */
async function buildDatabase(
    admin, dbName, {afterSql = null, skipMigrations = false, prelude = STUBS} = {}) {
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${dbName}`);

  const url = new URL(ADMIN_URL);
  url.pathname = `/${dbName}`;
  const pool = new Pool({connectionString: url.toString(), max: 4});
  pool.on('error', () => {});
  try {
    await pool.query(prelude);
    if (!skipMigrations) {
      for (const migration of MIGRATIONS) {
        // The real file, as committed. A COPY would let the two drift.
        await pool.query(fs.readFileSync(migration, 'utf8'));
      }
    }
    if (afterSql) await pool.query(afterSql);
  } finally {
    await pool.end();
  }
  await waitForNoBackends(admin, dbName);
  return url.toString();
}

/**
 * Runs the committed probe suite exactly as its header documents, and returns the
 * exit status plus its combined output.
 *
 * spawnSync rather than execFileSync because psql writes RAISE NOTICE to STDERR,
 * and the suite's own "ALL PROBES PASSED" line is a notice: capturing stdout alone
 * would silently lose the very evidence a passing run produces.
 *
 * @param {string} dbUrl
 * @returns {{status: number, output: string, summary: string|null}}
 */
function runVerify(dbUrl) {
  const result = spawnSync(
      'psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', VERIFY_SQL],
      {encoding: 'utf8'},
  );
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
    section('1. GREEN — the committed probe suite against the committed migrations');
    // -----------------------------------------------------------------------
    const greenDb = `${BASE_DB}_green`;
    databases.push(greenDb);
    const greenUrl = await buildDatabase(admin, greenDb);
    const green = runVerify(greenUrl);

    // The suite prints its own per-probe table; surface the tail so a failure is
    // readable from this harness's output rather than only from psql's.
    const tail = green.output.split('\n').slice(-40).join('\n');
    console.log(tail);

    check('the committed probe suite passes (exit 0)', green.status === 0,
        `exit=${green.status} summary=${green.summary}`);

    // Parsed, not pattern-matched: "46/62 probes passed" must fail this check, and a
    // regex that only looked for the phrase would have passed on the broken run.
    const ratio = /(\d+)\/(\d+) probes passed/.exec(green.output);
    const ran = ratio ? Number(ratio[1]) : 0;
    const total = ratio ? Number(ratio[2]) : 0;
    check('every probe held, and the suite ran the full set',
        ran > 0 && ran === total && total >= 60,
        ratio ? `${ran}/${total}` : '<no summary line>');

    check('the evidence-hold probes ran and passed',
        /ALL M95 #2989 PROBES PASSED/.test(green.output),
        'the suite raises unless every probe held, so this line is all-or-nothing');

    check('no probe was refused by a privilege error instead of a policy',
        !/ERR:42501/.test(green.output) && !/permission denied/.test(green.output),
        'ERR:42501 would mean a missing GRANT, not an RLS refusal');

    // -----------------------------------------------------------------------
    section('2. The suite leaves NOTHING behind (the rollback really rolled back)');
    // -----------------------------------------------------------------------
    const leftovers = [...green.output.matchAll(/leftover_\w+\s*\|\s*(\d+)/g)]
        .map((match) => Number(match[1]));
    check('every leftover count is 0', leftovers.length >= 4
        && leftovers.every((n) => n === 0),
        leftovers.length ? `counts: ${leftovers.join(', ')}` : '<no leftover lines>');

    // -----------------------------------------------------------------------
    section('3. RED — each mutation must turn the suite red');
    // -----------------------------------------------------------------------
    let mutationIndex = 0;
    for (const [label, mutationSql] of Object.entries(MUTATIONS)) {
      mutationIndex += 1;
      const dbName = `${BASE_DB}_red_${mutationIndex}`;
      databases.push(dbName);
      const dbUrl = await buildDatabase(admin, dbName, {afterSql: mutationSql});
      const result = runVerify(dbUrl);

      const failedProbes = [...result.output.matchAll(/FAIL/g)].length;
      const probeFailure = /PROBE FAILURE: (\d+) probe/.exec(result.output);
      check(`${label} -> suite FAILS`,
          result.status !== 0,
          `exit=${result.status}` +
          (probeFailure ? `, ${probeFailure[0]}` : ', <no probe-failure line>') +
          (failedProbes ? `, ${failedProbes} FAIL row(s) printed` : ''));
    }

    // -----------------------------------------------------------------------
    section('4. schema.sql declares the SAME objects the migration creates');
    // -----------------------------------------------------------------------
    // Two throwaway databases: one from the migration, one from database/schema.sql.
    // If their catalogs differ, the bible and the migration have drifted — which is
    // exactly the failure the criterion exists to prevent.
    const SAFETY_TABLES = ['content_reports', 'account_blocks', 'enforcement_actions'];
    const schemaText = fs.readFileSync(SCHEMA_SQL, 'utf8');
    const section20 = schemaText.slice(
        schemaText.indexOf('-- [M95 #2989] §20 MMS SAFETY CORE'));
    if (section20.length === 0) {
      check('database/schema.sql carries the §20 safety-core section', false,
          'the marker is absent');
    }
    // §20 ends with COMMENTS on the users age columns, so the file's own users
    // declaration has to come with it — that is the declaration those comments
    // describe.
    const usersDeclaration = extractFromSchema(
        schemaText, 'CREATE TABLE IF NOT EXISTS users (');

    const fromMigrationDb = `${BASE_DB}_cat_migration`;
    const fromSchemaDb = `${BASE_DB}_cat_schema`;
    databases.push(fromMigrationDb, fromSchemaDb);

    await buildDatabase(admin, fromMigrationDb);
    // From the FILE alone: the migrations are skipped so the comparison is
    // "what schema.sql declares" versus "what the migration creates", with no
    // object coming from both.
    await buildDatabase(admin, fromSchemaDb, {
      prelude: `${STUBS_CORE}${STUBS_BUSINESS_PROFILES}`,
      afterSql: `${usersDeclaration}\n` +
          `${extractFunction(schemaText, 'is_platform_admin')}\n${section20}`,
      skipMigrations: true,
    });

    const fingerprintOf = async (dbName) => {
      const url = new URL(ADMIN_URL);
      url.pathname = `/${dbName}`;
      const pool = new Pool({connectionString: url.toString(), max: 2});
      pool.on('error', () => {});
      try {
        return await catalogFingerprint(pool, SAFETY_TABLES);
      } finally {
        await pool.end();
      }
    };

    const migrated = await fingerprintOf(fromMigrationDb);
    const declared = await fingerprintOf(fromSchemaDb);

    check('the §20 section is present in database/schema.sql',
        section20.length > 0,
        section20.length > 0 ? `${section20.length} chars` : 'MISSING');
    check('schema.sql and the migration declare identical safety objects',
        migrated === declared && migrated !== '<empty>',
        migrated === declared
            ? `${migrated.split('\n').length} catalog entries, identical`
            : `migration has ${migrated.split('\n').length}, schema.sql has ` +
              `${declared.split('\n').length} — first difference:\n` +
              firstDifference(migrated, declared));

    // The users age band is declared in the users CREATE TABLE rather than in §20, so
    // it needs its own comparison: the migration ALTERs, the file declares. Both must
    // end at the same two columns and the same two named constraints.
    const usersDb = `${BASE_DB}_cat_users`;
    databases.push(usersDb);
    await buildDatabase(admin, usersDb, {
      prelude: STUBS_CORE,
      afterSql: usersDeclaration,
      skipMigrations: true,
    });
    const usersFingerprint = async (dbName) => {
      const url = new URL(ADMIN_URL);
      url.pathname = `/${dbName}`;
      const pool = new Pool({connectionString: url.toString(), max: 2});
      pool.on('error', () => {});
      try {
        const {rows} = await pool.query(`
          SELECT coalesce(string_agg(x, E'\n' ORDER BY x), '<empty>') AS fp FROM (
            SELECT 'col|' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) AS x
              FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
             WHERE c.relname = 'users' AND a.attnum > 0 AND NOT a.attisdropped
               AND a.attname IN ('age_band', 'age_attested_at')
            UNION ALL
            SELECT 'con|' || conname || ' ' || pg_get_constraintdef(oid)
              FROM pg_constraint
             WHERE conrelid = 'users'::regclass AND conname LIKE 'chk_users_age_band%'
          ) t`);
        return rows[0].fp;
      } finally {
        await pool.end();
      }
    };
    const migratedUsers = await usersFingerprint(fromMigrationDb);
    const declaredUsers = await usersFingerprint(usersDb);
    check('the users age band matches between the file and the migration',
        migratedUsers === declaredUsers && migratedUsers !== '<empty>',
        `${migratedUsers.replace(/\n/g, ' ; ')}`);

    // -----------------------------------------------------------------------
    section('5. Result');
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
