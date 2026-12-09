#!/usr/bin/env node
// ============================================================================
// M95 #3010 — the VISITOR PIPELINE proof (committed, repeatable)
// ============================================================================
// WHY THIS EXISTS
//   Everything about the visitor path was verified in pieces: the link/token module
//   and the service against doubles, the SQL against a real PostgreSQL, the routes
//   against fake services. The DEPLOYED api then answered the first real confirmation
//   with `Cannot read properties of null (reading 'uid')` — a null-token dereference in
//   `message_service.js` that no suite could see, because every suite on that path
//   either stubbed the message service or ran as an authenticated caller.
//
//   This harness closes that layer: the REAL visitor service, the REAL conversation
//   service, the REAL send path (velocity, block gate, enforcement, seat check), the
//   REAL outbox and the REAL SQL — against a real database, in one process, with no
//   deploy and no network. It is the regression proof for the bug above, and the
//   mutation claims at the bottom show it fails without its fixes.
//
// WHAT IT PROVES
//   1. submit: a pending row and a confirmation mail, and NO conversation, NO message,
//      NO seat — "the business cannot see it" is a property of the model
//   2. confirm: the thread is created as customer/business with the LITERAL
//      cross-language thread key, the anon seat IS the address (no uid), the business
//      seat names the owner, and the held message lands with its DETERMINISTIC
//      idempotency key (`vc_<verification id>`)
//   3. …and the send produced its outbox units and its bell row for the business
//   4. re-presenting the same confirmation returns the SAME thread and creates NOTHING
//   5. the read link reads the thread, and the visitor's reply travels the same path
//   6. negatives: another address cannot read that thread; an unknown token is 404; an
//      EXPIRED token is 410 — the last one being the SQL's predicate, not the service's
//      belief
//   7. THE BUSINESS REPLIES (#3010): the owner's reply is emailed to the visitor with a
//      READ LINK minted at send time, the link decodes to that visitor's own seat, and
//      the visitor uses it to CONTINUE a conversation whose confirmation link is spent
//   8. MUTATION PROOFS, each loaded from the real source in memory:
//      (a) `message_service.js`: the account-uid guard reverted to `decodedToken.uid`
//          -> the journey dies with the exact live production error
//      (b) `party_capacity.js`: the visitor identity source ignored (visitorEmail = '')
//          -> confirmation is refused as unauthenticated
//      (c) `visitor_verification_store.js`: the expiry predicate dropped from [consume]
//          -> an expired confirmation succeeds
//      (d) `message_service.js`: the readUrl wiring dropped -> the reply email still
//          goes out and still carries the reply, but has no way back
//      A sha256 of every mutated file is taken at startup and re-checked at teardown.
//
//   It creates a throwaway database, applies the real migrations to it, and DROPS it at
//   the end. It never touches a live database, and refuses to run against a non-local
//   host.
//
// Usage:
//   node _dev/m95_3010_visitor_pipeline_proof.js
//   MMS_PROOF_DB_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres \
//     node _dev/m95_3010_visitor_pipeline_proof.js
//
// Author: Muhammad Ishaq Khan
// Issue: M95 #3010

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Module = require('module');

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

const ROOT = path.join(__dirname, '..');
const FUNCTIONS = path.join(ROOT, 'functions');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');

// The SAME decoder the website route uses (#3010). Loaded here so the reply leg proves
// the mailed link decodes to a (conversation, address) pair, not merely that a string
// was concatenated into an email body.
const {verifyVisitorLink} = require(path.join(FUNCTIONS, 'utils', 'mms_visitor_link'));

// The whole MMS chain the visitor path touches, in dependency order. 2998 (realtime
// publication) and 3007 (moderation queue) are absent on purpose: neither is reachable
// from this journey, and a Supabase publication is not something a bare PostgreSQL has.
const MIGRATIONS = [
  '20260906010000_m22_ens_server_store.sql',
  '20260921000000_m95_2988_mms_conversation_core.sql',
  '20260921000100_m95_2996_message_velocity.sql',
  '20260921000200_m95_2989_safety_core.sql',
  '20260921000400_m95_3005_block_severance.sql',
  '20260921000500_m95_2997_outbox.sql',
  '20260922000000_m95_3003_business_inbox_grants.sql',
  '20260923000000_m95_3004_report_flow.sql',
  '20260926000100_m95_3010_visitor_contact.sql',
];

const ADMIN_URL = process.env.MMS_PROOF_DB_URL ||
  'postgres://postgres:postgres@127.0.0.1:54322/postgres';
const PROOF_DB = process.env.MMS_PROOF_DB_NAME || 'm95_3010_pipeline';

const SOURCES = {
  messageService: path.join(FUNCTIONS, 'services', 'mms', 'message_service.js'),
  partyCapacity: path.join(FUNCTIONS, 'services', 'mms', 'party_capacity.js'),
  visitorStore: path.join(FUNCTIONS, 'services', 'mms', 'visitor_verification_store.js'),
};
const SOURCE_SHA_AT_START = Object.fromEntries(
    Object.entries(SOURCES).map(([key, file]) => [key, sha256(fs.readFileSync(file, 'utf8'))]));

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

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/** The token half of a `/m/<token>` URL — what the website route would verify. */
function tokenIn(readUrl) {
  return String(readUrl).replace(/^.*\/m\//, '');
}

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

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
    role TEXT DEFAULT 'user',
    -- The velocity limiter asks how old the SENDER's account is (accountAgeDays,
    -- #2996) — production's users table has carried this column since long before M95.
    -- Absent here, the BUSINESS's reply leg died on 'column "created_at" does not
    -- exist', which is what happens when a stub is missing a column the real schema
    -- has: the proof reports the stub instead of the product. The visitor's own send
    -- never noticed it, because an anon party is new by definition (age 0).
    created_at TIMESTAMPTZ DEFAULT now(),
    -- The MMS read paths JOIN this table for a name to show (sender_display_name,
    -- counterparty_display_name, the grant list). Present here because a stub missing a
    -- column the queries select turns the harness into a proof about the stub — which is
    -- how this line came to exist: "column su.display_name does not exist" on the read.
    display_name TEXT
);

CREATE TABLE IF NOT EXISTS business_profiles (
    business_id TEXT PRIMARY KEY,
    owner_uid TEXT NOT NULL,
    name TEXT NOT NULL,
    website_slug TEXT,
    status TEXT DEFAULT 'verified',
    is_deleted BOOLEAN DEFAULT false
);

CREATE TABLE IF NOT EXISTS business_employees (
    employee_id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES business_profiles(business_id),
    user_uid TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff',
    status TEXT NOT NULL DEFAULT 'active',
    terminated_at TIMESTAMPTZ,
    UNIQUE (business_id, user_uid)
);

CREATE TABLE IF NOT EXISTS user_fcm_tokens (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id TEXT NOT NULL,
    fcm_token TEXT NOT NULL,
    device_info TEXT,
    platform VARCHAR(20),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- A PRE-M95 HELPER the MMS chain ASSUMES: 20260819000000_ems_rls_self_update_escalation.sql
-- defines it (and production has carried it since August), but the MMS migrations'
-- POLICIES call it from their very first file. Body copied verbatim from that migration
-- rather than approximated, because a stub that answers differently from production is
-- how a proof stops being about production.
CREATE OR REPLACE FUNCTION is_business_owner_or_manager(p_business_id TEXT, p_user_id TEXT)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM business_profiles
        WHERE business_id = p_business_id
          AND owner_uid = p_user_id
    )
    OR EXISTS (
        SELECT 1 FROM business_employees
        WHERE business_id = p_business_id
          AND user_uid = p_user_id
          AND role = 'manager'
          AND status = 'active'
    );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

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

const OWNER_UID = 'owner_1';
const BUSINESS_ID = 'b_ember';
const BUSINESS_SLUG = 'ember-and-bean';

async function seedWorld(pool) {
  await pool.query(
      `INSERT INTO business_profiles (business_id, owner_uid, name, website_slug)
       VALUES ($1, $2, 'Ember & Bean', $3)`,
      [BUSINESS_ID, OWNER_UID, BUSINESS_SLUG],
  );
  for (const uid of [OWNER_UID, 'manager_1']) {
    await pool.query(
        'INSERT INTO users (firebase_uid, email, role) VALUES ($1, $2, $3)',
        [uid, `${uid}@example.com`, uid === OWNER_UID ? 'business' : 'employee'],
    );
  }
  await pool.query(
      `INSERT INTO business_employees (employee_id, business_id, user_uid, role)
       VALUES ('emp_mgr', $1, 'manager_1', 'manager')`,
      [BUSINESS_ID],
  );
  // A registered device per human, so the push channel is DELIVERABLE here. Without it
  // every push is a terminal `no_tokens` — which would make this file a test of an
  // unregistered device rather than of the visitor path (the same trap #2993 recorded).
  for (const uid of [OWNER_UID, 'manager_1']) {
    await pool.query(
        `INSERT INTO user_fcm_tokens (user_id, fcm_token, platform)
         VALUES ($1, $2, 'android')`,
        [uid, `tok_${uid}`],
    );
  }
}

// ---------------------------------------------------------------------------
// The REAL wiring
// ---------------------------------------------------------------------------

/**
 * Builds the visitor service out of the same collaborators production builds: the
 * conversation composition root, the real send path with the real gates, and the real
 * outbox with a capturing email transport (so nothing leaves this machine).
 *
 * @param {Object} pool
 * @returns {Object} {visitor, mails, outbox}
 */
function buildVisitor(pool) {
  // Resolved from functions/ so the harness loads the SAME instances the services do
  // when a mutation replaces one of them (see loadMutant).
  const {createMmsConversationService} =
    require(path.join(FUNCTIONS, 'services', 'mms', 'conversation_wiring'));
  const {MmsConversationStore} =
    require(path.join(FUNCTIONS, 'services', 'mms', 'conversation_store'));
  const {MmsMessageStore} = require(path.join(FUNCTIONS, 'services', 'mms', 'message_store'));
  const {MmsMessageService} = require(path.join(FUNCTIONS, 'services', 'mms', 'message_service'));
  const {MmsMessageVelocity} = require(path.join(FUNCTIONS, 'services', 'mms', 'message_velocity'));
  const {defaultPorts} = require(path.join(FUNCTIONS, 'services', 'mms', 'message_ports'));
  const {MmsBlockStore, blockPortFrom} =
    require(path.join(FUNCTIONS, 'services', 'mms', 'block_store'));
  const {EnforcementStore, enforcementPortFrom} =
    require(path.join(FUNCTIONS, 'services', 'mms', 'enforcement_store'));
  const {createMmsOutbox} =
    require(path.join(FUNCTIONS, 'services', 'mms', 'outbox_wiring'));
  const {MmsVisitorVerificationStore} =
    require(path.join(FUNCTIONS, 'services', 'mms', 'visitor_verification_store'));
  const {MmsVisitorContactService} =
    require(path.join(FUNCTIONS, 'services', 'mms', 'visitor_contact_service'));

  const mails = [];
  const outbox = createMmsOutbox({
    pool,
    sendEmail: async (to, subject, text) => {
      mails.push({to, subject, text});
    },
    // The transport above IS available — it captures instead of dialling out. Without
    // this the driver reads the real ZOHO_* environment (absent on this box) and refuses
    // every visitor email TERMINALLY: the reply leg then failed its "is EMAILED" claim
    // because of an unconfigured STUB transport, not because the product did anything
    // wrong. Same seam the jest suite uses, for the same reason.
    emailConfigured: () => true,
  });

  const conversations = createMmsConversationService(pool);
  const messages = new MmsMessageService({
    store: new MmsMessageStore(pool),
    conversationStore: new MmsConversationStore(pool),
    // The SAME module the mutation replaces in the require cache, and the same one
    // production's composition root wires — otherwise mutation (b) would load a mutant
    // nothing calls and report a pass for a proof about no code.
    capacity: require(path.join(FUNCTIONS, 'services', 'mms', 'party_capacity')),
    ports: defaultPorts({
      throttle: {check: (context) => new MmsMessageVelocity(pool, {salt: 'proof-salt'}).check(context)},
      blocks: blockPortFrom(new MmsBlockStore(pool)),
      enforcement: enforcementPortFrom(new EnforcementStore(pool)),
    }),
    outbox: outbox.service,
  });

  const visitor = new MmsVisitorContactService({
    store: new MmsVisitorVerificationStore(pool),
    conversationService: conversations,
    messageService: messages,
    sendVerificationEmail: async ({to, subject, text}) => {
      mails.push({to, subject, text});
    },
  });

  return {pool, visitor, mails, outbox, conversations, messages};
}

// ---------------------------------------------------------------------------
// The journey
// ---------------------------------------------------------------------------

/**
 * Walks the whole visitor journey on a fresh address.
 *
 * @param {Object} deps - {pool, visitor, mails}
 * @param {string} tag - a per-run suffix, so a mutation run cannot collide with the real one
 * @returns {Promise<Object>} the facts the assertions below read
 */
async function journey(deps, tag) {
  const {pool, visitor, mails} = deps;
  const address = `visitor-${tag}@example.com`;
  const body = `Do you deliver on Sundays? (${tag})`;

  // DELTAS, not absolute counts: every run of this journey shares one database, and an
  // absolute count would make the SECOND run fail for the first run's rows. (It did: the
  // mutant runs reported "conversations:3" as a §7 violation, which is the harness
  // forgetting its own earlier runs.)
  const countRows = async () => {
    const {rows} = await pool.query(
        `SELECT (SELECT count(*)::int FROM conversations) AS conversations,
                (SELECT count(*)::int FROM conversation_messages) AS messages,
                (SELECT count(*)::int FROM conversation_participants) AS participants`);
    return rows[0];
  };
  const beforeSubmit = await countRows();

  const submitted = await visitor.submit({
    businessRef: BUSINESS_SLUG,
    name: 'Ada',
    email: address,
    message: body,
  });

  const hold = (await pool.query(
      'SELECT * FROM mms_visitor_verifications WHERE verification_id = $1',
      [submitted.verificationId])).rows[0];
  const beforeConfirm = await countRows();
  const mail = mails[mails.length - 1];
  const tokenMatch = /\/m\/confirm\/([0-9a-f]{64})/.exec(String(mail && mail.text));

  check(`[${tag}] submit writes a pending row holding the message`,
      hold !== undefined && hold.message_body === body && hold.consumed_at === null &&
      hold.email_status === 'sent',
      hold ? `verification=${hold.verification_id} status=${hold.email_status}` : 'no row');

  check(`[${tag}] submit creates NO conversation, message or seat — the §7 rule, structurally`,
      beforeConfirm.conversations === beforeSubmit.conversations &&
      beforeConfirm.messages === beforeSubmit.messages &&
      beforeConfirm.participants === beforeSubmit.participants,
      `submit changed nothing: ${JSON.stringify(beforeSubmit)} → ${JSON.stringify(beforeConfirm)}`);

  check(`[${tag}] the confirmation mail carries a /m/confirm/<64 hex> link`,
      tokenMatch !== null, mail ? String(mail.subject) : 'no mail');

  const confirmed = await visitor.confirm({
    token: tokenMatch ? tokenMatch[1] : 'missing',
    requestSignals: {ip: '203.0.113.9', device: null},
  });

  const conversation = (await pool.query(
      `SELECT conversation_id, kind, business_id, thread_key, subject_type,
              created_by_party_kind, created_by_uid
         FROM conversations WHERE conversation_id = $1`,
      [confirmed.conversationId])).rows[0];
  const seats = (await pool.query(
      `SELECT party_kind, scope_id, seat_uid, anon_email, thread_role
         FROM conversation_participants WHERE conversation_id = $1 ORDER BY party_kind`,
      [confirmed.conversationId])).rows;
  const messages = (await pool.query(
      `SELECT message_id, body, sender_party_kind, client_message_id
         FROM conversation_messages WHERE conversation_id = $1 ORDER BY seq`,
      [confirmed.conversationId])).rows;
  const outbox = (await pool.query(
      `SELECT channel, status, count(*)::int AS n FROM mms_outbox
        WHERE conversation_id = $1 GROUP BY channel, status ORDER BY channel, status`,
      [confirmed.conversationId])).rows;
  const bells = (await pool.query(
      'SELECT count(*)::int AS n FROM ens_notifications WHERE user_uid = $1',
      [OWNER_UID])).rows[0].n;

  const anonSeat = seats.find((seat) => seat.party_kind === 'anon');
  const businessSeats = seats.filter((seat) => seat.party_kind === 'business');

  check(`[${tag}] confirm creates the thread and answers with a read link`,
      confirmed.created === true &&
      /\/m\/v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(confirmed.readUrl),
      `conversation=${confirmed.conversationId} readUrl=${String(confirmed.readUrl).slice(0, 60)}…`);

  check(`[${tag}] the thread is customer/business with the LITERAL thread key`,
      conversation !== undefined && conversation.kind === 'customer_business' &&
      conversation.thread_key === `mms:v1|anon:${address}|business:${BUSINESS_ID}|~` &&
      conversation.subject_type === null,
      `kind=${conversation?.kind} key=${conversation?.thread_key}`);

  check(`[${tag}] created_by records an ANON creator with no uid`,
      conversation?.created_by_party_kind === 'anon' && conversation?.created_by_uid === null,
      `by=${conversation?.created_by_party_kind} uid=${conversation?.created_by_uid}`);

  // `anon`, not `customer`, and that is the CONTRACT rather than a detail: `threadRoleFor`
  // (`utils/mms_identity.js`) gives the anonymous party its own role so nothing anywhere
  // can mistake a verified visitor for a signed-in customer. This assertion expected
  // `customer` and went red on the first run — the harness being wrong about the product,
  // recorded here because the next reader will have the same instinct.
  check(`[${tag}] the anon seat IS the address, names no human, and carries its OWN role`,
      anonSeat !== undefined && anonSeat.anon_email === address && anonSeat.seat_uid === null &&
      anonSeat.thread_role === 'anon',
      `anon_email=${anonSeat?.anon_email} seat_uid=${anonSeat?.seat_uid} role=${anonSeat?.thread_role}`);

  check(`[${tag}] the business side is seated — the owner at least, and a manager because #3003 says a team answers`,
      businessSeats.some((seat) => seat.seat_uid === OWNER_UID) &&
      businessSeats.some((seat) => seat.seat_uid === 'manager_1'),
      `business seats: ${businessSeats.map((seat) => seat.seat_uid).join(', ')}`);

  check(`[${tag}] the held message landed ONCE, with its deterministic idempotency key`,
      messages.length === 1 && messages[0].body === body &&
      messages[0].sender_party_kind === 'anon' &&
      messages[0].client_message_id === `vc_${hold.verification_id}`,
      `messages=${messages.length} key=${messages[0]?.client_message_id}`);

  check(`[${tag}] the send produced outbox units and a bell row for the business`,
      outbox.length >= 1 && bells >= 1,
      `outbox: ${outbox.map((row) => `${row.channel}/${row.status}=${row.n}`).join(' ') || '<none>'}; bells=${bells}`);

  const again = await visitor.confirm({token: tokenMatch ? tokenMatch[1] : 'missing'});
  const afterAgain = {
    conversations: (await pool.query('SELECT count(*)::int AS n FROM conversations')).rows[0].n,
    messages: (await pool.query('SELECT count(*)::int AS n FROM conversation_messages')).rows[0].n,
  };
  check(`[${tag}] re-presenting the confirmation returns the SAME thread and creates nothing`,
      again.created === false && again.conversationId === confirmed.conversationId &&
      afterAgain.conversations === beforeConfirm.conversations + 1 &&
      afterAgain.messages === beforeConfirm.messages + 1,
      `created=${again.created} conversation=${again.conversationId}, ` +
      `confirm added exactly ${afterAgain.conversations - beforeConfirm.conversations} conversation ` +
      `and ${afterAgain.messages - beforeConfirm.messages} message`);

  const read = await visitor.readThread({
    conversationId: confirmed.conversationId,
    email: address,
  });
  check(`[${tag}] the read link reads the thread and sees the visitor's own message`,
      read.messages.length === 1 && read.messages[0].body === body,
      `messages=${read.messages.length}`);

  const reply = await visitor.reply({
    conversationId: confirmed.conversationId,
    email: address,
    body: 'And a table for four?',
    clientMessageId: `web_${tag}`,
    requestSignals: {ip: '203.0.113.9', device: null},
  });
  const afterReply = await visitor.readThread({
    conversationId: confirmed.conversationId,
    email: address,
  });
  check(`[${tag}] the visitor's reply travels the same send path and reads back`,
      reply.created === true && afterReply.messages.length === 2,
      `messages=${afterReply.messages.length}`);

  // NEGATIVES — the link is the credential, and the seat check is what enforces it.
  const stranger = await captureError(() => visitor.readThread({
    conversationId: confirmed.conversationId,
    email: `someone-else-${tag}@example.com`,
  }));
  check(`[${tag}] another address cannot read that thread (404, not a 200)`,
      stranger !== null && stranger.status === 404 && stranger.isMmsError === true,
      stranger ? `${stranger.name} status=${stranger.status} code=${stranger.code}` : 'it SUCCEEDED');

  const bogus = await captureError(() => visitor.confirm({token: 'c'.repeat(64)}));
  check(`[${tag}] a confirmation nobody issued is refused (404)`,
      bogus !== null && bogus.status === 404 && bogus.code === 'confirmation_not_found',
      bogus ? `status=${bogus.status} code=${bogus.code}` : 'it SUCCEEDED');

  // ---------------------------------------------------------------------------
  // THE BUSINESS REPLIES (#3010) — the leg this whole issue is about.
  //
  // By now the confirmation email's link is SPENT: it confirmed once (`again` above
  // re-created nothing), and the confirmation email carries no read credential at all —
  // only `/m/confirm/<token>`. A visitor who confirms, reads, answers and then closes
  // the tab has no way back on any device but this one, unless the BUSINESS's reply
  // carries a fresh link into the thread. That is the link this leg proves.
  // ---------------------------------------------------------------------------
  const replyBody = `Yes — we deliver on Sundays until 4pm. (${tag})`;
  const businessReply = await deps.messages.sendMessage({
    decodedToken: {uid: OWNER_UID, email: `${OWNER_UID}@example.com`},
    claimedKind: 'business',
    claimedScopeId: BUSINESS_ID,
    conversationId: confirmed.conversationId,
    payload: {kind: 'text', body: replyBody, client_message_id: `owner_${tag}`},
    requestSignals: {ip: '198.51.100.7', device: null},
  });

  const replyEmail = (await pool.query(
      `SELECT channel, stage, recipient_email, status, payload
         FROM mms_outbox
        WHERE conversation_id = $1 AND channel = 'email'
        ORDER BY created_at DESC, outbox_id DESC LIMIT 1`,
      [confirmed.conversationId])).rows[0];
  const replyMail = mails[mails.length - 1];
  const replyReadUrl = replyEmail && replyEmail.payload ?
    replyEmail.payload.read_url :
    null;

  check(`[${tag}] the business reply is accepted and lands in the visitor's thread`,
      businessReply.created === true,
      `created=${businessReply.created} message=${businessReply.message && businessReply.message.message_id}`);

  check(`[${tag}] that reply is EMAILED to the visitor — its only channel`,
      replyEmail !== undefined && replyEmail.recipient_email === address &&
      replyEmail.stage === 'visitor_reply_email' && replyEmail.status === 'delivered' &&
      replyMail !== undefined && replyMail.to === address &&
      String(replyMail.text).includes(replyBody),
      replyEmail ? `to=${replyEmail.recipient_email} stage=${replyEmail.stage} ` +
        `status=${replyEmail.status} subject=${replyMail && replyMail.subject}` :
        'no email row was enqueued');

  // The link pair is decoded EXACTLY the way the website route decodes it, and the
  // continuation below uses nothing but what a visitor reading their email would have.
  const decodedLink = replyReadUrl === null ? null : verifyVisitorLink(tokenIn(replyReadUrl));
  let continued = null;
  if (decodedLink !== null && decodedLink.ok === true) {
    continued = await deps.visitor.reply({
      conversationId: decodedLink.conversationId,
      email: decodedLink.email,
      body: `One more thing, sorry. (${tag})`,
      clientMessageId: `web_again_${tag}`,
      requestSignals: {ip: '203.0.113.9', device: null},
    });
  }

  // EXPIRY is the SQL predicate, not a service-side belief: the row's own window closes
  // and the very same token stops working.
  const expiredToken = crypto.randomBytes(32).toString('hex');
  const expiredId = `vrf_exp_${tag}`;
  await pool.query(
      `INSERT INTO mms_visitor_verifications
         (verification_id, email, business_id, message_body, token_hash, expires_at)
       VALUES ($1, $2, $3, 'too late', $4, now() - interval '1 minute')`,
      [expiredId, `expired-${tag}@example.com`, BUSINESS_ID, sha256(expiredToken)]);
  // The expiry outcome is RETURNED rather than asserted here, because mutation (c) exists
  // to make it flip: a journey that asserts its own negative would report the mutation as a
  // harness failure instead of as the claim it is.
  const expired = await captureError(() => visitor.confirm({token: expiredToken}));

  return {
    address,
    conversationId: confirmed.conversationId,
    readUrl: confirmed.readUrl,
    expired,
    // The reply leg (#3010). Returned rather than asserted in here, because mutation (d)
    // exists to make these facts FLIP — a journey that asserted its own link would report
    // the mutation as a harness failure instead of as the claim it is.
    replyBody,
    replyMailTo: replyMail === undefined ? null : replyMail.to,
    replyMailText: replyMail === undefined ? null : String(replyMail.text),
    replyReadUrl,
    replyDecoded: decodedLink,
    continued,
  };
}

/** Runs an operation and returns the error FACTS rather than throwing. */
async function captureError(fn) {
  try {
    await fn();
    return null;
  } catch (error) {
    return {
      name: error && error.name,
      message: error && error.message,
      status: error && error.status,
      code: error && error.code,
      isMmsError: error && error.isMmsError === true,
      isTypeError: error instanceof TypeError,
    };
  }
}

// ---------------------------------------------------------------------------
// Mutation proofs
// ---------------------------------------------------------------------------

/**
 * Compiles one of the REAL source files with an exact substitution and returns its
 * exports. Throws when the target is absent (a proof that would prove nothing) or when
 * the substitution changed nothing.
 *
 * @param {string} file
 * @param {string} from
 * @param {string} to
 * @param {string} label
 * @returns {Object} the mutant's exports
 */
function loadMutant(file, from, to, label) {
  const original = fs.readFileSync(file, 'utf8');
  const startedAs = SOURCE_SHA_AT_START[
      Object.keys(SOURCES).find((key) => SOURCES[key] === file)];
  if (sha256(original) !== startedAs) {
    throw new Error(`${label}: ${path.basename(file)} changed on disk during this run`);
  }
  if (!original.includes(from)) {
    throw new Error(
        `the mutation target for ${label} was not found in ${path.basename(file)} — this ` +
        'proof would silently prove nothing. Update the exact string.',
    );
  }
  const mutated = original.replace(from, to);
  if (mutated === original) throw new Error(`${label}: mutation produced identical source`);

  const mod = new Module(file, null);
  mod.filename = file;
  mod.paths = Module._nodeModulePaths(path.dirname(file));
  mod._compile(mutated, file);
  return mod.exports;
}

/**
 * Replaces one module in the require cache for the duration of a run, so the REAL
 * wiring above picks the mutant up instead of the shipped file.
 *
 * @param {string} file
 * @param {Object} exports - the mutant's exports
 * @param {Function} body - the run
 */
async function withModule(file, exports, body) {
  const resolved = require.resolve(file);
  const previous = require.cache[resolved];
  require.cache[resolved] = {
    id: resolved, filename: resolved, loaded: true, exports, children: [], paths: [],
  };
  try {
    return await body();
  } finally {
    if (previous === undefined) delete require.cache[resolved];
    else require.cache[resolved] = previous;
  }
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

async function main() {
  refuseNonLocal(ADMIN_URL);
  // The visitor link module REFUSES to sign without a secret (a refusal that has its own
  // test), because a link anyone could forge would let anyone read any visitor's thread.
  process.env.SESSION_SECRET = process.env.SESSION_SECRET ||
    'm95-3010-pipeline-proof-secret-value';

  console.log('m95 #3010 visitor pipeline proof (real services, real SQL, no network)');
  console.log(`  admin     : ${ADMIN_URL}`);
  console.log(`  proof db  : ${PROOF_DB} (created, migrated, dropped)`);
  console.log(`  migrations: ${MIGRATIONS.length} (the MMS chain the visitor path touches)`);
  console.log(`  sources   : ${Object.values(SOURCE_SHA_AT_START)
      .map((sha) => sha.slice(0, 8)).join(' ')}`);

  const admin = new Pool({connectionString: ADMIN_URL, max: 1});
  let pool = null;

  try {
    await admin.query(`DROP DATABASE IF EXISTS ${PROOF_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${PROOF_DB}`);

    const appUrl = new URL(ADMIN_URL);
    appUrl.pathname = `/${PROOF_DB}`;
    pool = new Pool({connectionString: appUrl.toString(), max: 8});
    pool.on('error', () => {});

    await pool.query(STUBS);
    for (const file of MIGRATIONS) {
      await pool.query(fs.readFileSync(path.join(MIG_DIR, file), 'utf8'));
    }
    await seedWorld(pool);

    section('1-6. The journey, on the real services');
    const deps = buildVisitor(pool);
    const first = await journey(deps, 'live-shape');
    check('[live-shape] an EXPIRED confirmation is refused (410 confirmation_expired)',
        first.expired !== null && first.expired.status === 410 &&
        first.expired.code === 'confirmation_expired',
        first.expired ? `status=${first.expired.status} code=${first.expired.code}` : 'it SUCCEEDED');

    // THE BUSINESS REPLY'S WAY BACK (#3010). The confirmation link is spent by now, and
    // the confirmation email never carried a READ credential — so the link below is the
    // visitor's only route back into a thread they have already left.
    check('[live-shape] the business reply emails a read link that decodes to the visitor’s own seat',
        first.replyReadUrl !== null &&
        /\/m\/v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(String(first.replyReadUrl)) &&
        first.replyDecoded !== null && first.replyDecoded.ok === true &&
        first.replyDecoded.conversationId === first.conversationId &&
        first.replyDecoded.email === first.address,
        `link=${String(first.replyReadUrl).slice(0, 60)}… decoded=` +
        JSON.stringify(first.replyDecoded === null ? null : {
          ok: first.replyDecoded.ok,
          conversationId: first.replyDecoded.conversationId,
          email: first.replyDecoded.email,
        }));

    check('[live-shape] the reply email is addressed to the visitor and carries BOTH the reply and the link',
        first.replyMailTo === first.address &&
        first.replyMailText !== null && first.replyMailText.includes(first.replyBody) &&
        first.replyMailText.includes(String(first.replyReadUrl)),
        `to=${first.replyMailTo} reply-in-body=` +
        `${first.replyMailText !== null && first.replyMailText.includes(first.replyBody)} link-in-body=` +
        `${first.replyMailText !== null && first.replyMailText.includes(String(first.replyReadUrl))}`);

    check('[live-shape] that link lets the visitor CONTINUE the conversation after the confirmation link is spent',
        first.continued !== null && first.continued.created === true,
        first.continued === null ?
          'no link, so no way back' :
          `the visitor replied again from the mailed link: created=${first.continued.created}`);

    section('7. Mutation proofs — each one runs the SAME journey and must break it');

    // (a) the exact line the deployed api died on.
    const mutantMessage = loadMutant(
        SOURCES.messageService,
        `    const accountUid = decodedToken !== null && decodedToken !== undefined &&
      typeof decodedToken.uid === 'string' && decodedToken.uid !== '' ?
      decodedToken.uid :
      null;`,
        '    const accountUid = decodedToken.uid;',
        'message_service/account-uid-guard',
    );
    await withModule(SOURCES.messageService, mutantMessage, async () => {
      const run = buildVisitor(pool);
      const outcome = await captureError(() => journey(run, 'mutant-a'));
      check('MUTATION (a): reverting the account-uid guard reproduces the production 500',
          outcome !== null && outcome.isTypeError === true &&
          /reading 'uid'/.test(String(outcome.message)),
          outcome ? `${outcome.name}: ${outcome.message}` : 'the journey SUCCEEDED');
    });

    // (b) the identity source: with the visitor's verified address ignored, there is no
    //     capacity to claim, so confirmation is refused rather than seated as somebody.
    const mutantCapacity = loadMutant(
        SOURCES.partyCapacity,
        `  const visitorEmail = typeof verifiedVisitorEmail === 'string' ?
    verifiedVisitorEmail.trim().toLowerCase() :
    '';`,
        "  const visitorEmail = '';",
        'party_capacity/visitor-identity',
    );
    await withModule(SOURCES.partyCapacity, mutantCapacity, async () => {
      const run = buildVisitor(pool);
      const outcome = await captureError(() => journey(run, 'mutant-b'));
      check('MUTATION (b): ignoring the verified visitor address refuses the confirmation',
          outcome !== null && outcome.status === 403,
          outcome ? `status=${outcome.status} code=${outcome.code} — ${outcome.message}` : 'the journey SUCCEEDED');
    });

    // (c) the expiry predicate lives in the SQL, so losing it there is the only way an
    //     expired link could work.
    const mutantStore = loadMutant(
        SOURCES.visitorStore,
        `          WHERE token_hash = $1
            AND consumed_at IS NULL
            AND expires_at > $2`,
        `          WHERE token_hash = $1
            AND consumed_at IS NULL`,
        'visitor_verification_store/expiry',
    );
    await withModule(SOURCES.visitorStore, mutantStore, async () => {
      // The store is picked up through the require cache, so the SAME wiring as the real
      // run builds a service whose store is the mutant — including the capturing mailer,
      // which the first version of this block replaced with a no-op. That made the run
      // find no mail, no token, and report a 404 about a confirmation nobody could have
      // issued: a failure about the harness, dressed as a failure about expiry.
      const run = buildVisitor(pool);
      const outcome = await journey(run, 'mutant-c');
      check('MUTATION (c): dropping the expiry predicate lets an EXPIRED confirmation succeed',
          outcome.expired === null,
          outcome.expired ?
            `it is still refused: status=${outcome.expired.status} code=${outcome.expired.code}` :
            'the expired token CONFIRMED — the predicate in the SQL is what stops it');
    });

    // (d) the #3010 wiring itself. With the link never minted, the reply still goes out
    //     and still carries the reply text — it simply has no way back, which is the
    //     defect this issue exists to remove.
    const mutantNoLink = loadMutant(
        SOURCES.messageService,
        '          readUrl: this.readUrlForRecipients({conversationId, recipients}),',
        '          // MUTATION: the visitor reply link is never minted.',
        'message_service/visitor-read-link',
    );
    await withModule(SOURCES.messageService, mutantNoLink, async () => {
      const run = buildVisitor(pool);
      const outcome = await journey(run, 'mutant-d');
      const mailText = outcome.replyMailText === null ? '' : outcome.replyMailText;
      check('MUTATION (d): without the readUrl wiring the reply email carries NO link — and nothing else changes',
          outcome.replyReadUrl === null && mailText.includes(outcome.replyBody) &&
          mailText.includes('Read it on SampleApp') === false && outcome.continued === null,
          `read_url=${String(outcome.replyReadUrl)} reply-text-still-emailed=` +
          `${mailText.includes(outcome.replyBody)}`);
    });

    // NO RESIDUE: every mutation was compiled in memory.
    const residue = Object.fromEntries(
        Object.entries(SOURCES).map(([key, file]) => [key, sha256(fs.readFileSync(file, 'utf8'))]));
    check('no residue: every mutated source on disk is byte-identical to the start',
        Object.keys(SOURCE_SHA_AT_START).every((key) => residue[key] === SOURCE_SHA_AT_START[key]),
        `first conversation: ${first.conversationId}`);
  } finally {
    if (pool) {
      await pool.end();
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const {rows} = await admin.query(
            'SELECT COUNT(*) AS n FROM pg_stat_activity WHERE datname = $1', [PROOF_DB]);
        if (Number(rows[0].n) === 0) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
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
  console.error('\nharness error:', error && error.message ? error.message : error);
  if (error && error.stack) console.error(error.stack.split('\n').slice(1, 6).join('\n'));
  process.exit(2);
});
