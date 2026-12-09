#!/usr/bin/env node
// ============================================================================
// M95 — PRODUCTION APPLY (deliberate, one file at a time, verified)
// ============================================================================
// This is the only script in the milestone that WRITES to the live database, so
// it is built to be hard to fire by accident and easy to audit afterwards:
//
//   * `--yes` is required for anything that writes. No default action.
//   * `backup` takes a FULL dump (custom format) to a local file first — a
//     rollback point, not just a schema copy.
//   * `apply --file <name>` applies exactly ONE migration, so each one can be
//     verified on its own rather than in a batch nobody can bisect.
//   * `verify` re-reads the live catalog and reports what the migrations should
//     have produced.
//   * Every file runs with ON_ERROR_STOP=1. A migration with its own BEGIN/COMMIT
//     is atomic by itself; `--single-transaction` is NOT used because these files
//     manage their own transactions and double-wrapping hides which failed.
//
// SECRETS: read from the environment, never printed, never passed as an argument.
// ============================================================================

"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const { Pool } = require(path.join(ROOT, "functions", "node_modules", "pg"));
const CONTAINER = "supabase_db_SampleApp";
const MIG_DIR = path.join(ROOT, "supabase", "migrations");

function url() {
  const u = process.env.SUPABASE_DB_URL || process.env.SUPABASE_DB_SESSION_URL;
  if (!u) {
    console.error("FAIL: no SUPABASE_DB_URL in the environment");
    process.exit(1);
  }
  return u;
}

/** psql against PRODUCTION, inside the container so the client version matches the server. */
function psql(args, { stdinFile = null } = {}) {
  const u = new URL(url());
  const stdin = stdinFile ? fs.openSync(stdinFile, "r") : "ignore";
  const res = spawnSync(
    "docker",
    [
      "exec", "-e", `PGPASSWORD=${decodeURIComponent(u.password)}`,
      "-i", CONTAINER, "psql",
      `--host=${u.hostname}`, `--port=${u.port || "5432"}`,
      `--username=${decodeURIComponent(u.username)}`,
      "--dbname", (u.pathname || "/postgres").replace(/^\//, ""),
      "--no-psqlrc", "-q", "-v", "ON_ERROR_STOP=1",
      ...args,
    ],
    { stdio: [stdin, "pipe", "pipe"], maxBuffer: 128 * 1024 * 1024 },
  );
  if (stdin !== "ignore") fs.closeSync(stdin);
  return { code: res.status, stdout: (res.stdout || "").toString(), stderr: (res.stderr || "").toString() };
}

function requireYes(what) {
  if (!process.argv.includes("--yes")) {
    console.error(`REFUSING: ${what} writes to the live database. Pass --yes to confirm.`);
    process.exit(1);
  }
}

/**
 * Apply ONE migration, with the atomicity rule decided by reading the file.
 *
 * A file with its own BEGIN/COMMIT is atomic by itself, so it must NOT also get
 * --single-transaction: the file's COMMIT would end the outer transaction and the real
 * failure point would be hidden. A file with NO transaction of its own gets wrapped,
 * because applied bare it can stop half-way and leave the database part-migrated — the
 * exact failure the #3043 header describes about the June file.
 */
function applyMigration(file) {
  const full = path.join(MIG_DIR, file);
  const body = fs.readFileSync(full, "utf8");
  const ownTxn = /^\s*BEGIN\s*;/im.test(body) && /^\s*COMMIT\s*;/im.test(body);
  const started = Date.now();
  const res = psql(ownTxn ? [] : ["--single-transaction"], { stdinFile: full });
  return { ok: res.code === 0, ms: Date.now() - started, stderr: res.stderr, ownTxn };
}

/**
 * Run a committed probe .sql against PRODUCTION. Every probe file is self-asserting and
 * runs inside one transaction it ROLLS BACK, so this reads and mutates nothing durable.
 * Success requires BOTH a clean exit and a probe report: a file that died before it
 * recorded anything must never read as a passing check.
 */
function runProbe(relPath) {
  const res = psql(["-f", "/dev/stdin"], { stdinFile: path.join(ROOT, relPath) });
  const text = `${res.stdout}${res.stderr}`;
  const summary = (text.match(/[0-9]+\/[0-9]+ probes passed/) || [null])[0];
  return { ok: res.code === 0 && Boolean(summary), summary, stderr: res.stderr };
}

/**
 * THE PENDING CHAIN, in timestamp order, each paired with the probe that judges it.
 * Explicit rather than derived: a probe that is silently skipped is worse than one that
 * is missing. #3043 ran first and on its own (it is the security fix and is independent
 * of the MMS chain) so it does not appear here.
 */
const CHAIN = [
  ["20260921000000_m95_2988_mms_conversation_core.sql",      "database/verify_m95_2988_conversation_core.sql"],
  ["20260921000100_m95_2996_message_velocity.sql",            "database/verify_m95_2996_message_velocity.sql"],
  ["20260921000200_m95_2989_safety_core.sql",                 "database/verify_m95_2989_safety_core.sql"],
  ["20260921000300_m95_3025_business_reports_rls_repair.sql", "database/verify_m95_3025_business_reports_rls.sql"],
  ["20260921000400_m95_3005_block_severance.sql",             "database/verify_m95_3005_blocks.sql"],
  ["20260921000500_m95_2997_outbox.sql",                      "database/verify_m95_2997_outbox.sql"],
  ["20260921000600_m95_2998_realtime_publication.sql",        "database/verify_m95_2998_realtime.sql"],
  ["20260922000000_m95_3003_business_inbox_grants.sql",       "database/verify_m95_3003_inbox_grants.sql"],
  ["20260923000000_m95_3004_report_flow.sql",                 "database/verify_m95_3004_report_flow.sql"],
  ["20260924000000_m95_3007_moderation_queue.sql",            "database/verify_m95_3007_moderation_queue.sql"],
  // #3026's probe is the committed GATE, not a probe file: it asserts that no policy
  // anywhere reads auth.uid(), which is the whole claim of that migration. It sits
  // last in this list rather than in timestamp order because it judges EVERY policy
  // the chain created, so it has to run after all of them.
  ["20260922000100_m95_3026_auth_uid_policy_repair.sql",      "GATE"],
];

// ---------------------------------------------------------------------------
const cmd = process.argv[2];

if (cmd === "backup") {
  requireYes("backup (it only reads, but it is part of the apply flow)");
  const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "/tmp/m95_prod_pre_apply.dump";
  const u = new URL(url());
  console.log("taking a full production dump (rollback point)…");
  const res = spawnSync(
    "docker",
    [
      "exec", "-e", `PGPASSWORD=${decodeURIComponent(u.password)}`,
      CONTAINER, "pg_dump",
      "--format=custom", "--no-owner",
      `--host=${u.hostname}`, `--port=${u.port || "5432"}`,
      `--username=${decodeURIComponent(u.username)}`,
      "--dbname", (u.pathname || "/postgres").replace(/^\//, ""),
    ],
    { maxBuffer: 512 * 1024 * 1024 },
  );
  if (res.status !== 0) {
    console.error("FAIL: dump failed");
    console.error((res.stderr || "").toString().slice(0, 500));
    process.exit(1);
  }
  fs.writeFileSync(out, res.stdout);
  console.log(`wrote ${out} (${(res.stdout.length / 1024 / 1024).toFixed(1)} MB)`);
  process.exit(0);
}

if (cmd === "apply") {
  requireYes("applying a migration");
  const i = process.argv.indexOf("--file");
  if (i === -1) {
    console.error("usage: apply --yes --file <migration.sql>");
    process.exit(1);
  }
  const file = process.argv[i + 1];
  const full = path.join(MIG_DIR, file);
  if (!fs.existsSync(full)) {
    console.error(`FAIL: no such migration: ${full}`);
    process.exit(1);
  }
  // ATOMICITY BY CONSTRUCTION. A file with its own BEGIN/COMMIT is atomic by itself,
  // so we must NOT also pass --single-transaction (double-wrapping hides which
  // statement failed, and the file's own COMMIT would end the outer transaction).
  // But four files in this chain have NO transaction of their own — applied bare they
  // can stop half-way and leave the database part-migrated, which is exactly the
  // defect the #3043 header describes about the June file. So the wrapper is applied
  // to precisely the files that need it, decided by reading the file, not by hand.
  const body = fs.readFileSync(full, "utf8");
  const ownTxn = /^\s*BEGIN\s*;/im.test(body) && /^\s*COMMIT\s*;/im.test(body);
  const args = ownTxn ? [] : ["--single-transaction"];
  console.log(`applying ${file} …${ownTxn ? "" : "  [wrapped in --single-transaction: file has no own BEGIN/COMMIT]"}`);
  const started = Date.now();
  const res = psql(args, { stdinFile: full });
  const ms = Date.now() - started;
  if (res.code !== 0) {
    console.error(`FAIL  ${file} (${ms} ms)`);
    for (const line of res.stderr.split("\n").filter(Boolean).slice(0, 12)) console.error(`   ${line.slice(0, 170)}`);
    process.exit(1);
  }
  const notices = res.stderr.split("\n").filter((l) => l.startsWith("NOTICE")).length;
  console.log(`PASS  ${file} (${ms} ms)${notices ? ` — ${notices} notice line(s)` : ""}`);
  process.exit(0);
}

if (cmd === "chain") {
  requireYes("applying the pending M95 chain");
  let failed = null;
  const done = [];
  for (const [file, probe] of CHAIN) {
    console.log(`\n=== ${file}`);
    const a = applyMigration(file);
    if (!a.ok) {
      console.error(`    FAIL to apply (${a.ms} ms)`);
      for (const line of a.stderr.split("\n").filter(Boolean).slice(0, 10)) {
        console.error(`      ${line.slice(0, 170)}`);
      }
      failed = file;
      break;
    }
    console.log(`    applied in ${a.ms} ms${a.ownTxn ? "" : "  [wrapped: file has no own BEGIN/COMMIT]"}`);

    if (probe === "GATE") {
      // The gate shells out because it owns its own credential resolution: it tries the
      // linked CLI first and falls back to a direct connection, and it must never treat
      // "the check did not run" as "the check passed".
      const g = spawnSync("bash", [path.join(ROOT, "database", "verify_no_auth_uid_policies.sh")], {
        encoding: "utf8",
        env: process.env,
        maxBuffer: 64 * 1024 * 1024,
      });
      const ok = g.status === 0;
      console.log(`    ${ok ? "PASS" : "FAIL"}  the committed auth.uid() gate (exit ${g.status})`);
      if (!ok) {
        for (const line of `${g.stdout}${g.stderr}`.split("\n").filter((l) => /VIOLATION|violation|FAIL|ERROR/.test(l)).slice(0, 8)) {
          console.log(`      ${line.slice(0, 170)}`);
        }
        failed = file;
        break;
      }
    } else {
      const p = runProbe(probe);
      console.log(`    ${p.ok ? "PASS" : "FAIL"}  ${path.basename(probe)}  ${p.summary || "<no probe report>"}`);
      if (!p.ok) {
        for (const line of p.stderr.split("\n").filter((l) => /ERROR|FAILURE|does not exist/.test(l)).slice(0, 8)) {
          console.log(`      ${line.slice(0, 170)}`);
        }
        failed = file;
        break;
      }
    }
    done.push(file);
  }

  console.log(`\n${done.length}/${CHAIN.length} applied and probed green`);
  if (failed) {
    console.log(`STOPPED AT: ${failed} — nothing after it was applied.`);
    process.exit(1);
  }
  process.exit(0);
}

/**
 * Run EVERY probe against the live database, applying nothing. This is the closing check:
 * the chain command proves each migration landed as it landed, and this proves the whole
 * set still holds afterwards — which is a different claim, because a later migration can
 * undo an earlier one (that is exactly how the #3026/#3025 collision was found).
 */
if (cmd === "probes") {
  const list = [
    ["#3043 CoMS hardening", "database/verify_m95_3043_coms_rls_hardening.sql"],
    ...CHAIN.map(([migration, probe]) => [migration.replace(/^\d+_/, ""), probe]),
  ];
  let failed = 0;
  console.log("LIVE probes — no migration is applied by this command.\n");
  for (const [label, probe] of list) {
    if (probe === "GATE") {
      const g = spawnSync("bash", [path.join(ROOT, "database", "verify_no_auth_uid_policies.sh")], {
        encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024,
      });
      const ok = g.status === 0;
      if (!ok) failed += 1;
      const claim = ((g.stdout || "").match(/auth\.uid\(\) policies\s*:\s*\d+/) || [""])[0];
      console.log(`  ${ok ? "PASS" : "FAIL"}  the auth.uid() gate  ${claim}`);
      continue;
    }
    const p = runProbe(probe);
    if (!p.ok) failed += 1;
    console.log(`  ${p.ok ? "PASS" : "FAIL"}  ${label.padEnd(34)} ${p.summary || "<no probe report>"}`);
    if (!p.ok) {
      for (const line of p.stderr.split("\n").filter((l) => /ERROR|FAILURE/.test(l)).slice(0, 6)) {
        console.log(`          ${line.slice(0, 168)}`);
      }
    }
  }
  console.log(`\n${list.length - failed}/${list.length} probes green against the LIVE database`);
  process.exit(failed ? 1 : 0);
}

if (cmd === "verify") {
  (async () => {
    // The sandbox pooler drops connections intermittently (documented in CLAUDE.md).
    // Without these the verify step can block for minutes with no output and look
    // like a hang. Fail fast and retry instead.
    const pool = new Pool({
      connectionString: url(),
      ssl: { rejectUnauthorized: false },
      max: 1,
      connectionTimeoutMillis: 20000,
      statement_timeout: 45000,
      query_timeout: 45000,
    });
    try {
      const client = await pool.connect();
      await client.query("BEGIN READ ONLY");
      const q = async (label, sql, params = []) => {
        const r = await client.query(sql, params);
        console.log(`  ${label}: ${JSON.stringify(r.rows)}`);
        return r.rows;
      };
      // Policy predicates come from the CATALOG (pg_policy.polqual), not the
      // pg_policies view — the view exposes them as `qual`, and asking it for
      // `polqual` raises `column "polqual" does not exist`. That error left the
      // pooled client checked out, so the previous run exited on the pooler
      // timeout instead of printing a result. Same join the audit harness uses.
      const POLICY_SQL = `
        SELECT c.relname AS tbl, p.polname AS name,
               pg_get_expr(p.polqual, p.polrelid)      AS using_pred,
               pg_get_expr(p.polwithcheck, p.polrelid) AS check_pred
          FROM pg_policy p
          JOIN pg_class c ON c.oid = p.polrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND p.polname = ANY($1::text[])
         ORDER BY 1, 2`;
      console.log("live catalog, after the apply:");
      await q("auth.uid() policies left", `SELECT count(*)::int AS n FROM pg_policies WHERE schemaname='public' AND (coalesce(qual,'')||coalesce(with_check,'')) LIKE '%auth.uid()%'`);
      await q("is_platform_admin exists", `SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='is_platform_admin'`);
      await q("can_read_connection_template exists", `SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='can_read_connection_template'`);
      await q("MMS tables", `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('conversations','conversation_participants','conversation_messages','mms_outbox','mms_send_events','content_reports','account_blocks','enforcement_actions','business_inbox_grants')`);
      await q("the hardening policies", POLICY_SQL, [[
        "sessions_select_auth", "sessions_update_auth", "events_insert_auth",
        "templates_select_auth", "connection_sessions_select", "connection_sessions_update",
        "connection_events_insert", "templates_select",
      ]]);
      await client.query("ROLLBACK");
      client.release();
    } finally {
      await pool.end();
    }
    process.exit(0);
  })().catch((e) => {
    console.error("HARNESS ERROR:", e.message);
    process.exit(2);
  });
} else {
  console.log("usage: m95_apply_production.js <backup|apply|chain|verify> [--yes] [--file X] [--out Y]");
  process.exit(1);
}
