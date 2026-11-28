/**
 * P02 GATE ON A REAL INDEX — the database-copy proof.
 *
 * WHY THIS EXISTS. The synthetic control (`cross-language-binding.ts`) indexes a two-file
 * project and proves the rule at the pipeline level. This script proves the SAME pass on a
 * real, whole-corpus index without touching it: it copies the project database, runs the
 * production gate functions on the copy, and asserts that after the pass
 *
 *   A  no cross-language row is BOUND unless its language pair is a declared bridge
 *      (`P02_BRIDGE_PAIRS`: java-scala, ts-js, c-cpp, …), for EVERY relationship label;
 *   B  no BOUND row still carries a `bindingPolicy` marker (the marker describes a refusal;
 *      a later re-binding used to leave it behind, which is what made an intermediate census
 *      read "5,214 refused but bound" — a stale-marker artifact, not ignored refusals);
 *   C  the counts are printed for before/after, so the movement is attributable.
 *
 * The copy is deleted afterwards. The source database is opened read-only and is never
 * written. On a database that is already fresh this script is a no-op assertion; on an index
 * built before the widening it demonstrates the fix.
 *
 * Run: BB_P02_DB=/home/…/.bb/projects/<id>/brain.db npx tsx validation/m14/fixtures/dart/p02-gate-db-proof.ts
 * Exit: 0 pass · 1 an assertion failed · 2 no database supplied.
 */
import { copyFileSync, mkdtempSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..")
const nodeRequire = createRequire(import.meta.url)
const Database = nodeRequire("better-sqlite3")

const src = process.env.BB_P02_DB
if (!src) {
  console.error("REFUSED: set BB_P02_DB to a bb project brain.db (the source is copied, never written).")
  process.exit(2)
}

const work = mkdtempSync(join(tmpdir(), "bb-p02-proof-"))
const copy = join(work, "brain.db")
copyFileSync(src, copy)
const db = new Database(copy) // read-write on the COPY only
const raw = { run: (sql: string) => db.prepare(sql).run(), prepare: (sql: string) => db.prepare(sql) }
const indexer: any = await import(pathToFileURL(join(ROOT, "src/ast/parallel-indexer.ts")).href)

const projectId = (db.prepare("SELECT project_id AS p FROM brain_relationship LIMIT 1").get() as any)?.p
if (!projectId) {
  console.error("REFUSED: the database holds no relationships.")
  process.exit(2)
}

function crossBound(): Array<{ label: string; a: string; b: string; n: number }> {
  return db.prepare(`
    SELECT r.relationship_type AS label, lower(sf.language) AS a, lower(tf.language) AS b, COUNT(*) AS n
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
    JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    JOIN brain_file tf ON tf.id = ts.file_id
    GROUP BY 1,2,3
  `).all().filter((r: any) => r.a && r.b && r.a !== r.b) as any
}

const before = crossBound()
const beforeUndeclared = before.filter((r) => !indexer.p02PairIsDeclaredBridge(r.a, r.b))
const g = indexer.applyP02BindingGates(raw, projectId)
const d = indexer.applyP02CrossLanguageDegrade(raw, projectId)
const after = crossBound()
const afterUndeclared = after.filter((r) => !indexer.p02PairIsDeclaredBridge(r.a, r.b))

const markedBound = Number(db.prepare(`
  SELECT COUNT(*) AS n FROM brain_relationship
  WHERE target_symbol_id IS NOT NULL AND json_extract(metadata,'$.bindingPolicy') IS NOT NULL
`).get().n)
const declared = after.filter((r) => indexer.p02PairIsDeclaredBridge(r.a, r.b))

console.log(`project ${projectId}: unbound=${g.unbound} degraded=${d.degraded}`)
console.log(`cross-language bound rows before: ${before.length} (${beforeUndeclared.length} undeclared pair(s))`)
console.log(`cross-language bound rows after : ${after.length} (${afterUndeclared.length} undeclared pair(s), ${declared.length} declared-bridge row(s))`)
console.log(`bound rows still carrying a refusal marker: ${markedBound}`)

let failed = false
if (afterUndeclared.length > 0) {
  failed = true
  for (const r of afterUndeclared.slice(0, 10)) console.error(`FAIL still bound: ${r.label} ${r.a}->${r.b} x${r.n}`)
}
if (markedBound > 0) {
  failed = true
  console.error(`FAIL ${markedBound} bound row(s) still carry bindingPolicy (stale marker)`)
}
if (!failed) console.log("PASS P02 on a real index — every undeclared cross-language binding is unbound for every label, and no stale refusal marker survives a binding")
db.close()
rmSync(work, { recursive: true, force: true })
process.exit(failed ? 1 : 0)
