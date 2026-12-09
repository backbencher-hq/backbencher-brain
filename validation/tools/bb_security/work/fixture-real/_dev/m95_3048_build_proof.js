#!/usr/bin/env node
// ============================================================================
// M95 #3048 — PROOF that database/schema.sql builds, and matches production
// ============================================================================
// Usage:  set -a; . <env with SUPABASE_DB_URL>; set +a
//         node _dev/m95_3048_build_proof.js
//
// WHY THIS FILE EXISTS. The first measurement of this defect was a shell one-liner
// run by hand: it produced "678 errors", then "0 errors", and neither number could
// be reproduced by anyone else from the repository. #3021 is open about exactly
// this habit — "no committed repeatable harness for database-level verification;
// M95's constraint and RLS probes were throwaway". A claim whose evidence cannot be
// re-run is a claim, not a measurement.
//
// WHAT IT ASSERTS
//   1. A fresh database built from database/schema.sql ALONE applies with 0 errors.
//      The file is supposed to be the database; before #3048 it was not executable
//      top to bottom at all.
//   2. Every policy production holds exists in that fresh build. 0 the other way.
//   3. The build's EXTRA policies are exactly the known, explained set — the CoMS
//      tables whose migrations were never applied because CoMS is not in the MVP
//      (schema.sql section 18 says so). Asserted as an exact set, not a count, so a
//      new unexplained extra fails here instead of hiding inside a number.
//   4. The function gap between the build and production is reported. It is NOT
//      asserted to be zero: production holds 185 functions and the file declares 73,
//      and closing that is its own work (it is filed). Reporting it keeps the number
//      honest instead of implying the file is a complete snapshot.
//
// WHAT IT DOES NOT DO. It never touches production. Reads only, against the live
// catalog, and the write side is a scratch database on the local server.
// ============================================================================

const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SCHEMA = path.join(ROOT, "database", "schema.sql");
const CONTAINER = "supabase_db_SampleApp"; // local Supabase Postgres (17.x)
const SCRATCH = "m95_schema_proof";

// The CoMS objects that are INTENDED but deliberately NOT deployed: CoMS is not in
// the MVP, so their migrations (20260315, 20260316, 20260613) were never applied.
// If this set changes, section 18 of schema.sql must change with it.
const EXPECTED_BUILD_ONLY_POLICIES = [
  "business_session_notification_preferences.bsnp_owner_insert",
  "business_session_notification_preferences.bsnp_owner_select",
  "business_session_notification_preferences.bsnp_owner_update",
  "connection_events_archive.archive_events_no_access",
  "connection_messages_archive.archive_messages_no_access",
  "connection_retention_log.retention_log_no_access",
  "connection_session_reports.sr_reporter_insert",
  "connection_session_reports.sr_reporter_select",
  "connection_sessions_archive.archive_sessions_no_access",
];

// ---------------------------------------------------------------------------
function localPsql(db, sql, { file = null } = {}) {
  const args = ["exec", "-i", CONTAINER, "psql", "-h", "127.0.0.1", "-U", "postgres", "-d", db, "-q", "-t", "-A"];
  if (file) args.push("-f", "/dev/stdin");
  else args.push("-c", sql);
  return spawnSync("docker", args, {
    input: file ? fs.readFileSync(path.join(ROOT, file)) : undefined,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function prodSql(sql) {
  const url = process.env.SUPABASE_DB_URL;
  if (!url) {
    console.error("SUPABASE_DB_URL is not set — source the environment first.");
    process.exit(2);
  }
  return psql(url, sql);
}

function psql(url, sql) {
  const r = spawnSync("psql", [url, "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", sql], {
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PGPASSWORD: process.env.SUPABASE_DB_PASSWORD || "" },
  });
  return r;
}

function lines(buf) {
  return String(buf).split("\n").map((s) => s.trim()).filter(Boolean);
}

// `comm` requires BOTH files in the collation it is using, and it fails loudly when
// they are not. Sorting in JS and then handing the files to `comm` does NOT satisfy
// that: JS sorts by UTF-16 code unit, `comm` sorts by the locale, and the two orders
// differ on ordinary identifiers (`conn._x` vs `conn_x`). That mismatch made this
// harness die on its first run — the same trap, in miniature, as the hand-run diff it
// replaced. So the sort is done by `LC_ALL=C sort` and `comm` runs under the same
// LC_ALL, which makes the orders identical by construction instead of by luck.
function sortedComms(a, b) {
  const env = { ...process.env, LC_ALL: "C" };
  const fa = "/tmp/m95_proof_a.txt";
  const fb = "/tmp/m95_proof_b.txt";
  fs.writeFileSync(fa, a.join("\n") + "\n");
  fs.writeFileSync(fb, b.join("\n") + "\n");
  execFileSync("sort", ["-o", fa, fa], { env });
  execFileSync("sort", ["-o", fb, fb], { env });
  const onlyA = lines(execFileSync("comm", ["-23", fa, fb], { env, maxBuffer: 64 * 1024 * 1024 }).toString());
  const onlyB = lines(execFileSync("comm", ["-13", fa, fb], { env, maxBuffer: 64 * 1024 * 1024 }).toString());
  return { onlyA, onlyB };
}

const POLICY_SQL =
  "select tablename || '.' || policyname from pg_policies where schemaname = 'public' order by 1";
const FUNCTION_SQL =
  "select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' " +
  "from pg_proc p join pg_namespace n on n.oid = p.pronamespace " +
  "where n.nspname = 'public' and p.prokind = 'f' " +
  "and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1";

// ---------------------------------------------------------------------------
function main() {
  const failures = [];

  // ---- 1. provision the scratch database ------------------------------------
  console.log("1. provisioning a scratch database");
  localPsql("postgres", `DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE);`);
  localPsql("postgres", `CREATE DATABASE ${SCRATCH};`);
  // These four objects are provided by the Supabase PLATFORM, not by schema.sql, and
  // the file legitimately depends on them. Without them a bare Postgres fails for
  // reasons that are not the file's fault, which is how a real defect gets buried in
  // harness noise.
  const shims = [
    "CREATE SCHEMA IF NOT EXISTS auth;",
    "CREATE SCHEMA IF NOT EXISTS extensions;",
    "CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text);",
    "CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\" WITH SCHEMA extensions;",
    "CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;",
    "CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS " +
      "$$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;",
  ].join("\n");
  localPsql(SCRATCH, shims);
  console.log("   scratch + Supabase platform shims ready");

  // ---- 2. build from database/schema.sql alone ------------------------------
  console.log("2. applying database/schema.sql");
  const build = localPsql(SCRATCH, null, { file: "database/schema.sql" });
  const buildErrs = (String(build.stderr || "") + String(build.stdout || ""))
    .split("\n")
    .filter((l) => /ERROR|FATAL/.test(l));

  if (buildErrs.length > 0) {
    failures.push(`the build reported ${buildErrs.length} error(s)`);
    console.log(`   FAIL — ${buildErrs.length} error(s); first 10:`);
    for (const e of buildErrs.slice(0, 10)) console.log(`     ${e.slice(0, 170)}`);
  } else {
    console.log("   PASS — 0 errors");
  }

  // ---- 3. policy parity, table for table -----------------------------------
  console.log("3. policy set: the built database vs production");
  const builtPolicies = lines(localPsql(SCRATCH, POLICY_SQL).stdout);
  const prodPolicies = lines(prodSql(POLICY_SQL).stdout);
  const policyDiff = sortedComms(builtPolicies, prodPolicies);
  console.log(`   built ${builtPolicies.length} · production ${prodPolicies.length}`);

  if (policyDiff.onlyB.length > 0) {
    failures.push(`${policyDiff.onlyB.length} policy(ies) production holds that the build does not`);
    console.log("   FAIL — production holds these and the build does not:");
    for (const p of policyDiff.onlyB) console.log(`     ${p}`);
  } else {
    console.log("   PASS — production holds nothing the build lacks");
  }

  const expected = EXPECTED_BUILD_ONLY_POLICIES.slice().sort();
  const actual = policyDiff.onlyA.slice().sort();
  const expectedDiff = sortedComms(actual, expected);
  if (expectedDiff.onlyA.length || expectedDiff.onlyB.length) {
    failures.push("the build's extra policies are not the known CoMS set");
    console.log("   FAIL — the extra policies are NOT the documented set:");
    for (const p of expectedDiff.onlyA) console.log(`     UNEXPECTED EXTRA : ${p}`);
    for (const p of expectedDiff.onlyB) console.log(`     EXPECTED, ABSENT : ${p}`);
  } else {
    console.log(`   PASS — the ${expected.length} extras are exactly the undeployed CoMS set`);
  }

  // ---- 4. function gap (reported, not asserted) ----------------------------
  console.log("4. function set: reported, NOT asserted (see the header)");
  const builtFns = lines(localPsql(SCRATCH, FUNCTION_SQL).stdout);
  const prodFns = lines(prodSql(FUNCTION_SQL).stdout);
  const fnDiff = sortedComms(builtFns, prodFns);
  console.log(`   built ${builtFns.length} · production ${prodFns.length}`);
  console.log(`   production has, the file does not declare : ${fnDiff.onlyB.length}`);
  console.log(`   the file declares, production does not    : ${fnDiff.onlyA.length}`);
  if (fnDiff.onlyA.length) {
    console.log("   (the latter are CoMS-only helpers, consistent with CoMS not being deployed)");
    for (const f of fnDiff.onlyA.slice(0, 5)) console.log(`     ${f}`);
  }

  // ---- 5. leave nothing behind --------------------------------------------
  localPsql("postgres", `DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE);`);
  console.log("\nscratch database dropped");

  if (failures.length) {
    console.log("\nFAIL m95-3048-build-proof");
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
  console.log("\nPASS m95-3048-build-proof");
}

main();
