#!/usr/bin/env node
// ============================================================================
// M95 — PENDING MIGRATION INVENTORY (measurement, not the tracker table)
// ============================================================================
// `supabase_migrations.schema_migrations` is NOT a trustworthy applied-state
// record on this project: its newest row is 20260827030000 while production is
// demonstrably running September-era objects (M21 2FA tables, M22 ENS/NMS
// tables, M23 EMS helpers). Something applies migrations without recording them.
//
// So this classifies each migration by MEASURING ITS OWN MARKERS against the
// live catalog:
//
//   * every `CREATE TABLE [IF NOT EXISTS] <name>`   → does the table exist?
//   * every `CREATE POLICY ... ON <table>`          → does the policy exist with that name?
//   * every `CREATE ... FUNCTION <name>`            → does the function exist?
//
// CLASSIFICATION
//   applied    — every marker found live
//   partial    — some found, some not (needs a look; usually a hand-edit)
//   unapplied  — no marker found live
//   no-markers — the file creates nothing this can see (data-only, ALTERs, GRANTs)
//
// It does NOT decide what to apply. It reports, so the decision is made from
// measurement instead of from a tracker that lies.
//
// READ-ONLY. Every query runs inside BEGIN READ ONLY.
//
// Usage: node _dev/m95_apply_plan.js [--json <outfile>]
// ============================================================================

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const { Pool } = require(path.join(ROOT, "functions", "node_modules", "pg"));

function loadDbUrl() {
  if (process.env.SUPABASE_DB_URL) return process.env.SUPABASE_DB_URL;
  try {
    for (const line of fs.readFileSync(path.join(ROOT, "functions", ".env"), "utf8").split("\n")) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (m && (m[1] === "SUPABASE_DB_URL" || m[1] === "SUPABASE_DB_SESSION_URL")) {
        return m[2].replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    /* the shell exports it in this environment */
  }
  return null;
}

/** Extract the markers a migration creates. Deliberately conservative. */
function markers(text) {
  const tables = new Set();
  const policies = new Set();
  const functions = new Set();

  for (const m of text.matchAll(
    /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([A-Za-z_][A-Za-z0-9_]*)"?/gi,
  )) {
    tables.add(m[1]);
  }
  for (const m of text.matchAll(
    /CREATE\s+POLICY\s+(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))\s+ON\s+(?:public\.)?"?([A-Za-z_][A-Za-z0-9_]*)"?/gi,
  )) {
    policies.add(`${m[1] || m[2]}\u0000${m[3]}`);
  }
  for (const m of text.matchAll(
    /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?"?([A-Za-z_][A-Za-z0-9_]*)"?/gi,
  )) {
    functions.add(m[1]);
  }
  return { tables: [...tables], policies: [...policies], functions: [...functions] };
}

async function main() {
  const url = loadDbUrl();
  if (!url) {
    console.error("FAIL: no SUPABASE_DB_URL (environment or functions/.env)");
    process.exit(1);
  }
  const pool = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 2 });

  const dirs = [
    { label: "legacy", dir: path.join(ROOT, "database", "migrations") },
    { label: "cli", dir: path.join(ROOT, "supabase", "migrations") },
  ];

  const rows = [];
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const liveTables = new Set(
      (await client.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema='public'`,
      )).rows.map((r) => r.table_name),
    );
    // The key separator is built in JS, never in SQL: a literal NUL byte in a query
    // string is a protocol error ("invalid message format"), which is how the first
    // version of this file failed.
    const livePolicies = new Set(
      (await client.query(
        `SELECT tablename, policyname FROM pg_policies WHERE schemaname='public'`,
      )).rows.map((r) => `${r.tablename}\u0000${r.policyname}`),
    );
    const liveFunctions = new Set(
      (await client.query(
        `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname='public'`,
      )).rows.map((r) => r.proname),
    );

    for (const { label, dir } of dirs) {
      if (!fs.existsSync(dir)) continue;
      for (const file of fs.readdirSync(dir).sort()) {
        if (!file.endsWith(".sql")) continue;
        const text = fs.readFileSync(path.join(dir, file), "utf8");
        const m = markers(text);
        const total = m.tables.length + m.policies.length + m.functions.length;
        const found = [];
        const missing = [];
        const check = (kind, name, present) => (present ? found : missing).push(`${kind}:${name}`);
        for (const t of m.tables) check("table", t, liveTables.has(t));
        for (const p of m.policies) {
          const [pol, tbl] = p.split("\u0000");
          check("policy", `${tbl}.${pol}`, livePolicies.has(`${tbl}\u0000${pol}`));
        }
        // eslint-disable-next-line no-unused-vars
        for (const f of m.functions) check("function", f, liveFunctions.has(f));

        let status;
        if (total === 0) status = "no-markers";
        else if (missing.length === 0) status = "applied";
        else if (found.length === 0) status = "unapplied";
        else status = "partial";

        rows.push({ label, file, status, total, missing: missing.length, missingList: missing.slice(0, 6) });
      }
    }
    await client.query("ROLLBACK");
  } finally {
    client.release();
    await pool.end();
  }

  const byStatus = (s) => rows.filter((r) => r.status === s);
  console.log(`migrations examined: ${rows.length}`);
  for (const s of ["applied", "partial", "unapplied", "no-markers"]) {
    console.log(`  ${s.padEnd(10)} ${byStatus(s).length}`);
  }

  for (const s of ["partial", "unapplied"]) {
    const list = byStatus(s);
    if (!list.length) continue;
    console.log(`\n=== ${s.toUpperCase()} (${list.length}) ===`);
    for (const r of list) {
      console.log(`  [${r.label}] ${r.file}`);
      console.log(`      ${r.total} marker(s), ${r.missing} missing` +
        (r.missingList.length ? ` → ${r.missingList.join(", ")}` : ""));
    }
  }

  const jsonArg = process.argv.indexOf("--json");
  if (jsonArg !== -1 && process.argv[jsonArg + 1]) {
    fs.writeFileSync(process.argv[jsonArg + 1], JSON.stringify({ generated_at: new Date().toISOString(), rows }, null, 2));
    console.log(`\nwrote ${process.argv[jsonArg + 1]}`);
  }
}

main().catch((e) => {
  console.error("HARNESS ERROR:", e.message);
  process.exit(2);
});
