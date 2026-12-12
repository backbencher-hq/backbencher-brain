#!/usr/bin/env -S npx tsx
/**
 * RUN the Dart restore pass against a COPY of the store and report what it does.
 *
 * This is the measurement that turns "the module exists" into "the module works": it executes the
 * real exported function, against real rows, and prints the before/after census so the delta is
 * read from the store rather than asserted from the design.
 *
 * It REFUSES to run against a live store: it requires the path to be a copy, because the pass
 * writes and the campaign's stores are shared between agents.
 */
import Database from "better-sqlite3"
import { applyDartLibraryReachabilityRestore } from "../../src/ast/dart-library-reachability"
import { byDesignPolicySql } from "../../src/ast/binding-policy-taxonomy"

const DB = process.argv[2]
if (!DB) { console.error("usage: probe-restore.ts <copy-of-store.db>"); process.exit(2) }
if (!/probe|copy|scratch/.test(DB)) {
  console.error(`REFUSED: ${DB} does not look like a copy (name must contain probe/copy/scratch)`)
  process.exit(2)
}
const db = new Database(DB)

type Row = { t: string; edges: number; resolved: number; external: number; byd: number; gap: number }
const PRED = byDesignPolicySql("json_extract(r.metadata, '$.bindingPolicy')")
function census(): Row[] {
  const proj = (db.prepare(
    "SELECT project_id AS p FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1",
  ).get() as any).p
  return db.prepare(`
    SELECT r.relationship_type AS t, COUNT(*) AS edges,
           SUM(r.target_symbol_id IS NOT NULL) AS resolved,
           SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 0
                    WHEN json_extract(r.metadata,'$.bindingPolicy')='declared-external' THEN 1
                    WHEN json_extract(r.metadata,'$.isExternalTarget')=1 THEN 1 ELSE 0 END) AS external,
           SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 0
                    WHEN json_extract(r.metadata,'$.bindingPolicy')='declared-external' THEN 0
                    WHEN json_extract(r.metadata,'$.isExternalTarget')=1 THEN 0
                    WHEN ${PRED} THEN 1 ELSE 0 END) AS byd
      FROM brain_relationship r
      JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      JOIN brain_file   f  ON f.id = ss.file_id
     WHERE r.project_id = ? AND lower(COALESCE(f.language,'')) = 'dart'
     GROUP BY 1 ORDER BY 2 DESC`).all(proj) as any[] as Row[]
}

const before = census()
const proj = (db.prepare(
  "SELECT project_id AS p FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1",
).get() as any).p
const t0 = Date.now()
const out = applyDartLibraryReachabilityRestore(db, proj)
const ms = Date.now() - t0
const after = census()

const B = new Map(before.map((r) => [r.t, r]))
console.log(`restore pass: scanned ${out.scanned}, RESTORED ${out.restored}, ambiguous ${out.ambiguous}, unreachable ${out.unreachable}  (${ms}ms)\n`)
console.log(`${"kind".padEnd(14)}${"edges".padStart(9)}${"resolved".padStart(11)}${"external".padStart(10)}${"by_design".padStart(12)}${"GAP".padStart(8)}`)
console.log("-".repeat(64))
const T = { e: 0, r: 0, x: 0, d: 0, g: 0 }, Tb = { e: 0, r: 0, x: 0, d: 0, g: 0 }
for (const a of after) {
  const b = B.get(a.t)!
  const ga = a.edges - a.resolved - a.external - a.byd
  const gb = b.edges - b.resolved - b.external - b.byd
  T.e += a.edges; T.r += a.resolved; T.x += a.external; T.d += a.byd; T.g += ga
  Tb.e += b.edges; Tb.r += b.resolved; Tb.x += b.external; Tb.d += b.byd; Tb.g += gb
  const d = a.resolved - b.resolved
  console.log(`${a.t.padEnd(14)}${a.edges.toLocaleString().padStart(9)}${a.resolved.toLocaleString().padStart(11)}${a.external.toLocaleString().padStart(10)}${a.byd.toLocaleString().padStart(12)}${ga.toLocaleString().padStart(8)}` + (d ? `   +${d.toLocaleString()} resolved` : ""))
}
console.log("-".repeat(64))
const cov = (r: number, e: number, x: number) => (e - x ? (r / (e - x) * 100).toFixed(1) : "0.0")
console.log(`${"TOTAL".padEnd(14)}${T.e.toLocaleString().padStart(9)}${T.r.toLocaleString().padStart(11)}${T.x.toLocaleString().padStart(10)}${T.d.toLocaleString().padStart(12)}${T.g.toLocaleString().padStart(8)}`)
console.log(`\nBEFORE  resolved ${Tb.r.toLocaleString()}  external ${Tb.x.toLocaleString()}  by_design ${Tb.d.toLocaleString()}  GAP ${Tb.g.toLocaleString()}   coverage ${cov(Tb.r, Tb.e, Tb.x)}%`)
console.log(`AFTER   resolved ${T.r.toLocaleString()}  external ${T.x.toLocaleString()}  by_design ${T.d.toLocaleString()}  GAP ${T.g.toLocaleString()}   coverage ${cov(T.r, T.e, T.x)}%`)
const ok = (c: { e: number; r: number; x: number; d: number; g: number }) => c.r + c.x + c.d + c.g
console.log(`\nCONTRACT before ${ok(Tb).toLocaleString()}/${Tb.e.toLocaleString()} ${ok(Tb) === Tb.e ? "PASS" : "FAIL"}`)
console.log(`CONTRACT after  ${ok(T).toLocaleString()}/${T.e.toLocaleString()} ${ok(T) === T.e ? "PASS" : "FAIL"}`)
db.close()
