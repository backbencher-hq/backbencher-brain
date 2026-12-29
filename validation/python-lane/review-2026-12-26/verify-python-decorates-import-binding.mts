/**
 * PY-R4-A08 — a project-defined decorator imported under an alias
 * (`from .decorators import my_decorator as deco; @deco`) binds to the imported symbol
 * through the store's import-bound resolution pass. Before the fix the `decorates` row
 * stayed detached while the same alias in a `calls` row bound (`import-alias`).
 *
 * Usage: bun run validation/python-lane/review-2026-12-26/verify-python-decorates-import-binding.mts
 * Requires an indexed store: pass the DB path as argv[2].
 */
import { Database } from "bun:sqlite"

const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: verify-python-decorates-import-binding.mts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true })
const rows = db.prepare(`
  SELECT r.relationship_type AS kind, r.target_external AS target,
         r.target_symbol_id IS NOT NULL AS bound,
         json_extract(r.metadata, '$.bindingBasis') AS basis
    FROM brain_relationship r
   WHERE r.relationship_type = 'decorates' AND r.target_external = 'deco'
`).all() as Array<{ kind: string; target: string; bound: number; basis: string | null }>
if (rows.length === 0) { console.error("FAIL: no decorates deco row found"); process.exit(1) }
for (const r of rows) {
  if (r.bound !== 1 || r.basis !== "import-alias") {
    console.error(`FAIL: decorates ${r.target} bound=${r.bound} basis=${r.basis}`); process.exit(1)
  }
}
console.log(`PASS: ${rows.length} decorates row(s) bound via import-alias`)
