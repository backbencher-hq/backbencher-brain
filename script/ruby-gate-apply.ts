/**
 * Apply ONLY `applyP02BindingGates` to a store.
 *
 * WHY THIS EXISTS, AND WHY IT IS NOT `apply-guards.ts --apply`: that script also runs
 * `applyProductionToTestRebind`, which resolves a refused row by UNIQUE BARE NAME with no
 * reachability test. On the ruby sinatra store it rebinds 19 rows to a class the caller does not
 * inherit from (measured: `Sinatra::Base#start` -> `Sinatra::Runner#port`, `#uri` -> `Runner.port`;
 * Runner is a separate class that Base never includes). That is a pre-existing defect in a
 * different pass and it must not be shipped inside a packageScope commit.
 *
 * This applies the ONE pass whose change is attributed and falsified in RUBY-GAP-CLASSIFICATION.md.
 *
 *     script/ruby-gate-apply.ts <db> [--apply]
 */
import Database from "better-sqlite3"
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { applyP02BindingGates } from "../src/ast/parallel-indexer"
import { describeRelabelViolation, relabelInvariant } from "../src/ast/relabel-invariant"

const dbPath = process.argv[2]
const apply = process.argv.includes("--apply")
if (!dbPath || !existsSync(dbPath)) { console.error("usage: ruby-gate-apply.ts <db> [--apply]"); process.exit(2) }
const lock = join(dirname(dbPath), ".index.lock")
if (existsSync(lock)) { console.error(`REFUSED: ${lock} exists`); process.exit(1) }

// DRY RUN IS A REAL RUN ON A COPY (same guarantee as apply-guards.ts): every guard writes
// unconditionally, so a readonly connection would throw mid-pass rather than preview.
let workPath = dbPath
let tmpDir: string | null = null
if (!apply) {
  tmpDir = mkdtempSync(join(tmpdir(), "ruby-gate-"))
  workPath = join(tmpDir, "brain.db")
  copyFileSync(dbPath, workPath)
  console.log(`  DRY RUN on a copy at ${workPath}; source untouched`)
}
const raw = new Database(workPath)
const pid = (raw.prepare("SELECT project_id p FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").get() as any)?.p
if (!pid) { console.error("store has no project"); process.exit(2) }
const db: any = Object.assign(raw, {
  run: (sql: string) => ({ changes: Number((raw.prepare(sql) as any).run()?.changes ?? 0) }),
})
const census = () => raw.prepare(`WITH c AS (SELECT r.target_symbol_id tsid,
    json_extract(r.metadata,'$.bindingPolicy') pol,
    COALESCE(json_extract(r.metadata,'$.isExternalTarget'), json_extract(r.metadata,'$.externalReason')) ex
  FROM brain_relationship r WHERE r.project_id=?)
  SELECT SUM(tsid IS NOT NULL) resolved, SUM(tsid IS NULL AND ex IS NOT NULL) ext,
    SUM(tsid IS NULL AND ex IS NULL AND pol IS NOT NULL) byd,
    SUM(tsid IS NULL AND ex IS NULL AND pol IS NULL) gap, COUNT(*) total FROM c`).get(pid) as any
const rscoped = () => raw.prepare(`SELECT COUNT(*) n FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
  WHERE r.project_id=? AND sf.language='ruby'`).get(pid) as any

console.log(`${apply ? "APPLYING" : "DRY RUN"} -> ${dbPath}  (project ${pid})`)
const before = census()
console.log("BEFORE ", before)
const out = applyP02BindingGates(db, pid)
console.log("gate return:", out)
const after = census()
console.log("AFTER  ", after)

/**
 * THE INVARIANT, ASSERTED RATHER THAN OBSERVED (lead, 2026-12-14).
 *
 * This pass RELABELS: it writes `isExternalTarget`/`externalReason`/`bindingPolicy` on rows that
 * already have no target. It must never create or destroy a binding. So `resolved` - the count of
 * rows carrying a target_symbol_id - must be IDENTICAL across the pass.
 *
 * WHY THIS ASSERTION EXISTS AS CODE AND NOT AS A SENTENCE. A sibling pass
 * (`applyProductionToTestRebind`) resolves a refused row by unique bare name with no reachability
 * test. Running it in the same script moved `resolved` 9,271 -> 9,290 on this very store and all 19
 * new bindings were WRONG (`Sinatra::Base#uri` -> `Sinatra::Runner#port`; Runner is a class Base
 * never includes). Both counts were plausible, GAP fell, and nothing in the summary showed it. The
 * only tell was that resolved CHANGED. A reader who is handed "GAP fell by 1,653" cannot see it;
 * a script that asserts this cannot skip it.
 */
const inv = relabelInvariant(before.resolved, after.resolved)
const resolvedDelta = inv.delta
if (!inv.ok) {
  console.error(`\nFAIL — ${describeRelabelViolation(inv, before.resolved, after.resolved)}`)
  process.exitCode = 1
} else {
  console.log(`INVARIANT: resolved unchanged at ${before.resolved}  PASS (relabel, not a rebind)`)
}
const pkg = raw.prepare(`SELECT COUNT(*) n FROM brain_relationship WHERE project_id=?
  AND json_extract(metadata,'$.externalReason')='package-scope-promoted'`).get(pid) as any
console.log("package-scope-promoted rows:", pkg.n)
const second = applyP02BindingGates(db, pid)
console.log(`IDEMPOTENCE rerun: ${JSON.stringify(second)} ${second.unbound === 0 ? "PASS" : "FAIL"}`)
raw.close()
if (tmpDir) { try { rmSync(tmpDir, { recursive: true, force: true }) } catch {} }
