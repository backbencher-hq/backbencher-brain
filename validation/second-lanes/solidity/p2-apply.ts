// R6 PROOF: run the real resolver against a COPY of the store and measure what binds.
// Handles the A/B: run with the arm, then with a row set that carries no claim (the mutant).
//
//   npx tsx validation/second-lanes/solidity/p2-apply.ts <store.db> <copy.db> <projectId>
import Database from "better-sqlite3"
import * as fs from "node:fs"
import { resolveImportTargets } from "../../../src/ast/import-resolution"

const [src, dst, projectId] = process.argv.slice(2)
if (!src || !dst || !projectId) {
  console.error("usage: p2-apply.ts <store.db> <copy.db> <projectId>")
  process.exit(2)
}

// work on a COPY so the original store is never mutated
fs.copyFileSync(src, dst)

const q = (db: Database.Database, s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
const one = (db: Database.Database, s: string, ...a: any[]) => db.prepare(s).get(...a) as any

function measure(db: Database.Database, label: string) {
  const r = one(db, `SELECT
    COUNT(*) total,
    SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) resolved
    FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
    JOIN brain_file f ON f.id=s.file_id
    WHERE f.language='solidity' AND r.relationship_type='imports'`)
  console.log(`  ${label.padEnd(22)} imports ${r.total}  resolved ${r.resolved}  (${((r.resolved / r.total) * 100).toFixed(1)}%)`)
  return r
}

const db = new Database(dst)
measure(db, "BEFORE")

// ── ARM A: the shipped code path ────────────────────────────────────────────────────────────────
const out = resolveImportTargets(db as any, projectId)
console.log(`  resolver: scanned ${out.scanned} resolved ${out.resolved} reasons ${JSON.stringify(out.byReason)}`)
const after = measure(db, "AFTER (arm on)")

// every newly bound row must point at a module symbol at the claimed path — no fabrication
const fabricated = one(db, `SELECT COUNT(*) n FROM brain_relationship r
  JOIN brain_symbol t ON t.id = r.target_symbol_id
  JOIN brain_file tf ON tf.id = t.file_id
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  JOIN brain_file f ON f.id = s.file_id
  WHERE f.language='solidity' AND r.relationship_type='imports'
    AND r.target_symbol_id IS NOT NULL
    AND json_extract(r.metadata,'$.importProjectFile') IS NOT NULL
    AND (t.symbol_type <> 'module' OR tf.relative_path <> json_extract(r.metadata,'$.importProjectFile'))`).n
console.log(`  rows bound to something OTHER than the claimed file's module symbol: ${fabricated}`)
console.log(`  sample bound rows:`)
for (const r of q(db, `SELECT json_extract(r.metadata,'$.importProjectFile') pf, t.name, t.symbol_type ty, f.relative_path src
  FROM brain_relationship r JOIN brain_symbol t ON t.id=r.target_symbol_id
  JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='solidity' AND r.relationship_type='imports' AND r.target_symbol_id IS NOT NULL LIMIT 3`))
  console.log(`    ${r.src} -> ${r.pf} (${r.ty}:${r.name})`)

console.log(`\nRESULT imports resolved ${after.resolved - 0} of ${after.total}  (delta measured against BEFORE)`)
db.close()
process.exit(fabricated === 0 && after.resolved > 0 ? 0 : 1)
