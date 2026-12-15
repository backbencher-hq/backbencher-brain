/**
 * Apply ONLY `resolveRubyModuleOwners` to a store.
 *
 * WHY A DEDICATED APPLIER: `apply-guards.ts` runs twenty passes and this unit's change must be
 * attributable to one. Same reasoning as `ruby-gate-apply.ts` — one attributed, falsified pass.
 *
 *     script/ruby-module-owner-apply.ts <db> [--apply]
 */
import Database from "better-sqlite3"
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { resolveRubyModuleOwners } from "../src/ast/ruby-module-owner-resolution"

const dbPath = process.argv[2]
const apply = process.argv.includes("--apply")
if (!dbPath || !existsSync(dbPath)) { console.error("usage: ruby-module-owner-apply.ts <db> [--apply]"); process.exit(2) }
const lock = join(dirname(dbPath), ".index.lock")
if (existsSync(lock)) { console.error(`REFUSED: ${lock} exists`); process.exit(1) }

let workPath = dbPath
let tmpDir: string | null = null
if (!apply) {
  tmpDir = mkdtempSync(join(tmpdir(), "rbmod-apply-"))
  workPath = join(tmpDir, "brain.db")
  copyFileSync(dbPath, workPath)
  console.log(`  DRY RUN on a copy at ${workPath}; source untouched`)
}
const db = new Database(workPath)
const pid = (db.prepare("SELECT project_id p FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").get() as any)?.p
if (!pid) { console.error("store has no project"); process.exit(2) }

const resolved = () => Number((db.prepare("SELECT COUNT(*) n FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL").get(pid) as any).n)

console.log(`${apply ? "APPLYING" : "DRY RUN"} -> ${dbPath}  (project ${pid})`)
const before = resolved()
console.log("BEFORE resolved:", before)
const out = resolveRubyModuleOwners(db as any, pid)
const after = resolved()
console.log("pass:", JSON.stringify(out))
console.log("AFTER  resolved:", after)

/**
 * THE INVARIANT: this pass is a REBIND, so `resolved` must RISE by exactly the number it bound.
 * A relabel would leave it flat; a bug would move it by a different amount. Asserted, not observed.
 */
const delta = after - before
if (delta !== out.bound) {
  console.error(`\nFAIL — INVARIANT VIOLATED: resolved moved +${delta} but the pass reports bound=${out.bound}.`)
  process.exitCode = 1
} else {
  console.log(`INVARIANT: resolved rose by exactly bound (+${delta})  PASS`)
}
const stale = Number((db.prepare(`SELECT COUNT(*) n FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL
   AND json_extract(metadata,'$.bindingPolicy') LIKE 'withdrawn-%'`).get(pid) as any).n)
console.log(`bound rows still carrying a withdrawn-% policy: ${stale} ${stale === 0 ? "(PASS)" : "(FAIL — the ts contradiction)"}`)
if (stale !== 0) process.exitCode = 1
const again = resolveRubyModuleOwners(db as any, pid)
console.log(`IDEMPOTENCE rerun: bound=${again.bound} ${again.bound === 0 ? "PASS" : "FAIL"}`)
if (again.bound !== 0) process.exitCode = 1
db.close()
if (tmpDir) { try { rmSync(tmpDir, { recursive: true, force: true }) } catch {} }
