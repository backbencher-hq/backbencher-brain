#!/usr/bin/env -S npx tsx
/**
 * FALSIFICATION for the elixir module-owner check in `applyElixirQualifiedCallRebind`.
 *
 * A synthetic fixture reproduces the measured conflict:
 *   - file `test/plug/static_test.exs` declares top-level `Plug.StaticTest` (owner NULL),
 *     `Plug.StaticTest.FilterPlug` (owner Plug.StaticTest), and `Plug.StaticTest.RaiseOnMissingOnlyPlug`;
 *     `call/2` exists ONLY under `Plug.StaticTest` (the `use Plug.Builder`-generated inner `call` is absent).
 *   - an unbound row `Plug.StaticTest.FilterPlug.call/2` names the INNER module.
 *
 * OLD pass (validation/elixir-lane/elixir-qualified-call-rebind.old.ts): binds it to the outer
 *   `Plug.StaticTest.call/2` (WRONG) — the defect.
 * NEW pass (src/ast/elixir-qualified-call-rebind.ts): refuses it (keptOwnerMismatch=1).
 *
 * Positive controls: correct inner-module function `passthrough/2`, and outer `Plug.StaticTest.call/2`
 * both bind in the fixed pass.
 * Repair (script/m14/elixir-qualified-call-mismatch-repair.ts): reverses an old-pass mis-bind,
 * leaves correct bindings alone, is idempotent.
 */
import Database from "better-sqlite3"
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyElixirQualifiedCallRebind as applyOld } from "./elixir-qualified-call-rebind.old"
import { applyElixirQualifiedCallRebind as applyNew } from "../../src/ast/elixir-qualified-call-rebind"
import {
  applyMismatchRepair,
  classifyMismatches,
  ELIXIR_MISMATCH_POLICY,
} from "../../script/m14/elixir-qualified-call-mismatch-repair"

const PID = "falsify00elixir"
const SCHEMA = `
CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT,
  owner_symbol_id TEXT, line_start INTEGER, line_end INTEGER, parameters TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT,
  target_external TEXT, relationship_type TEXT, line_number INTEGER, is_cross_file INTEGER, is_cross_language INTEGER,
  metadata TEXT);
`
const dir = mkdtempSync(join(tmpdir(), "elixir-owner-falsify-"))
const dbPath = join(dir, "falsify.db")

function build(): Database.Database {
  for (const f of ["falsify.db", "falsify.db-wal", "falsify.db-shm"]) {
    const p = join(dir, f)
    if (existsSync(p)) rmSync(p)
  }
  const db = new Database(dbPath)
  db.exec(SCHEMA)
  const pid = PID
  const f = (id: string, rel: string, isTest = 1) =>
    db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run(`${pid}:f:${id}`, pid, rel, "elixir", isTest)
  const s = (
    id: string, file: string, name: string, type: string, owner: string | null, line: number, params: any = null,
  ) =>
    db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?,?,?,?)").run(
      `${pid}:s:${id}`, pid, `${pid}:f:${file}`, name, type, owner ? `${pid}:s:${owner}` : null, line, line,
      params == null ? null : JSON.stringify(params),
    )
  f("static", "test/plug/static_test.exs")
  // modules
  s("mOuter", "static", "Plug.StaticTest", "module", null, 1)
  s("mFilter", "static", "Plug.StaticTest.FilterPlug", "module", "mOuter", 929)
  s("mRaise", "static", "Plug.StaticTest.RaiseOnMissingOnlyPlug", "module", "mOuter", 964)
  // the ONLY call/2 in the file is owned by the OUTER module
  s("callOuter", "static", "call", "function", "mOuter", 13, [{ name: "conn", type: "dynamic" }, { name: "opts", type: "dynamic" }])
  // inner module's own function, owned by the inner module
  s("passFilter", "static", "passthrough", "function", "mFilter", 944, [{ name: "conn", type: "dynamic" }, { name: "_", type: "dynamic" }])
  // source function that emits the calls
  s("src", "static", "test_fn", "function", "mOuter", 40)
  // unbound rows
  const r = (id: string, te: string, line: number) =>
    db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?,?)").run(
      `${pid}:r:${id}`, pid, `${pid}:s:src`, null, te, "calls", line, 0, 0, "{}",
    )
  r("wrongInnerCall", "Plug.StaticTest.FilterPlug.call/2", 948)
  r("innerOwn", "Plug.StaticTest.FilterPlug.passthrough/2", 945)
  r("outerCall", "Plug.StaticTest.call/2", 900)
  return db
}

let fails = 0
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) fails++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(74)} got=${JSON.stringify(got)} want=${JSON.stringify(want)}`)
}
const targetOf = (db: Database.Database, rid: string) =>
  (db.prepare("SELECT target_symbol_id t FROM brain_relationship WHERE id=?").get(`${PID}:r:${rid}`) as any)?.t ?? null

// ── A) OLD pass reproduces the defect ─────────────────────────────────────────────────────────
console.log("A) old pass (snapshot) on the fixture")
{
  const db = build()
  const out = applyOld(db as any, PID)
  const t = targetOf(db, "wrongInnerCall")
  check("old pass BOUND the inner-module row to the outer call", t, `${PID}:s:callOuter`)
  check("old pass rebound count", out.rebound, 3)
  db.close()
}

// ── B) NEW pass refuses the mismatch, binds the positives ─────────────────────────────────────
console.log("B) fixed pass on the fixture")
{
  const db = build()
  const out = applyNew(db as any, PID)
  check("new pass REFUSES the inner-module call row", targetOf(db, "wrongInnerCall"), null)
  check("new pass counts it keptOwnerMismatch", out.keptOwnerMismatch, 1)
  check("new pass binds inner module's own passthrough/2", targetOf(db, "innerOwn"), `${PID}:s:passFilter`)
  check("new pass binds outer Plug.StaticTest.call/2", targetOf(db, "outerCall"), `${PID}:s:callOuter`)
  check("new pass rebound count", out.rebound, 2)
  // idempotent
  const out2 = applyNew(db as any, PID)
  check("new pass idempotent (second rebound 0)", out2.rebound, 0)
  // The refusal is COUNTED, not dispositioned (the same pattern as keptAmbiguousLeaf / keptNoModule):
  // the row stays unbound with no policy, so a second run re-scans and refuses it again.
  check("new pass second run still reports the refused row (counted, not written)", out2.keptOwnerMismatch, 1)
  db.close()
}

// ── C) Repair reverses an old-pass mis-bind, keeps correct rows, idempotent ───────────────────
console.log("C) repair after the old pass")
{
  const db = build()
  applyOld(db as any, PID)
  const census = classifyMismatches(db as any, PID)
  check("repair classifies the 1 mismatch", census.mismatched, 1)
  const res = applyMismatchRepair(db as any, PID)
  check("repair un-binds 1 row", res.applied, 1)
  check("repair clears target", targetOf(db, "wrongInnerCall"), null)
  const pol = (db.prepare("SELECT json_extract(metadata,'$.bindingPolicy') p FROM brain_relationship WHERE id=?").get(`${PID}:r:wrongInnerCall`) as any)?.p
  check("repair writes the withdrawn policy", pol, ELIXIR_MISMATCH_POLICY)
  check("repair leaves the correct bindings alone (passthrough)", targetOf(db, "innerOwn"), `${PID}:s:passFilter`)
  check("repair leaves the correct bindings alone (outer call)", targetOf(db, "outerCall"), `${PID}:s:callOuter`)
  const res2 = applyMismatchRepair(db as any, PID)
  check("repair idempotent (second applied 0)", res2.applied, 0)
  // fixed pass afterwards should NOT re-bind the withdrawn row
  const out = applyNew(db as any, PID)
  check("fixed pass after repair leaves the withdrawn row unbound", targetOf(db, "wrongInnerCall"), null)
  check("fixed pass after repair rebounds nothing", out.rebound, 0)
  db.close()
}

console.log(`\nRESULT: ${fails === 0 ? "PASS" : `FAIL — ${fails} assertion(s)`}`)
try { rmSync(dir, { recursive: true, force: true }) } catch {}
process.exit(fails === 0 ? 0 : 1)
