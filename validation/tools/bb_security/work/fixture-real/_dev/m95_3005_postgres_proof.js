#!/usr/bin/env node
// ============================================================================
// M95 #3005 — Postgres proof harness for BLOCK SEVERANCE + THE ENFORCEMENT LADDER
// ============================================================================
// Why this exists rather than more jest tests:
//
//   functions/test/mms_block_gate.test.js runs the real services and routes against
//   a SCRIPTED pool. A scripted pool says nothing about NULL semantics, partial
//   unique indexes, CHECK enforcement, RLS, function ACLs or PostgREST reachability —
//   those are properties of PostgreSQL, and testing them against a double only tests
//   the double. So this harness runs the REAL stores against a REAL PostgreSQL and
//   proves:
//
//     §1 the primitive `mms_pair_block_severs` over a party matrix: both directions,
//        the blocker side scoped to a PARTY, the blocked side an IDENTITY, and every
//        NULL case (an anon party, an unanswered support thread) severing nothing
//     §2 `mms_block_severs` over conversations, including the same human on BOTH
//        sides of one thread, a conversation the caller has no seat in, and the
//        platform seat case that keeps support reachable
//     §3 THE PARITY PROOF: for a five-party x six-conversation matrix, \"the list
//        shows it\" and \"the gate refuses it\" agree — the claim the migration header
//        makes, measured instead of asserted
//     §4 the constraints and the partial unique indexes, through the real store
//     §5 RLS: the blocked party has NO policy that admits it (and sees zero rows, not
//        a privilege error), the blocker reads and deletes only their own
//     §6 the PostgREST ORACLE: a client must not be able to execute either function,
//        and — the red half — granting EXECUTE back turns the probe into a live
//        \"did X block me?\" oracle
//     §7 the ladder: what denies sending, what does not, and the append-only trigger
//     §8 un-blocking restores everything, because nothing was ever destroyed
//     §9 RED HALF: two database mutations and two JS mutations, each required to flip
//
// Every refusal is CLASSIFIED, not just counted: a missing GRANT and a row-level
// security refusal are both 42501, so a probe asserting the SQLSTATE alone could pass
// while proving privilege instead of policy. That false-green was hit for real in the
// #2989 harness and in the #3025 repair; this one inherits the classifier.
//
// It creates throwaway databases, applies the real migrations to them, and DROPS them
// at the end. It never touches a live database and refuses to run against a non-local
// host.
//
// Usage:
//   node _dev/m95_3005_postgres_proof.js
//   MMS_PROOF_DB_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres \
//     node _dev/m95_3005_postgres_proof.js
//
// Exit code 0 only when every proof passes.
//
// Author: Muhammad Ishaq Khan
// Issue: M95 #3005

'use strict';

const fs = require('fs');
const path = require('path');
const Module = require('module');

// This harness sits in _dev/ but the backend's dependencies live in
// functions/node_modules. Resolved explicitly rather than installing a second copy
// of `pg` — a duplicate driver is its own kind of drift.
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

const SERVICES = path.join(__dirname, '..', 'functions', 'services', 'mms');
const {MmsBlockStore} = require(path.join(SERVICES, 'block_store.js'));
const {MmsConversationStore} = require(path.join(SERVICES, 'conversation_store.js'));
const {
  EnforcementStore,
} = require(path.join(SERVICES, 'enforcement_store.js'));
const identity = require('../functions/utils/mms_identity');

const REPO_ROOT = path.join(__dirname, '..');
const SCHEMA_SQL = path.join(REPO_ROOT, 'database', 'schema.sql');
const MIGRATION_2988 = path.join(
    REPO_ROOT, 'supabase', 'migrations',
    '20260921000000_m95_2988_mms_conversation_core.sql',
);
const MIGRATION_2989 = path.join(
    REPO_ROOT, 'supabase', 'migrations',
    '20260921000200_m95_2989_safety_core.sql',
);
const MIGRATION_3005 = path.join(
    REPO_ROOT, 'supabase', 'migrations',
    '20260921000400_m95_3005_block_severance.sql',
);

const ADMIN_URL = process.env.MMS_PROOF_DB_URL ||
  'postgres://postgres:postgres@127.0.0.1:54322/postgres';
const PROOF_DB = process.env.MMS_PROOF_DB_NAME || 'm95_3005_proof';
const SCHEMA_DB = `${PROOF_DB}_schema`;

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
        'local host. This harness DROPS the databases it targets.',
    );
  }
}

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

/**
 * The helpers, roles and tables the migrations expect to already exist.
 *
 * `service_role` is given BYPASSRLS because that is what Supabase gives it: the
 * policies on every MMS table are written `TO authenticated`, and the service key is
 * expected to see past them. Without the attribute the "service_role may still call the
 * function" probe would fail on the POLICY rather than on the ACL — i.e. it would
 * measure the wrong thing.
 *
 * `requesting_user_id()` lives in database/schema.sql (§15) and not in the migration,
 * so it is stubbed here — with its real signature (TEXT), because the policies compare
 * it against TEXT columns and a `uuid` stub would fail for a reason that has nothing to
 * do with what is under proof.
 *
 * `anon`, `authenticated` and `service_role` are created because Supabase's project has
 * them, and this harness has to be able to say what each of them CAN and CANNOT do.
 * `service_role` in particular is the role the #3005 ACL grants EXECUTE back to.
 */
const STUBS = `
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

CREATE OR REPLACE FUNCTION requesting_user_id() RETURNS text AS $$
    SELECT auth.jwt() ->> 'sub';
$$ LANGUAGE sql STABLE;

CREATE TABLE IF NOT EXISTS users (
    firebase_uid TEXT PRIMARY KEY,
    email TEXT,
    role TEXT DEFAULT 'user'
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
        -- On a Supabase stack this role already exists WITH bypassrls; on a bare
        -- PostgreSQL it does not exist at all and is created here with the same
        -- attribute, because the probe has to measure the FUNCTION ACL and not the
        -- table policy underneath it.
        CREATE ROLE service_role BYPASSRLS;
    END IF;
END $$;

-- Supabase grants USAGE on the auth schema, and it is load-bearing rather than
-- cosmetic: requesting_user_id() is a plain SQL function that PostgreSQL INLINES into
-- every policy, so it runs as the INVOKER. Without the grant each policy raises
-- 'permission denied for schema auth' (42501) — the same SQLSTATE as an RLS refusal,
-- which is why the classifier below exists.
GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
`;

/** Impersonation + classification helpers, mirroring the #2989/#2994 harnesses. */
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

-- Returns the scalar a SELECT would produce, or the classified failure.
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
 *
 * The database is dropped even when the callback throws, and the harness waits for
 * backends to disappear first — a leftover connection makes DROP DATABASE fail, and a
 * leaked scratch database on a developer's machine is its own kind of mess.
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

/**
 * Normalises a `pg_get_functiondef` for comparison.
 *
 * The body is reproduced VERBATIM by PostgreSQL, comments included, so two textually
 * different-but-equivalent declarations compare unequal. Removing `--` lines and
 * collapsing whitespace leaves exactly the semantic content: names, argument types,
 * return type, volatility, config, and the SQL itself.
 *
 * @param {{proname: string, def: string}} row
 * @returns {string}
 */
function normaliseDef(row) {
  const code = row.def
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n')
      .replace(/\s+/g, ' ')
      .trim();
  return `${row.proname} :: ${code}`;
}

/**
 * Extracts one `[M95 #<issue>] §N` section from database/schema.sql.
 *
 * The compare against the migration is the point: the bible is what every agent is
 * told to read, so a schema.sql that declares a DIFFERENT predicate from the migration
 * is a drift that no test would otherwise catch (the #3025 defect was exactly this
 * class — the file described a database that did not exist).
 *
 * @param {string} marker
 * @returns {string}
 */
function extractSchemaSection(marker) {
  const schema = fs.readFileSync(SCHEMA_SQL, 'utf8');
  const markerIndex = schema.indexOf(marker);
  if (markerIndex < 0) {
    throw new Error(`database/schema.sql has no ${marker} section`);
  }
  const bannerStart = schema.lastIndexOf('-- ====', markerIndex);
  const nextSection = schema.indexOf('\n-- [M95 #', markerIndex);
  const end = nextSection < 0 ? schema.length : nextSection;
  return schema.slice(bannerStart, end);
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const CUST_1 = 'cust_1';
const CUST_2 = 'cust_2';
const CUST_3 = 'cust_3';
const OWNER_2 = 'owner_2';
const STAFF_1 = 'staff_1';
const ADMIN_1 = 'admin_1';
const ANON_EMAIL = 'visitor@example.com';

const B1 = 'b1';
const B2 = 'b2';

/** Conversations, as data — the independent oracle §3 compares the SQL against. */
const CONVERSATIONS = [
  {id: 'cnv_cb', kind: 'customer_business', businessId: B1},
  {id: 'cnv_cb2', kind: 'customer_business', businessId: B1},
  {id: 'cnv_cb3', kind: 'customer_business', businessId: B2},
  {id: 'cnv_support', kind: 'support', businessId: null},
  {id: 'cnv_deferred', kind: 'support', businessId: null},
  {id: 'cnv_anon', kind: 'customer_business', businessId: B1},
];

/**
 * The seats, written down rather than queried.
 *
 * This is the oracle for §3, and it is deliberately NOT a second SQL implementation of
 * the party predicate: deriving the expectation from the same helpers the store uses
 * would make the comparison circular.
 */
const SEATS = {
  cnv_cb: [
    {party_kind: 'customer', scope_id: null, seat_uid: CUST_1, unread: 2},
    {party_kind: 'business', scope_id: B1, seat_uid: CUST_1, unread: 0},
  ],
  cnv_cb2: [
    {party_kind: 'customer', scope_id: null, seat_uid: CUST_2, unread: 3},
    {party_kind: 'business', scope_id: B1, seat_uid: CUST_1, unread: 5},
  ],
  cnv_cb3: [
    {party_kind: 'customer', scope_id: null, seat_uid: CUST_1, unread: 0},
    {party_kind: 'business', scope_id: B2, seat_uid: OWNER_2, unread: 7},
  ],
  cnv_support: [
    {party_kind: 'customer', scope_id: null, seat_uid: CUST_1, unread: 1},
    {party_kind: 'platform', scope_id: null, seat_uid: ADMIN_1, unread: 0},
  ],
  cnv_deferred: [
    {party_kind: 'customer', scope_id: null, seat_uid: CUST_2, unread: 4},
  ],
  cnv_anon: [
    {party_kind: 'anon', scope_id: null, seat_uid: null, anon_email: ANON_EMAIL, unread: 6},
    {party_kind: 'business', scope_id: B1, seat_uid: CUST_1, unread: 0},
  ],
};

const customer1 = identity.buildCustomer(CUST_1);
const customer2 = identity.buildCustomer(CUST_2);
const customer3 = identity.buildCustomer(CUST_3);
const customer1AsB1 = identity.buildBusiness(CUST_1, B1);
const owner2AsB2 = identity.buildBusiness(OWNER_2, B2);
const staff1AsB1 = identity.buildEmployee(STAFF_1, B1);
const admin1 = identity.buildPlatform(ADMIN_1);
const anonVisitor = identity.buildAnon(ANON_EMAIL);

const THREAD_ROLES = {
  customer: 'customer', business: 'owner', employee: 'employee',
  platform: 'admin', anon: 'anon',
};

async function seedWorld(pool) {
  for (const [uid, email, role] of [
    [CUST_1, 'cust1@example.com', 'user'],
    [CUST_2, 'cust2@example.com', 'user'],
    [CUST_3, 'cust3@example.com', 'user'],
    [OWNER_2, 'owner2@example.com', 'business'],
    [STAFF_1, 'staff1@example.com', 'employee'],
    [ADMIN_1, 'admin@sampleapp.app', 'admin'],
  ]) {
    await pool.query(
        'INSERT INTO users (firebase_uid, email, role) VALUES ($1, $2, $3)',
        [uid, email, role]);
  }

  // cust_1 owns b1, so ONE account holds both a customer party and a business party.
  // That is the account #3005's per-capacity rule is about, and it is why the business
  // seat of cnv_cb and cnv_cb2 is cust_1's own uid: the "same human on both sides of
  // one thread" edge case, present in the data rather than described in a comment.
  await pool.query(
      `INSERT INTO business_profiles (business_id, owner_uid, name)
       VALUES ($1, $2, 'Proof Cafe'), ($3, $4, 'Other Cafe')`,
      [B1, CUST_1, B2, OWNER_2]);

  for (const conversation of CONVERSATIONS) {
    await pool.query(
        `INSERT INTO conversations
             (conversation_id, kind, business_id, thread_key, message_count)
         VALUES ($1, $2, $3, $4, 1)`,
        [conversation.id, conversation.kind, conversation.businessId,
          `mms:v1|proof|${conversation.id}`]);
  }

  for (const [conversationId, seats] of Object.entries(SEATS)) {
    for (const seat of seats) {
      await pool.query(
          `INSERT INTO conversation_participants
               (conversation_id, party_kind, scope_id, seat_uid, anon_email,
                thread_role, unread_count)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [conversationId, seat.party_kind, seat.scope_id, seat.seat_uid,
            seat.anon_email ?? null, THREAD_ROLES[seat.party_kind], seat.unread]);
    }
  }

  // One real message per conversation, so §8 can prove an un-block restores a thread
  // whose CONTENT was never touched.
  for (const conversation of CONVERSATIONS) {
    await pool.query(
        `INSERT INTO conversation_messages
             (message_id, conversation_id, sender_party_kind, sender_uid,
              sender_thread_role, kind, body, seq, client_message_id)
         VALUES ($1, $2, 'customer', $3, 'customer', 'text', $4, 1, $5)`,
        [`msg_${conversation.id}`, conversation.id,
          conversation.id === 'cnv_cb2' ? CUST_2 : CUST_1,
          `hello from ${conversation.id}`, `cm_${conversation.id}`]);
  }

  // Mirror Supabase's default table privileges so the RLS probes exercise the
  // POLICIES rather than the GRANTs. account_blocks and enforcement_actions are the
  // tables under proof; conversation_participants is needed because the severance
  // function reads it, and a client calling a function that reads it would otherwise
  // fail on the table grant instead of on the function's own ACL.
  await pool.query(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON ' +
      'account_blocks, enforcement_actions, conversation_participants, ' +
      'conversations, conversation_messages TO authenticated, anon');
  await pool.query(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON ' +
      'account_blocks, enforcement_actions TO service_role');
}

// ---------------------------------------------------------------------------
// Small helpers over the real stores
// ---------------------------------------------------------------------------

const quote = (value) => (value === null ? 'NULL' : `'${String(value).replace(/'/g, "''")}'`);

async function runAs(pool, role, sub, sql) {
  const {rows} = await pool.query(
      'SELECT _m95_query_as($1, $2, $3) AS r', [role, sub, sql]);
  return rows[0].r;
}

async function askAs(pool, role, sub, sql) {
  const {rows} = await pool.query(
      'SELECT _m95_ask_as($1, $2, $3) AS r', [role, sub, sql]);
  return rows[0].r;
}

/** The pair predicate, asked directly (as the backend pool, i.e. as the owner). */
async function pairSevered(pool, p, q) {
  const {rows} = await pool.query(
      'SELECT public.mms_pair_block_severs($1, $2, $3, $4, $5, $6) AS severed',
      [p.kind, p.scopeId ?? null, p.uid ?? null,
        q.kind, q.scopeId ?? null, q.uid ?? null]);
  return rows[0].severed === true;
}

/** The conversation predicate, asked directly. */
async function conversationSevered(pool, conversationId, party) {
  const {rows} = await pool.query(
      'SELECT public.mms_block_severs($1, $2, $3, $4) AS severed',
      [conversationId, party.kind, party.scopeId ?? null, party.uid ?? null]);
  return rows[0].severed === true;
}

function blockSpec({blocker, blockedUid = null, blockedBusinessId = null, reason = null}) {
  return {
    blockId: `blk_${Math.random().toString(36).slice(2, 12)}`,
    blocker: {uid: blocker.uid, kind: blocker.kind, scopeId: blocker.scopeId ?? null},
    blockedUid,
    blockedBusinessId,
    reason,
  };
}

/**
 * Places a block, runs `body` against it, removes it.
 *
 * Every probe therefore states its own fixture, and no probe can pass because an
 * earlier one left a row behind. The deletion also keeps §8's restoration probe honest
 * (it re-measures the state rather than assuming it).
 */
async function withBlock(store, spec, body) {
  const {row} = await store.insertBlock(spec);
  try {
    await body(row);
  } finally {
    await store.deleteOwnBlock({
      blockId: spec.blockId,
      party: spec.blocker,
    });
  }
}

// ---------------------------------------------------------------------------
// The proof
// ---------------------------------------------------------------------------

async function run(pool) {
  const blocks = new MmsBlockStore(pool);
  const conversations = new MmsConversationStore(pool);
  const ladder = new EnforcementStore(pool);

  // -------------------------------------------------------------------------
  section('1. mms_pair_block_severs — the primitive, both directions');
  // -------------------------------------------------------------------------

  check('with no blocks at all, nothing is severed',
      !(await pairSevered(pool, customer1, customer2)) &&
      !(await pairSevered(pool, customer1, customer1AsB1)));

  await withBlock(blocks, blockSpec({blocker: customer1, blockedUid: CUST_2}),
      async () => {
        check('a person block severs BOTH directions of the pair',
            (await pairSevered(pool, customer1, customer2)) &&
            (await pairSevered(pool, customer2, customer1)),
            'the blocked side cannot reach the blocker, and the blocker asked not to see them');

        check('it does not touch a third person',
            !(await pairSevered(pool, customer1, customer3)) &&
            !(await pairSevered(pool, customer3, customer2)));

        check('PER CAPACITY: the same account as a BUSINESS is a different party and is NOT severed',
            !(await pairSevered(pool, customer1AsB1, customer2)),
            'this is the deliberate consequence of the party model (#2988): a two-role ' +
            'account blocks in each capacity it wants protected — see docs §6.2');

        check('PER CAPACITY, the same answer in the other direction (the predicate is symmetric)',
            !(await pairSevered(pool, customer2, customer1AsB1)));
      });

  await withBlock(blocks,
      blockSpec({blocker: customer1AsB1, blockedBusinessId: B2}), async () => {
        check('a business blocking another BUSINESS severs that pair',
            (await pairSevered(pool, customer1AsB1, owner2AsB2)) &&
            (await pairSevered(pool, owner2AsB2, customer1AsB1)));

        check('a business block on b2 does not sever b1',
            !(await pairSevered(pool, identity.buildBusiness(OWNER_2, B1), customer1AsB1)),
            'the blocked side is an identity: business b2, not "businesses in general"');
      });

  await withBlock(blocks,
      blockSpec({blocker: customer1AsB1, blockedUid: CUST_2}), async () => {
        check('a business blocked a PERSON: any capacity of that human, from the business party, is severed',
            (await pairSevered(pool, customer2, customer1AsB1)) &&
            (await pairSevered(pool, customer1AsB1, customer2)));
      });

  check('NULL CASES: an anonymous party is never severed, in either position',
      !(await pairSevered(pool, anonVisitor, customer1AsB1)) &&
      !(await pairSevered(pool, customer1AsB1, anonVisitor)),
      'a visitor has no uid and account_blocks has no anon column (#2989), so a block ' +
      'against one cannot be expressed — their abuse control is the verified-address ' +
      'rule for visitor threads (docs §7)');

  const platformClaim = identity.partyFromClaim({party_kind: 'platform'});
  check('NULL CASES: a platform counterparty CLAIM (uid dropped) is never severed',
      platformClaim !== null && platformClaim.uid === null &&
      !(await pairSevered(pool, customer1, platformClaim)) &&
      !(await pairSevered(pool, platformClaim, customer1)),
      'partyFromClaim drops the uid for a platform claim, and a NULL uid matches no ' +
      'blocker — which is one of the two reasons a support thread stays reachable');

  // -------------------------------------------------------------------------
  section('2. mms_block_severs — conversations');
  // -------------------------------------------------------------------------

  await withBlock(blocks, blockSpec({blocker: customer1, blockedUid: CUST_2}),
      async () => {
        // THE PER-CAPACITY PIN, on one conversation. cust_1 blocked cust_2 as a CUSTOMER;
        // on cnv_cb2 cust_1 is the BUSINESS b1, which is a different party, so the thread
        // is untouched for both sides. This is not a gap in the predicate — it is the
        // rule the criterion asks for, and it is why a two-role account blocks in each
        // capacity it wants protected (docs/MMS_ARCHITECTURE.md §6.2).
        check('PER CAPACITY: a block placed as a CUSTOMER does not sever a thread where that account acts as a BUSINESS',
            !(await conversationSevered(pool, 'cnv_cb2', customer1)) &&
            !(await conversationSevered(pool, 'cnv_cb2', customer2)),
            'the same two humans, the same conversation, and the answer differs by which ' +
            'capacity placed the block');

        check('and leaves OTHER conversations of the same account alone',
            !(await conversationSevered(pool, 'cnv_cb3', customer1)) &&
            !(await conversationSevered(pool, 'cnv_support', customer1)));

        check('THE SAME HUMAN ON BOTH SIDES is not severed from their own thread',
            !(await conversationSevered(pool, 'cnv_cb', customer1)) &&
            !(await conversationSevered(pool, 'cnv_cb', customer1AsB1)),
            'cnv_cb seats cust_1 as the customer AND as the business: the counterparty ' +
            'set is matched by PARTY, not by uid, so a uid match cannot fold the ' +
            "caller's own seat into the counterparty set");

        check('a conversation the caller holds NO seat in is not severed',
            !(await conversationSevered(pool, 'cnv_cb2', staff1AsB1)),
            'so the refusal a stranger gets is the seat check\'s 404 and nothing else — ' +
            'the predicate adds no information to a request that was never authorised');
      });

  await withBlock(blocks,
      blockSpec({blocker: customer2, blockedBusinessId: B1}), async () => {
        check('blocking a BUSINESS severs the thread for the customer AND for every seat of the business',
            (await conversationSevered(pool, 'cnv_cb2', customer2)) &&
            (await conversationSevered(pool, 'cnv_cb2', customer1AsB1)));
      });

  await withBlock(blocks,
      blockSpec({blocker: customer1AsB1, blockedUid: CUST_2}), async () => {
        check('THE SAME PERSON, blocked from the BUSINESS capacity, severs cnv_cb2 for BOTH parties',
            (await conversationSevered(pool, 'cnv_cb2', customer1AsB1)) &&
            (await conversationSevered(pool, 'cnv_cb2', customer2)),
            'one row differs from the probe above in a single field — which capacity placed ' +
            'it — and the outcome flips, so the party scoping is doing the work rather ' +
            'than a uid comparison that happens to line up');
      });

  await withBlock(blocks,
      blockSpec({blocker: customer1, blockedUid: ADMIN_1}), async () => {
        check('a person-block on an admin DOES sever the support thread they hold a seat on',
            (await conversationSevered(pool, 'cnv_support', customer1)) &&
            (await conversationSevered(pool, 'cnv_support', admin1)),
            'DECIDED AND PINNED RATHER THAN DISCOVERED: the platform PARTY cannot be ' +
            'blocked (the API refuses it), but rule 2 says blocking a person blocks that ' +
            'human in every capacity they act in. An unanswered support thread — ' +
            'cnv_deferred, no platform seat — is untouched, and any other admin can ' +
            'answer, so the support CHANNEL survives the block');
      });

  check('an unanswered support thread has no counterparty, so nothing can sever it',
      !(await conversationSevered(pool, 'cnv_deferred', customer2)));

  check('an anonymous visitor is never severed from a thread they hold a seat on',
      !(await conversationSevered(pool, 'cnv_anon', anonVisitor)) &&
      !(await conversationSevered(pool, 'cnv_anon', customer1AsB1)),
      'and for the same reason a business cannot block a visitor: no column holds one');

  check('a self-owned business block WOULD sever — which is exactly why the API refuses it',
      await (async () => {
        await blocks.insertBlock(
            blockSpec({blocker: customer1, blockedBusinessId: B1}));
        const severed = await conversationSevered(pool, 'cnv_cb', customer1AsB1);
        await blocks.deleteOwnBlock({
          blockId: `${''}`, party: customer1,
        }).catch(() => {});
        await pool.query(
            'DELETE FROM account_blocks WHERE blocker_uid = $1 AND blocked_business_id = $2',
            [CUST_1, B1]);
        return severed;
      })(),
      'blocking the business you own hides your OWN messages from you — the data-loss ' +
      'shape chk_account_blocks_not_self (#2989) guards for uid targets');

  // -------------------------------------------------------------------------
  section('3. PARITY — the inbox and the gate cannot disagree');
  // -------------------------------------------------------------------------

  /**
   * The list query and the gate, over the full party x conversation matrix.
   *
   * The expectation is computed from the SEATS fixture in JavaScript and from the
   * predicate's own answer; the measurement is the REAL store's real SQL. If the two
   * ever diverge, a thread would be missing from an inbox while its endpoint still
   * answered it — or, worse, counted in a badge the user can never clear.
   */
  const parties = [
    ['customer cust_1', customer1],
    ['customer cust_2', customer2],
    ['customer cust_3 (no seats at all)', customer3],
    ['business b1 (cust_1)', customer1AsB1],
    ['business b2 (owner_2)', owner2AsB2],
    ['employee staff_1 at b1', staff1AsB1],
    ['platform admin_1', admin1],
    ['anon visitor@example.com', anonVisitor],
  ];

  function holdsSeat(party, conversationId) {
    return (SEATS[conversationId] || []).some((seat) => {
      if (seat.party_kind !== party.kind) return false;
      if ((seat.scope_id ?? null) !== (party.scopeId ?? null)) return false;
      if (party.kind === 'anon') {
        return String(seat.anon_email || '').toLowerCase() ===
          String(party.anonEmail || '').toLowerCase();
      }
      return seat.seat_uid === party.uid;
    });
  }

  async function parityFor(label, party) {
    const {rows} = await conversations.listConversationsForParty({party, limit: 50});
    const listed = new Set(rows.map((row) => row.conversation_id));

    const expected = new Set();
    for (const conversation of CONVERSATIONS) {
      if (!holdsSeat(party, conversation.id)) continue;
      if (await conversationSevered(pool, conversation.id, party)) continue;
      expected.add(conversation.id);
    }

    const summary = await conversations.getUnreadSummary({party});
    // The badge is measured against the same expected set: a badge that counts a
    // thread the list will not show is a number the user can never clear.
    const expectedUnread = CONVERSATIONS.reduce((total, conversation) => {
      if (!expected.has(conversation.id)) return total;
      return total + SEATS[conversation.id]
          .filter((seat) => {
            if (seat.party_kind !== party.kind) return false;
            if ((seat.scope_id ?? null) !== (party.scopeId ?? null)) return false;
            if (party.kind === 'anon') {
              return String(seat.anon_email || '').toLowerCase() ===
                String(party.anonEmail || '').toLowerCase();
            }
            return seat.seat_uid === party.uid;
          })
          .reduce((sum, seat) => sum + seat.unread, 0);
    }, 0);

    check(`PARITY ${label}: list = seats − severed, and the badge matches`,
        sameSet(listed, expected) && summary.unreadTotal === expectedUnread,
        `listed [${[...listed].sort().join(', ')}] vs expected ` +
        `[${[...expected].sort().join(', ')}]; unread ${summary.unreadTotal} vs ` +
        `${expectedUnread}`);
  }

  function sameSet(a, b) {
    if (a.size !== b.size) return false;
    for (const value of a) if (!b.has(value)) return false;
    return true;
  }

  // With no blocks, every seated party sees exactly their threads.
  for (const [label, party] of parties) {
    await parityFor(`${label} (no blocks)`, party);
  }

  // Now with blocks in place, and both sides of each pair measured.
  await withBlock(blocks, blockSpec({blocker: customer1, blockedUid: CUST_2}),
      async () => {
        for (const [label, party] of parties) {
          await parityFor(`${label} (cust_1 blocked cust_2)`, party);
        }
      });

  await withBlock(blocks,
      blockSpec({blocker: customer1AsB1, blockedBusinessId: B2}), async () => {
        for (const [label, party] of parties) {
          await parityFor(`${label} (b1 blocked b2)`, party);
        }
      });

  await withBlock(blocks,
      blockSpec({blocker: customer2, blockedBusinessId: B1}), async () => {
        for (const [label, party] of parties) {
          await parityFor(`${label} (cust_2 blocked b1)`, party);
        }
      });

  // -------------------------------------------------------------------------
  section('4. Constraints and the partial unique indexes');
  // -------------------------------------------------------------------------

  const specA = blockSpec({blocker: customer1, blockedUid: CUST_2, reason: 'spam'});
  const first = await blocks.insertBlock(specA);
  check('the first block of a pair inserts', first.created === true);

  const duplicate = await blocks.insertBlock(
      blockSpec({blocker: customer1, blockedUid: CUST_2, reason: 'spam again'}));
  const rowCount = await pool.query(
      'SELECT COUNT(*)::int AS n FROM account_blocks WHERE blocker_uid = $1 ' +
      'AND blocked_uid = $2', [CUST_1, CUST_2]);
  check('the same block twice conflicts instead of duplicating',
      duplicate.created === false && rowCount.rows[0].n === 1,
      'the partial unique index arbitrates, and ON CONFLICT DO NOTHING makes it a ' +
      'created:false rather than a 500 — so a retried POST is idempotent');

  const reRead = await blocks.findBlockByPair(
      {blocker: {uid: CUST_1, kind: 'customer', scopeId: null},
        blockedUid: CUST_2, blockedBusinessId: null});
  check('the existing row is re-readable with its ORIGINAL reason',
      reRead !== null && reRead.reason === 'spam',
      'a retry must not look like it rewrote the record');

  // THE PER-CAPACITY INSERT — the case #2989's index forbade.
  const asBusiness = await blocks.insertBlock(
      blockSpec({blocker: customer1AsB1, blockedUid: CUST_2, reason: 'work'}));
  const twoCapacities = await pool.query(
      'SELECT COUNT(*)::int AS n FROM account_blocks WHERE blocker_uid = $1 ' +
      'AND blocked_uid = $2', [CUST_1, CUST_2]);
  check('ONE ACCOUNT can block the same person in BOTH capacities (two rows)',
      asBusiness.created === true && twoCapacities.rows[0].n === 2,
      'the criterion "a block placed as a customer does not silently apply to a ' +
      'different capacity" is unsatisfiable if the second block cannot exist: the ' +
      'client would be told created:false while its other capacity stayed unprotected');

  const conflictingSpec = blockSpec({blocker: customer1, blockedUid: CUST_2});
  const sameCapacityAgain = await blocks.insertBlock(conflictingSpec);
  check('but the SAME capacity twice is still a conflict',
      sameCapacityAgain.created === false,
      'so the index still means "one block per (party, target)", which is what makes ' +
      'idempotency work at all');

  await pool.query('DELETE FROM account_blocks');

  async function expectSqlState(name, sql, params, sqlstate) {
    let observed = 'no error';
    try {
      await pool.query(sql, params);
    } catch (error) {
      observed = error.code;
    }
    check(name, observed === sqlstate, `observed ${observed}`);
  }

  await expectSqlState('chk_account_blocks_target: both targets set is refused',
      `INSERT INTO account_blocks
           (block_id, blocker_uid, blocker_party_kind, blocked_uid, blocked_business_id)
       VALUES ('blk_both', $1, 'customer', $2, $3)`,
      [CUST_1, CUST_2, B1], '23514');

  await expectSqlState('chk_account_blocks_target: neither target set is refused',
      `INSERT INTO account_blocks (block_id, blocker_uid, blocker_party_kind)
       VALUES ('blk_none', $1, 'customer')`,
      [CUST_1], '23514');

  await expectSqlState('chk_account_blocks_not_self: blocking yourself is refused',
      `INSERT INTO account_blocks
           (block_id, blocker_uid, blocker_party_kind, blocked_uid)
       VALUES ('blk_self', $1, 'customer', $1)`,
      [CUST_1], '23514');

  await expectSqlState('chk_account_blocks_reason_not_blank: an empty reason is refused',
      `INSERT INTO account_blocks
           (block_id, blocker_uid, blocker_party_kind, blocked_uid, reason)
       VALUES ('blk_blank', $1, 'customer', $2, '   ')`,
      [CUST_1, CUST_2], '23514');

  await expectSqlState('chk_account_blocks_scope: a scoped blocker must name a scope',
      `INSERT INTO account_blocks
           (block_id, blocker_uid, blocker_party_kind, blocked_uid)
       VALUES ('blk_scope', $1, 'business', $2)`,
      [CUST_1, CUST_2], '23514');

  const cascade = await pool.query(
      `INSERT INTO account_blocks
           (block_id, blocker_uid, blocker_party_kind, blocked_uid, blocked_business_id)
       VALUES ('blk_bad_business', $1, 'customer', NULL, 'no_such_business')
       RETURNING block_id`,
      [CUST_1]).then(() => 'inserted').catch((error) => error.code);
  check('blocked_business_id is a real foreign key, so a typo cannot be stored',
      cascade === '23503',
      `observed ${cascade} — which is why block_service.js proves the target exists ` +
      'before inserting rather than letting a 500 escape');

  // -------------------------------------------------------------------------
  section('5. RLS — the blocked party has no door');
  // -------------------------------------------------------------------------

  const rlsSpec = blockSpec({blocker: customer1, blockedUid: CUST_2, reason: 'harassment'});
  const rlsBlock = await blocks.insertBlock(rlsSpec);

  const blockerSees = await runAs(pool, 'authenticated', CUST_1,
      'SELECT block_id FROM account_blocks');
  check('the blocker reads their own block', blockerSees === 'rows:1',
      `observed ${blockerSees}`);

  const blockedSees = await runAs(pool, 'authenticated', CUST_2,
      'SELECT block_id FROM account_blocks');
  check('THE BLOCKED PARTY SEES ZERO ROWS — and not an error',
      blockedSees === 'rows:0',
      `observed ${blockedSees}. rows:0 rather than RLS_DENIED is the point: the policy ` +
      'admits the row to nobody rather than refusing the table, so the block is ' +
      'invisible instead of conspicuous');

  const thirdPartySees = await runAs(pool, 'authenticated', CUST_3,
      'SELECT block_id FROM account_blocks');
  check('a third party sees zero rows too', thirdPartySees === 'rows:0',
      `observed ${thirdPartySees}`);

  const insertAsSelf = await runAs(pool, 'authenticated', CUST_1,
      `INSERT INTO account_blocks (block_id, blocker_uid, blocker_party_kind, blocked_uid)
       VALUES ('blk_client_self', '${CUST_1}', 'customer', '${CUST_3}')`);
  check('a client may insert a block as ITSELF', insertAsSelf === 'rows:1',
      `observed ${insertAsSelf}`);

  const insertAsOther = await runAs(pool, 'authenticated', CUST_1,
      `INSERT INTO account_blocks (block_id, blocker_uid, blocker_party_kind, blocked_uid)
       VALUES ('blk_client_other', '${CUST_2}', 'customer', '${CUST_3}')`);
  check('a client may NOT insert a block someone else placed', insertAsOther === 'RLS_DENIED',
      `observed ${insertAsOther}`);

  const updateAsClient = await runAs(pool, 'authenticated', CUST_1,
      `UPDATE account_blocks SET reason = 'edited' WHERE block_id = '${rlsSpec.blockId}'`);
  const reasonAfter = await pool.query(
      'SELECT reason FROM account_blocks WHERE block_id = $1', [rlsSpec.blockId]);
  check('a client may not EDIT a block (no update policy, so nothing matches)',
      updateAsClient === 'rows:0' && reasonAfter.rows[0].reason === 'harassment',
      `observed ${updateAsClient}; the reason is untouched`);

  const deleteAsOther = await runAs(pool, 'authenticated', CUST_2,
      `DELETE FROM account_blocks WHERE block_id = '${rlsSpec.blockId}'`);
  const stillThere = await pool.query(
      'SELECT COUNT(*)::int AS n FROM account_blocks WHERE block_id = $1',
      [rlsSpec.blockId]);
  check('the BLOCKED party cannot lift the block against them',
      deleteAsOther === 'rows:0' && stillThere.rows[0].n === 1,
      `observed ${deleteAsOther} — the worst imaginable failure direction for this ` +
      'control, so it is measured rather than assumed');

  const deleteAsBlocker = await runAs(pool, 'authenticated', CUST_1,
      `DELETE FROM account_blocks WHERE block_id = '${rlsSpec.blockId}'`);
  check('the blocker CAN un-block (no support ticket required)',
      deleteAsBlocker === 'rows:1', `observed ${deleteAsBlocker}`);

  await pool.query('DELETE FROM account_blocks');

  // -------------------------------------------------------------------------
  section('6. THE POSTGREST ORACLE — is "did X block me?" answerable?');
  // -------------------------------------------------------------------------
  // Supabase exposes `public` over PostgREST as POST /rest/v1/rpc/<fn>, reachable with
  // the anon key that ships inside the app. `mms_pair_block_severs(p := me, q := anyone)`
  // evaluates "did `anyone` block `me`?" — so if a client can call it, #3005's no-oracle
  // rule is broken by the database rather than by any route of ours.
  //
  // There are TWO independent controls, and this section measures each one separately
  // instead of asserting the combination:
  //   1. RLS. Both functions are INVOKER-rights, so they read account_blocks through the
  //      caller's own policies — and the #2989 policy admits only the blocker's rows.
  //      A non-admin therefore cannot see the row that would answer the question.
  //   2. The function ACL (this migration's REVOKE block).
  // The third measurement is the one that shows (2) is not decoration: an in-app ADMIN
  // passes `is_platform_admin()` in RLS, so with only control (1) an admin CAN read who
  // blocked whom through rpc.

  const oracleSql = (victimUid) =>
    'SELECT public.mms_pair_block_severs(' +
    "'customer', NULL, " + quote(victimUid) + ', ' +
    "'customer', NULL, " + quote(CUST_1) + ')';

  const hasExecute = async (role) => {
    const {rows} = await pool.query(
        `SELECT has_function_privilege($1, 'public.mms_pair_block_severs(text, text, ` +
        `text, text, text, text)', 'EXECUTE') AS can`, [role]);
    return rows[0].can === true;
  };

  await blocks.insertBlock(blockSpec({blocker: customer1, blockedUid: CUST_2}));

  check('CONTROL 2: the ACL gives EXECUTE to neither authenticated nor anon',
      (await hasExecute('authenticated')) === false &&
      (await hasExecute('anon')) === false);

  check('CONTROL 2: and service_role keeps it — the Supabase service key is not broken',
      (await hasExecute('service_role')) === true);

  const oracleAsClient = await askAs(pool, 'authenticated', CUST_2, oracleSql(CUST_2));
  check('a signed-in user CANNOT call rpc/mms_pair_block_severs — the call is refused',
      String(oracleAsClient).startsWith('ERR:42501'),
      `observed ${oracleAsClient}`);

  const oracleOnConversation = await askAs(pool, 'authenticated', CUST_2,
      `SELECT public.mms_block_severs('cnv_cb2', 'customer', NULL, ${quote(CUST_2)})`);
  check('nor rpc/mms_block_severs, which answers the same question one thread at a time',
      String(oracleOnConversation).startsWith('ERR:42501'),
      `observed ${oracleOnConversation}`);

  // CONTROL 1, measured on its own: open the ACL and RLS still closes the question for
  // an ordinary account.
  await pool.query(
      'GRANT EXECUTE ON FUNCTION ' +
      'public.mms_pair_block_severs(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated');
  const oracleUnderRlsOnly = await askAs(pool, 'authenticated', CUST_2, oracleSql(CUST_2));
  check('CONTROL 1: with the ACL OPEN, RLS still stops the blocked party from learning it',
      oracleUnderRlsOnly === 'false',
      `observed ${oracleUnderRlsOnly}. The functions are invoker-rights and account_blocks ` +
      'admits only the blocker\'s rows, so the EXPLOITABLE direction reads nothing — this ' +
      'is the storage guarantee #2989 claimed for the word "silently", now measured');

  const adminUnderRls = await askAs(pool, 'authenticated', ADMIN_1, oracleSql(CUST_2));
  check('CONTROL 2 IS NOT DECORATION: an in-app ADMIN passes is_platform_admin(), so RLS alone lets them read who blocked whom',
      adminUnderRls === 'true',
      `observed ${adminUnderRls} as admin_1. An admin can read every block row legitimately, ` +
      'so this is not itself a leak — but it is the proof that the ACL is a real second ' +
      'layer, and it is the shape any future policy that widens visibility would reopen ' +
      'for anyone');

  // BOTH CONTROLS OFF: the oracle, live.
  await pool.query('ALTER TABLE account_blocks DISABLE ROW LEVEL SECURITY');
  const oracleUnleashed = await askAs(pool, 'authenticated', CUST_2, oracleSql(CUST_2));
  const bystander = await askAs(pool, 'authenticated', CUST_3, oracleSql(CUST_3));
  check('BOTH CONTROLS OFF: the same call answers "true" for the blocked party, and "false" for anyone else',
      oracleUnleashed === 'true' && bystander === 'false',
      `observed ${oracleUnleashed} / ${bystander} — a true/false answer to "was I blocked?" ` +
      'for any victim a caller names, which is exactly what the pair of controls prevents');

  await pool.query('ALTER TABLE account_blocks ENABLE ROW LEVEL SECURITY');
  await pool.query(
      'REVOKE ALL ON FUNCTION ' +
      'public.mms_pair_block_severs(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM authenticated');

  // -------------------------------------------------------------------------
  section('7. The enforcement ladder — what denies sending');
  // -------------------------------------------------------------------------

  async function addAction({uid = CUST_1, action, expiresAt = null, reason = null,
    createdBy = 'system'}) {
    const {rows} = await pool.query(
        `INSERT INTO enforcement_actions
             (action_id, uid, action, reason, expires_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING action_id`,
        [`act_${Math.random().toString(36).slice(2, 12)}`, uid, action, reason,
          expiresAt, createdBy]);
    return rows[0].action_id;
  }

  check('no ladder rows at all → nothing in force',
      (await ladder.findActiveRestriction({uid: CUST_1})) === null);

  await addAction({action: 'warning', reason: 'first warning'});
  check('a WARNING alone does not deny sending',
      (await ladder.findActiveRestriction({uid: CUST_1})) === null,
      'a warning that silently silenced an account would be indistinguishable from ' +
      'the suspension it is not');

  await addAction({action: 'content_removal', reason: 'one message removed'});
  check('a CONTENT_REMOVAL alone does not deny sending',
      (await ladder.findActiveRestriction({uid: CUST_1})) === null,
      'it is aimed at one piece of content, not at the account\'s voice');

  await addAction({
    action: 'suspension',
    expiresAt: new Date(Date.now() - 3600 * 1000).toISOString(),
    reason: 'expired',
  });
  check('an EXPIRED suspension does not deny sending',
      (await ladder.findActiveRestriction({uid: CUST_1})) === null,
      'the expiry IS the reversal — enforcement_actions is append-only, so a ' +
      'suspension has to end by itself');

  await addAction({
    action: 'suspension',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    reason: 'repeated harassment',
  });
  const active = await ladder.findActiveRestriction({uid: CUST_1});
  check('an ACTIVE suspension denies sending, with its reason and expiry',
      active !== null && active.action === 'suspension' &&
      active.reason === 'repeated harassment' && active.expires_at !== null,
      'the refusal is spoken out loud on purpose: the subject may read their own ' +
      'ladder rows (#2989), and a refusal nobody can explain is indistinguishable ' +
      'from a bug');

  await addAction({action: 'termination', reason: 'illegal goods'});
  const terminated = await ladder.findActiveRestriction({uid: CUST_1});
  check('a TERMINATION WINS over a suspension — severity before recency',
      terminated !== null && terminated.action === 'termination',
      'reporting the newest row instead would let the harsher, permanent action hide ' +
      'behind a softer one');

  const otherAccount = await ladder.findActiveRestriction({uid: CUST_3});
  check('the ladder is per ACCOUNT, so another account is unaffected', otherAccount === null);

  // TWO layers again, and they answer differently on purpose: a CLIENT's update matches
  // no row (the policy is USING (FALSE)), so it reports rows:0 rather than an error —
  // while the OWNER hits the append-only trigger and is told why. Both end with the
  // history unchanged, which is the property that matters.
  const editAsClient = await runAs(pool, 'authenticated', CUST_1,
      "UPDATE enforcement_actions SET reason = 'appealed' WHERE uid = 'cust_1'");
  const editAsOwner = await pool.query(
      "UPDATE enforcement_actions SET reason = 'appealed' WHERE uid = 'cust_1'")
      .then(() => 'updated').catch((error) => error.code);
  const editedRows = await pool.query(
      "SELECT COUNT(*)::int AS n FROM enforcement_actions WHERE reason = 'appealed'");
  check('the ladder is APPEND-ONLY: neither a client nor the owner can rewrite history',
      editAsClient === 'rows:0' && editAsOwner === '23001' && editedRows.rows[0].n === 0,
      `client: ${editAsClient} (the policy matches no row), owner: ${editAsOwner} ` +
      '(the trigger says why), rows changed: ' + editedRows.rows[0].n);

  const deleteAsOwner = await pool.query(
      'DELETE FROM enforcement_actions').then(
      () => 'deleted').catch((error) => error.code);
  check('and DELETE is refused for every role, the owner included — history is not state',
      deleteAsOwner === '23001', `observed ${deleteAsOwner}`);

  const expectedSubjectRows = await pool.query(
      "SELECT COUNT(*)::int AS n FROM enforcement_actions WHERE uid = 'cust_1'");
  const subjectReads = await runAs(pool, 'authenticated', CUST_1,
      "SELECT action FROM enforcement_actions WHERE uid = 'cust_1'");
  check('the subject reads their own ladder rows',
      subjectReads === `rows:${expectedSubjectRows.rows[0].n}` &&
      expectedSubjectRows.rows[0].n > 0,
      `observed ${subjectReads} of ${expectedSubjectRows.rows[0].n} — a suspension whose ` +
      'reason nobody can see is indistinguishable from a bug (#2989)');

  const otherReads = await runAs(pool, 'authenticated', CUST_3,
      "SELECT action FROM enforcement_actions WHERE uid = 'cust_1'");
  check('and nobody else does', otherReads === 'rows:0', `observed ${otherReads}`);

  await clearLadder(pool);
  await pool.query('DELETE FROM account_blocks');

  // -------------------------------------------------------------------------
  section('8. Un-blocking restores everything — nothing was destroyed');
  // -------------------------------------------------------------------------

  // cust_2 blocks the business b1 — a block that genuinely severs cnv_cb2 (a
  // customer-capacity PERSON block on cust_2 would not: see §2's per-capacity pin).
  const restoreSpec = blockSpec({blocker: customer2, blockedBusinessId: B1});
  await blocks.insertBlock(restoreSpec);

  const severedWhileBlocked = await conversationSevered(pool, 'cnv_cb2', customer2);
  const listedWhileBlocked = await conversations.listConversationsForParty(
      {party: customer2, limit: 50});
  const messagesWhileBlocked = await conversations.listMessages(
      {conversationId: 'cnv_cb2', limit: 50});

  await blocks.deleteOwnBlock({blockId: restoreSpec.blockId, party: restoreSpec.blocker});

  const severedAfter = await conversationSevered(pool, 'cnv_cb2', customer2);
  const listedAfter = await conversations.listConversationsForParty(
      {party: customer2, limit: 50});
  const messagesAfter = await conversations.listMessages(
      {conversationId: 'cnv_cb2', limit: 50});
  const rowStillThere = await pool.query(
      `SELECT COUNT(*)::int AS n FROM conversation_messages
        WHERE conversation_id = 'cnv_cb2'`);

  check('blocked: severed, absent from the inbox, and the messages survive untouched',
      severedWhileBlocked === true &&
      !listedWhileBlocked.rows.some((row) => row.conversation_id === 'cnv_cb2') &&
      messagesWhileBlocked.rows.length === 1,
      'HIDDEN, NOT DELETED: the row is still readable by the store, and the block is ' +
      'a view filter — deleting the blocked party\'s record from under them would be a ' +
      'worse failure than the block');

  check('un-blocked: the same conversation, its message and the inbox entry come back',
      severedAfter === false &&
      listedAfter.rows.some((row) => row.conversation_id === 'cnv_cb2') &&
      messagesAfter.rows.length === 1 &&
      rowStillThere.rows[0].n === 1,
      'reversibility proven on the SAME fixture, so nothing had to be recreated');

  await pool.query('DELETE FROM account_blocks');

  // -------------------------------------------------------------------------
  section('9. RED HALF — the schema/index mutations');
  // -------------------------------------------------------------------------

  await blocks.insertBlock(blockSpec({blocker: customer2, blockedBusinessId: B1}));
  const beforeMutation = await conversationSevered(pool, 'cnv_cb2', customer2);

  const predicateSource = fs.readFileSync(MIGRATION_3005, 'utf8');
  // The mutation replaces the predicate body with FALSE, which is what "forgot to
  // consult the block table" looks like one layer down.
  await pool.query(`
    CREATE OR REPLACE FUNCTION public.mms_block_severs(
        p_conversation_id TEXT, p_kind TEXT, p_scope_id TEXT, p_uid TEXT)
    RETURNS BOOLEAN LANGUAGE sql STABLE AS $$ SELECT FALSE $$;
  `);
  await pool.query(`
    CREATE OR REPLACE FUNCTION public.mms_pair_block_severs(
        p_kind TEXT, p_scope_id TEXT, p_uid TEXT,
        q_kind TEXT, q_scope_id TEXT, q_uid TEXT)
    RETURNS BOOLEAN LANGUAGE sql STABLE AS $$ SELECT FALSE $$;
  `);

  const afterGateMutation = await conversationSevered(pool, 'cnv_cb2', customer2);
  const listedAfterMutation = await conversations.listConversationsForParty(
      {party: customer2, limit: 50});
  check('MUTATION: with the predicate returning FALSE, a severed thread REAPPEARS for both parties',
      beforeMutation === true && afterGateMutation === false &&
      listedAfterMutation.rows.some((row) => row.conversation_id === 'cnv_cb2'),
      'the refusal and the inbox exclusion both come from this one function, so ' +
      'weakening it re-opens both at once — which is the parity claim, measured');
  check('MUTATION: and the pair gate goes quiet too',
      (await blocks.pairIsSeveredForParty({
        party: customer2,
        counterparty: identity.buildCustomer(CUST_1),
      })) === false,
      'a blocked party would then be able to open a thread with the blocker');

  await pool.query(predicateSource);

  // The index mutation, in the order that mirrors reality: the FIRST capacity's block
  // exists, then the account blocks the same person from its OTHER capacity.
  await pool.query('DELETE FROM account_blocks');
  const businessFirst = await blocks.insertBlock(
      blockSpec({blocker: customer1AsB1, blockedUid: CUST_2, reason: 'work'}));
  await pool.query('DROP INDEX IF EXISTS uq_account_blocks_person');
  await pool.query(
      `CREATE UNIQUE INDEX uq_account_blocks_person ON account_blocks(blocker_uid, blocked_uid)
         WHERE blocked_uid IS NOT NULL`);
  const perCapacityUnderOldIndex = await blocks.insertBlock(
      blockSpec({blocker: customer1, blockedUid: CUST_2, reason: 'personal'}));
  const rowsUnderOldIndex = await pool.query(
      'SELECT COUNT(*)::int AS n FROM account_blocks WHERE blocker_uid = $1 ' +
      'AND blocked_uid = $2', [CUST_1, CUST_2]);
  check('MUTATION: with #2989\'s index restored, the SECOND capacity\'s block is a silent no-op',
      businessFirst.created === true && perCapacityUnderOldIndex.created === false &&
      rowsUnderOldIndex.rows[0].n === 1,
      'the client is handed created:false and the EXISTING row while its other capacity ' +
      'stays unprotected — no error, no warning, and a block that appears to be in ' +
      'place. That is the silent safety failure this migration\'s index change removes');

  await pool.query('DROP INDEX IF EXISTS uq_account_blocks_person');
  await pool.query(predicateSource);
  await pool.query('DELETE FROM account_blocks');

  // -------------------------------------------------------------------------
  section('10. RED HALF — the enforcement query mutation (JS)');
  // -------------------------------------------------------------------------

  const ENFORCEMENT_PATH = path.join(SERVICES, 'enforcement_store.js');

  function mutantEnforcement() {
    const source = fs.readFileSync(ENFORCEMENT_PATH, 'utf8');
    const denial = '            AND (action = \'termination\'\n' +
      '                 OR (action = \'suspension\' AND expires_at > now()))';
    const tolerance = '            AND action IN (\'termination\', \'suspension\')';
    // A function replacer, not a string: in a string replacement `$$` collapses to `$`,
    // which silently rewrites any `$$` in the replacement (the #2994 harness lost a
    // proof to exactly that).
    const mutantSource = source.replace(denial, () => tolerance);
    if (mutantSource === source) {
      throw new Error(
          'the mutation target was not found in enforcement_store.js — this proof ' +
          'would silently prove nothing. Update the exact string.');
    }
    const mutant = new Module(ENFORCEMENT_PATH, null);
    mutant.filename = ENFORCEMENT_PATH;
    mutant.paths = Module._nodeModulePaths(path.dirname(ENFORCEMENT_PATH));
    mutant._compile(mutantSource, ENFORCEMENT_PATH);
    return mutant.exports.EnforcementStore;
  }

  await addAction({
    action: 'suspension',
    expiresAt: new Date(Date.now() - 3600 * 1000).toISOString(),
    reason: 'expired',
  });
  const realLadder = await ladder.findActiveRestriction({uid: CUST_1});
  const MutantLadder = mutantEnforcement();
  const mutantedRestriction = await new MutantLadder(pool)
      .findActiveRestriction({uid: CUST_1});
  check('MUTATION: dropping the expiry guard makes an EXPIRED suspension silence the account',
      realLadder === null && mutantedRestriction !== null &&
      mutantedRestriction.action === 'suspension',
      'a suspension that never expires is a termination nobody decided on');

  await clearLadder(pool);
}

/**
 * Empties `enforcement_actions`.
 *
 * The append-only trigger refuses DELETE for EVERY role including the owner — which is
 * the point of that table and also why cleaning a scratch database has to disable it
 * first. Doing it here, in a throwaway database that is dropped moments later, is the
 * only place that is legitimate; nothing in the product may ever do this.
 */
async function clearLadder(pool) {
  await pool.query('ALTER TABLE enforcement_actions DISABLE TRIGGER trg_enforcement_actions_append_only');
  await pool.query('DELETE FROM enforcement_actions');
  await pool.query('ALTER TABLE enforcement_actions ENABLE TRIGGER trg_enforcement_actions_append_only');
}

// ---------------------------------------------------------------------------
// schema.sql §21 declares the same two functions as the migration
// ---------------------------------------------------------------------------

async function proveSchemaEquivalence() {
  const sectionSql = extractSchemaSection('-- [M95 #3005] §21');
  const readFunctions = async (pool) => {
    const {rows} = await pool.query(
        `SELECT p.proname, pg_get_functiondef(p.oid) AS def
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname IN
                ('mms_pair_block_severs', 'mms_block_severs')
          ORDER BY p.proname`);
    return rows;
  };

  // The INDEXES too, not only the functions: the change that made the per-capacity
  // rule satisfiable is an index, and an index definition that exists in the migration
  // but not in the bible is the same drift in a different object type.
  const readIndexes = async (pool) => {
    const {rows} = await pool.query(
        `SELECT indexname, indexdef FROM pg_indexes
          WHERE schemaname = 'public' AND tablename = 'account_blocks'
          ORDER BY indexname`);
    return rows;
  };

  let fromMigration = null;
  let fromSchema = null;
  let indexesMigration = null;
  let indexesSchema = null;

  await withDatabase(PROOF_DB, [
    STUBS, HARNESS_SQL,
    fs.readFileSync(MIGRATION_2988, 'utf8'),
    fs.readFileSync(MIGRATION_2989, 'utf8'),
    fs.readFileSync(MIGRATION_3005, 'utf8'),
  ], async (pool) => {
    fromMigration = await readFunctions(pool);
    indexesMigration = await readIndexes(pool);
  });

  await withDatabase(SCHEMA_DB, [
    STUBS, HARNESS_SQL,
    fs.readFileSync(MIGRATION_2988, 'utf8'),
    fs.readFileSync(MIGRATION_2989, 'utf8'),
    sectionSql,
  ], async (pool) => {
    fromSchema = await readFunctions(pool);
    indexesSchema = await readIndexes(pool);
  });

  check('schema.sql §21 declares both functions',
      fromSchema.length === 2 && fromMigration.length === 2,
      `schema.sql: ${fromSchema.map((row) => row.proname).join(', ')}`);

  const migrationDefs = fromMigration.map(normaliseDef).join('\n---\n');
  const schemaDefs = fromSchema.map(normaliseDef).join('\n---\n');
  check('and declares them IDENTICALLY to the migration — the bible matches what ships',
      migrationDefs === schemaDefs,
      'a schema.sql that describes a different predicate is the #3025 class of defect: ' +
      'the file every agent is told to read stops being true. (Comments and whitespace ' +
      'are normalised away: they are the only legitimate difference, and a comment is ' +
      'not part of the predicate)');

  const migrationIndexes = indexesMigration
      .map((row) => `${row.indexname} :: ${row.indexdef}`).join('\n');
  const schemaIndexes = indexesSchema
      .map((row) => `${row.indexname} :: ${row.indexdef}`).join('\n');
  check('and declares the account_blocks INDEXES identically, party-aware unique index included',
      migrationIndexes === schemaIndexes &&
      migrationIndexes.includes('COALESCE(blocker_scope_id, \'~\'::text)'),
      `${indexesMigration.length} indexes compared; the party-aware key is present`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

(async () => {
  console.log('M95 #3005 — block severance + enforcement proof (real PostgreSQL)');

  await withDatabase(PROOF_DB, [
    STUBS, HARNESS_SQL,
    fs.readFileSync(MIGRATION_2988, 'utf8'),
    fs.readFileSync(MIGRATION_2989, 'utf8'),
    fs.readFileSync(MIGRATION_3005, 'utf8'),
    // Applying it twice must be a no-op: CREATE OR REPLACE plus guarded REVOKEs.
    fs.readFileSync(MIGRATION_3005, 'utf8'),
  ], async (pool) => {
    await seedWorld(pool);
    await run(pool);
  });

  section('11. database/schema.sql §21 ≡ the migration');
  await proveSchemaEquivalence();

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
