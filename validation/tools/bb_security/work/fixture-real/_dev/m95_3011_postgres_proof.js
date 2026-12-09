#!/usr/bin/env node
/**
 * ============================================================================
 * [M95 #3011] The per-posting key — proved on a real PostgreSQL
 * ============================================================================
 *
 * WHY THIS EXISTS RATHER THAN MORE UNIT TESTS
 *   The thing this issue changes is a UNIQUE key. No mock can say what a unique key
 *   does: "second application rejected" is a property of PostgreSQL's index arbitration,
 *   NULL semantics and partial-index predicates. So this harness creates a THROWAWAY
 *   database on the local Supabase stack, builds the table exactly as production has it,
 *   applies the REAL migration file from `supabase/migrations/`, and fires every claim:
 *
 *     BEFORE the migration (the RED state, the issue's premise)
 *       1. a second application to the same business is rejected 23505
 *          **even when it names a different job posting**
 *       2. and by the constraint #3011 names
 *
 *     AFTER the migration (the GREEN state)
 *       3. a second application NAMING A DIFFERENT POSTING is accepted — the capability
 *          the issue exists to add
 *       4. a duplicate ON THE SAME POSTING is still rejected 23505, by the NEW index name
 *       5. ONE general (NULL posting) application is still accepted
 *       6. a SECOND general application is still rejected 23505 — the legacy rule that
 *          `UNIQUE (worker_uid, business_id)` protected is not lost, which is the whole
 *          reason the migration uses two partial indexes instead of one 3-column key
 *
 *     REVERSIBILITY (stated in the migration, proved here)
 *       7. the reverse SQL applies while the new capability is UNUSED
 *       8. and CANNOT apply once a second per-posting application exists — the exact
 *          window the migration's reversibility note describes
 *
 *   The live RLS half — that an applicant cannot read another applicant's application and
 *   a business cannot read a rival's — runs against the LIVE database with the real
 *   policies and the real helper functions, rolled back: `--live`. It is separate because
 *   RLS behaviour that matters is the behaviour of the deployed policies, not of a copy.
 *
 * Usage:
 *   node _dev/m95_3011_postgres_proof.js                 # local throwaway DB (default)
 *   node _dev/m95_3011_postgres_proof.js --live          # + live RLS, rolled back
 *   MMS_PROOF_DB_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres \
 *     node _dev/m95_3011_postgres_proof.js
 *
 * It refuses to run against a non-local host for the throwaway half. The `--live` half
 * needs SUPABASE_DB_URL (source /tmp/m95_live.env) and leaves nothing behind: one
 * transaction, ROLLBACK, then a residue query that has to return zeros.
 *
 * Author: Muhammad Ishaq Khan
 * Issue: M95 #3011
 */

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const {Pool} = require(path.join(ROOT, "functions", "node_modules", "pg"));

const MIGRATION_FILE = path.join(
    ROOT, "supabase", "migrations", "20260926000200_m95_3011_applications_per_posting.sql",
);
const PROOF_DB_URL =
    process.env.MMS_PROOF_DB_URL || "postgres://postgres:postgres@127.0.0.1:54322/postgres";
const LIVE = process.argv.includes("--live");
const LIVE_DB_URL = process.env.SUPABASE_DB_URL;

const PROBE = {
    businessA: "biz_m95_3011_proof_a",
    businessB: "biz_m95_3011_proof_b",
    worker1: "m95-3011-w1",
    worker2: "m95-3011-w2",
    outsider: "m95-3011-w3",
};

let passed = 0;
let failed = 0;

function check(label, ok, detail) {
    if (ok) {
        passed += 1;
        console.log(`  PASS  ${label}`);
    } else {
        failed += 1;
        console.log(`  FAIL  ${label}`);
    }
    if (detail) console.log(`        ${detail}`);
}

function section(title) {
    console.log(`\n== ${title}`);
}

/** Statement expected to fail: returns {code, constraint} or null if it succeeded. */
async function expectViolation(client, sql, params) {
    await client.query("SAVEPOINT proof_sp");
    try {
        await client.query(sql, params);
    } catch (err) {
        await client.query("ROLLBACK TO SAVEPOINT proof_sp");
        return {code: err.code, constraint: err.constraint, message: err.message};
    }
    await client.query("RELEASE SAVEPOINT proof_sp");
    return null;
}

/** Statement expected to succeed: returns {ok, code, constraint}. */
async function attempt(client, sql, params) {
    await client.query("SAVEPOINT proof_sp");
    try {
        await client.query(sql, params);
    } catch (err) {
        await client.query("ROLLBACK TO SAVEPOINT proof_sp");
        return {ok: false, code: err.code, constraint: err.constraint, message: err.message};
    }
    await client.query("RELEASE SAVEPOINT proof_sp");
    return {ok: true};
}

// ---------------------------------------------------------------------------
// The pre-state: production's table, as the live catalogue shows it
// (database/schema.sql §12.8 — `UNIQUE (worker_uid, business_id)` inline, which
// PostgreSQL names `<table>_<cols>_key`, the name the live probe read back).
// ---------------------------------------------------------------------------
const PRE_STATE = `
    CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

    CREATE TABLE business_profiles (
        business_id TEXT PRIMARY KEY,
        owner_uid   TEXT NOT NULL
    );

    CREATE TABLE job_postings (
        id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        business_id TEXT NOT NULL,
        title       TEXT NOT NULL
    );

    CREATE TABLE discovery_applications (
        id UUID NOT NULL DEFAULT uuid_generate_v4(),
        application_id TEXT NOT NULL UNIQUE,
        worker_uid TEXT NOT NULL,
        business_id TEXT NOT NULL REFERENCES business_profiles(business_id),
        job_posting_id UUID REFERENCES job_postings(id),
        status TEXT NOT NULL DEFAULT 'pending',
        reviewed_at TIMESTAMPTZ,
        reviewed_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (id),
        UNIQUE (worker_uid, business_id),
        CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn'))
    );
`;

const INSERT_APPLICATION = `
    INSERT INTO discovery_applications (application_id, worker_uid, business_id, job_posting_id)
    VALUES ($1, $2, $3, $4)`;

const REVERSE_SQL = `
    DROP INDEX IF EXISTS discovery_applications_posting_key;
    DROP INDEX IF EXISTS discovery_applications_general_key;
    ALTER TABLE discovery_applications
        ADD CONSTRAINT discovery_applications_worker_uid_business_id_key
        UNIQUE (worker_uid, business_id);
`;

/** The throwaway-database half: the key's behaviour, before and after. */
async function proofKeyBehaviour() {
    const admin = new Pool({connectionString: PROOF_DB_URL, max: 2});
    const dbName = `m95_3011_proof_${process.pid}`;

    const host = new URL(PROOF_DB_URL).hostname;
    if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
        throw new Error(`refusing to create a throwaway database on non-local host '${host}'`);
    }

    try {
        await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
        await admin.query(`CREATE DATABASE ${dbName}`);

        const url = new URL(PROOF_DB_URL);
        url.pathname = `/${dbName}`;
        const pool = new Pool({connectionString: url.toString(), max: 2});
        const client = await pool.connect();

        try {
            // One transaction for the whole half: SAVEPOINT needs one, and the before /
            // after states must be visible to each other (the duplicate test after the
            // migration is a duplicate OF the row written before it).
            await client.query("BEGIN");
            await client.query(PRE_STATE);
            await client.query(
                `INSERT INTO business_profiles (business_id, owner_uid) VALUES
                   ($1, 'm95-3011-owner-a'), ($2, 'm95-3011-owner-b')`,
                [PROBE.businessA, PROBE.businessB],
            );
            const postingA = (await client.query(
                `INSERT INTO job_postings (business_id, title) VALUES ($1, 'Probe role A') RETURNING id`,
                [PROBE.businessA],
            )).rows[0].id;
            const postingB = (await client.query(
                `INSERT INTO job_postings (business_id, title) VALUES ($1, 'Probe role B') RETURNING id`,
                [PROBE.businessA],
            )).rows[0].id;

            section("1-2. BEFORE the migration — the RED state, fired");
            const constraints = (await client.query(
                `SELECT c.conname, pg_get_constraintdef(c.oid) AS def
                   FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
                  WHERE t.relname = 'discovery_applications' AND c.contype = 'u'
                  ORDER BY c.conname`,
            )).rows;
            for (const row of constraints) console.log(`  ${row.conname}: ${row.def}`);
            check("the pre-state reproduces production: the pair-unique key exists",
                constraints.some((r) => r.def === "UNIQUE (worker_uid, business_id)"),
                constraints.map((r) => r.conname).join(", "));

            const first = await attempt(client, INSERT_APPLICATION,
                ["m95_3011_p_1", PROBE.worker1, PROBE.businessA, postingA]);
            check("the first application is accepted", first.ok,
                first.ok ? "posting A" : `${first.code} ${first.constraint}`);

            const blocked = await expectViolation(client, INSERT_APPLICATION,
                ["m95_3011_p_2", PROBE.worker1, PROBE.businessA, postingB]);
            check("a second application to the same business is rejected 23505 EVEN FOR A DIFFERENT POSTING",
                blocked !== null && blocked.code === "23505" &&
                    blocked.constraint === "discovery_applications_worker_uid_business_id_key",
                blocked ? `${blocked.code} on ${blocked.constraint}` : "the insert SUCCEEDED");

            section("3-6. AFTER the migration — the real file, applied verbatim");
            // Applied inside the half's own transaction: a nested BEGIN would be a no-op
            // and its COMMIT would end the transaction, which is how the first version of
            // this harness silently disabled every SAVEPOINT after this line.
            const migrationSql = fs.readFileSync(MIGRATION_FILE, "utf8");
            await client.query(migrationSql);
            console.log(`  applied ${path.relative(ROOT, MIGRATION_FILE)} (in-transaction)`);

            const indexes = (await client.query(
                `SELECT indexname, indexdef FROM pg_indexes
                  WHERE tablename = 'discovery_applications' ORDER BY indexname`,
            )).rows;
            check("the old constraint's index is gone and both partial keys exist",
                indexes.some((i) => i.indexname === "discovery_applications_general_key") &&
                    indexes.some((i) => i.indexname === "discovery_applications_posting_key") &&
                    !indexes.some((i) => i.indexname === "discovery_applications_worker_uid_business_id_key"),
                indexes.map((i) => i.indexname).join(", "));

            const differentPosting = await attempt(client, INSERT_APPLICATION,
                ["m95_3011_p_3", PROBE.worker1, PROBE.businessA, postingB]);
            check("a second application NAMING A DIFFERENT POSTING is now ACCEPTED",
                differentPosting.ok,
                differentPosting.ok ? `posting ${postingB}` : `${differentPosting.code} ${differentPosting.constraint}`);

            const samePosting = await expectViolation(client, INSERT_APPLICATION,
                ["m95_3011_p_4", PROBE.worker1, PROBE.businessA, postingA]);
            check("a duplicate ON THE SAME POSTING is still rejected, by the NEW index",
                samePosting !== null && samePosting.code === "23505" &&
                    samePosting.constraint === "discovery_applications_posting_key",
                samePosting ? `${samePosting.code} on ${samePosting.constraint}` : "the insert SUCCEEDED");

            const generalFirst = await attempt(client, INSERT_APPLICATION,
                ["m95_3011_p_5", PROBE.worker2, PROBE.businessA, null]);
            const generalSecond = await expectViolation(client, INSERT_APPLICATION,
                ["m95_3011_p_6", PROBE.worker2, PROBE.businessA, null]);
            check("ONE general (NULL posting) application is accepted, a SECOND is rejected 23505 by the general key",
                generalFirst.ok && generalSecond !== null && generalSecond.code === "23505" &&
                    generalSecond.constraint === "discovery_applications_general_key",
                generalSecond
                    ? `first ${generalFirst.ok ? "accepted" : generalFirst.code}; second ${generalSecond.code} on ${generalSecond.constraint}`
                    : "the second general insert SUCCEEDED — the legacy rule was lost");

            section("7-8. Reversibility, exactly as the migration states it");
            // 7 — the reverse applies only while the new capability is unused. Right now
            // this database HAS a second-posting application, so the honest order is:
            // prove the failure first, then remove the row and prove the reverse works.
            const reverseWhileUsed = await attempt(client, REVERSE_SQL);
            check("the reverse CANNOT be applied while a second per-posting application exists",
                !reverseWhileUsed.ok && reverseWhileUsed.code === "23505",
                reverseWhileUsed.ok ? "it APPLIED — the reversibility note is wrong" :
                    `${reverseWhileUsed.code}: ${reverseWhileUsed.message}`);

            await client.query(
                `DELETE FROM discovery_applications WHERE application_id = 'm95_3011_p_3'`);
            const reverseWhenFree = await attempt(client, REVERSE_SQL);
            check("and it APPLIES cleanly in the window before the capability is used",
                reverseWhenFree.ok,
                reverseWhenFree.ok ? "old constraint restored" : `${reverseWhenFree.code} ${reverseWhenFree.message}`);

            const restored = (await client.query(
                `SELECT c.conname, pg_get_constraintdef(c.oid) AS def
                   FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
                  WHERE t.relname = 'discovery_applications' AND c.contype = 'u'
                    AND pg_get_constraintdef(c.oid) = 'UNIQUE (worker_uid, business_id)'`,
            )).rows;
            check("after the reverse, the pair-unique key is back — the round trip is clean",
                restored.length === 1, restored.map((r) => r.conname).join(", ") || "NOT FOUND");
        } finally {
            // Roll back, RELEASE the client, and only then close the pool. `pool.end()`
            // waits for checked-out clients, so the first version of this harness hung
            // here and left two throwaway databases behind on a disk with 9 GB free.
            try {
                await client.query("ROLLBACK");
            } catch {
                /* the transaction may already be gone */
            }
            client.release();
            await pool.end();
        }
    } finally {
        await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
        await admin.end();
    }
}

/** The live half: the deployed policies and helpers, with real rows, rolled back. */
async function proofLiveRls() {
    if (!LIVE_DB_URL) {
        throw new Error("--live needs SUPABASE_DB_URL (source /tmp/m95_live.env)");
    }

    const pool = new Pool({connectionString: LIVE_DB_URL, ssl: {rejectUnauthorized: false}, max: 2});
    const client = await pool.connect();

    /**
     * Runs `sql` as a given user, through the DEPLOYED policies.
     *
     * Both identity sources a Firebase token produces are set — `auth.jwt()` reads the
     * plural JSON GUC, `requesting_user_id()` falls back to the singular one — and the
     * issuer/audience are the real Firebase ones, so `is_valid_issuer()` passes through
     * the branch a real applicant's token takes, not the anon branch.
     */
    const asUser = async (uid, sql, params) => {
        const out = {rows: [], rowCount: 0, error: null};
        try {
            await client.query("SAVEPOINT claim_sp");
        } catch (err) {
            // Reaching here means the transaction was already aborted before this
            // impersonation started. Reported, never thrown: a proof harness that dies
            // mid-way hides every check it had left to make.
            out.error = {code: err.code, message: `SAVEPOINT failed: ${err.message}`};
            return out;
        }
        try {
            await client.query(
                `SELECT set_config('request.jwt.claims', $1, true),
                        set_config('request.jwt.claim.sub', $2, true),
                        set_config('request.jwt.claim.iss',
                            'https://securetoken.google.com/sampleapp-9bcee', true),
                        set_config('request.jwt.claim.aud', 'sampleapp-9bcee', true),
                        set_config('request.jwt.claim.role', 'authenticated', true)`,
                [JSON.stringify({
                    sub: uid,
                    iss: "https://securetoken.google.com/sampleapp-9bcee",
                    aud: "sampleapp-9bcee",
                    role: "authenticated",
                }), uid],
            );
            await client.query("SET LOCAL ROLE authenticated");
            const result = await client.query(sql, params);
            out.rows = result.rows;
            out.rowCount = result.rowCount;
        } catch (err) {
            out.error = {code: err.code, message: err.message};
        } finally {
            // Undo FIRST (this also undoes the SET LOCAL ROLE), then reset. In PostgreSQL
            // an aborted transaction rejects every command except ROLLBACK / ROLLBACK TO
            // SAVEPOINT — which is why RESET ROLE came second here and could throw.
            try {
                await client.query("ROLLBACK TO SAVEPOINT claim_sp");
            } catch {
                /* already unwound */
            }
            try {
                await client.query("RESET ROLE");
            } catch {
                /* the rollback above returns the session role */
            }
        }
        return out;
    };

    /** A check that reads rows is only allowed to pass if the impersonation itself worked. */
    const checkAs = (label, result, ok, detail) =>
        check(label, result.error === null && ok,
            result.error ? `the impersonation FAILED: ${result.error.code} ${result.error.message}` : detail);

    try {
        await client.query("BEGIN");
        await client.query(
            `INSERT INTO business_profiles (business_id, owner_uid, name, website_slug, is_test)
             VALUES ($1, 'm95-3011-owner-a', 'M95 3011 proof A', 'm95-3011-proof-a', true),
                    ($2, 'm95-3011-owner-b', 'M95 3011 proof B', 'm95-3011-proof-b', true)`,
            [PROBE.businessA, PROBE.businessB],
        );
        const postingA = (await client.query(
            `INSERT INTO job_postings (business_id, title, description, job_type)
             VALUES ($1, 'Proof role A', 'proof', 'part_time') RETURNING id`,
            [PROBE.businessA],
        )).rows[0].id;
        const postingB = (await client.query(
            `INSERT INTO job_postings (business_id, title, description, job_type)
             VALUES ($1, 'Proof role B', 'proof', 'part_time') RETURNING id`,
            [PROBE.businessA],
        )).rows[0].id;

        section("9. The live key, after the migration (production)");
        const first = await attempt(client, INSERT_APPLICATION,
            ["m95_3011_live_1", PROBE.worker1, PROBE.businessA, postingA]);
        const second = await attempt(client, INSERT_APPLICATION,
            ["m95_3011_live_2", PROBE.worker1, PROBE.businessA, postingB]);
        const dupe = await expectViolation(client, INSERT_APPLICATION,
            ["m95_3011_live_3", PROBE.worker1, PROBE.businessA, postingB]);
        const other = await attempt(client, INSERT_APPLICATION,
            ["m95_3011_live_4", PROBE.worker2, PROBE.businessA, null]);
        const rival = await attempt(client, INSERT_APPLICATION,
            ["m95_3011_live_5", PROBE.worker2, PROBE.businessB, null]);
        check("two applications by one worker to two postings of one business both land (live)",
            first.ok && second.ok,
            second.ok ? "both accepted" : `second rejected: ${second.code} ${second.constraint}`);
        check("a duplicate on the same posting is rejected by discovery_applications_posting_key (live)",
            dupe !== null && dupe.code === "23505" &&
                dupe.constraint === "discovery_applications_posting_key",
            dupe ? `${dupe.code} on ${dupe.constraint}` : "the insert SUCCEEDED");
        check("the live database holds an application for each probe business",
            other.ok && rival.ok, `worker2 rows: ${other.ok && rival.ok ? "2" : "NOT 2"}`);

        section("10. The deployed RLS, impersonated through the real policies");
        const uidCheck = await asUser(PROBE.worker1,
            "SELECT requesting_user_id() AS uid");
        check("the impersonation is real — requesting_user_id() returns the worker",
            uidCheck.error === null && uidCheck.rows[0].uid === PROBE.worker1,
            uidCheck.error ? `${uidCheck.error.code}: ${uidCheck.error.message}` :
                `uid=${uidCheck.rows[0].uid}`);

        const worker1Sees = await asUser(PROBE.worker1,
            "SELECT application_id FROM discovery_applications WHERE business_id = ANY($1) ORDER BY application_id",
            [[PROBE.businessA, PROBE.businessB]]);
        const ids = worker1Sees.rows.map((r) => r.application_id);
        checkAs("an applicant sees their OWN applications and no other applicant's",
            worker1Sees,
            ids.includes("m95_3011_live_1") && ids.includes("m95_3011_live_2") &&
                !ids.includes("m95_3011_live_4") && !ids.includes("m95_3011_live_5"),
            `sees ${ids.length}: ${ids.join(", ")}`);

        const ownerASees = await asUser("m95-3011-owner-a",
            "SELECT application_id FROM discovery_applications WHERE business_id = ANY($1) ORDER BY application_id",
            [[PROBE.businessA, PROBE.businessB]]);
        const ownerIds = ownerASees.rows.map((r) => r.application_id);
        checkAs("business A sees ITS OWN applicants (both workers) and the rival business's rows are invisible",
            ownerASees,
            ownerIds.includes("m95_3011_live_1") && ownerIds.includes("m95_3011_live_4") &&
                !ownerIds.includes("m95_3011_live_5"),
            `sees ${ownerIds.length}: ${ownerIds.join(", ")}`);

        const ownerBSees = await asUser("m95-3011-owner-b",
            "SELECT application_id FROM discovery_applications WHERE business_id = ANY($1)",
            [[PROBE.businessA, PROBE.businessB]]);
        checkAs("business B sees only its own row", ownerBSees,
            ownerBSees.rows.length === 1 && ownerBSees.rows[0].application_id === "m95_3011_live_5",
            `sees ${ownerBSees.rows.length}`);

        const outsiderSees = await asUser(PROBE.outsider,
            "SELECT application_id FROM discovery_applications WHERE business_id = ANY($1)",
            [[PROBE.businessA, PROBE.businessB]]);
        checkAs("a third worker with no application sees nothing", outsiderSees,
            outsiderSees.rows.length === 0, `sees ${outsiderSees.rows.length}`);

        const crossUpdate = await asUser("m95-3011-owner-b",
            "UPDATE discovery_applications SET status = 'accepted' WHERE application_id = 'm95_3011_live_1'");
        checkAs("business B cannot UPDATE business A's application (0 rows, not an error)",
            crossUpdate, crossUpdate.rowCount === 0, `rowCount=${crossUpdate.rowCount}`);

        const selfInsert = await asUser(PROBE.worker2, INSERT_APPLICATION,
            ["m95_3011_live_6", PROBE.worker2, PROBE.businessA, postingB]);
        const forgedInsert = await asUser("m95-3011-owner-a", INSERT_APPLICATION,
            ["m95_3011_live_7", PROBE.worker1, PROBE.businessA, postingA]);
        check("an applicant CAN insert their own application through the deployed policies",
            selfInsert.error === null && selfInsert.rowCount === 1,
            selfInsert.error ? `${selfInsert.error.code}: ${selfInsert.error.message}` :
                `rowCount=${selfInsert.rowCount}`);
        check("and CANNOT insert one naming another worker (a row-level security refusal)",
            forgedInsert.error !== null && forgedInsert.error.code === "42501",
            forgedInsert.error ? `${forgedInsert.error.code}: ${forgedInsert.error.message}` :
                "the FORGED insert was accepted");
    } finally {
        await client.query("ROLLBACK");
        const residue = (await client.query(
            `SELECT
               (SELECT count(*)::int FROM business_profiles WHERE business_id = ANY($1)) AS businesses,
               (SELECT count(*)::int FROM discovery_applications WHERE business_id = ANY($1)) AS applications,
               (SELECT count(*)::int FROM job_postings WHERE business_id = ANY($1)) AS postings`,
            [[PROBE.businessA, PROBE.businessB]],
        )).rows[0];
        check("zero residue in production: nothing the live proof wrote survives the rollback",
            residue.businesses === 0 && residue.applications === 0 && residue.postings === 0,
            JSON.stringify(residue));
        client.release();
        await pool.end();
    }
}

async function main() {
    console.log(`[M95 #3011] postgres proof — ${new Date().toISOString()}`);

    try {
        await proofKeyBehaviour();
        if (LIVE) {
            await proofLiveRls();
        } else {
            console.log("\n(live RLS half skipped — pass --live to run it against the deployed policies)");
        }
    } catch (err) {
        console.error("\nPROOF ERROR:", err.message);
        process.exit(1);
    }

    console.log(`\n== VERDICT\n  ${passed} passed, ${failed} failed`);
    process.exit(failed === 0 ? 0 : 1);
}

main();
