// Taxonomy diff: canonical SQL predicates vs the JS classifier, on one language's unbound rows.
// npx tsx validation/second-lanes/clojure/p1-taxdiff.ts <brain.db> <language>
import Database from "better-sqlite3"
import {
  isByDesignPolicy,
  byDesignPolicySql,
  declaredExternalSql,
  gapSql,
} from "../../../src/ast/binding-policy-taxonomy"

const db = new Database(process.argv[2]!, { readonly: true })
const L = process.argv[3]!
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const EX = declaredExternalSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const BD = byDesignPolicySql("json_extract(r.metadata, '$.bindingPolicy')")
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const from = `FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id WHERE f.language=? AND r.target_symbol_id IS NULL`

const sqlGap = q(`SELECT COUNT(*) n ${from} AND ${GAPS}`, L)[0].n
const sqlBd = q(`SELECT COUNT(*) n ${from} AND NOT ${EX} AND ${BD}`, L)[0].n
const sqlExt = q(`SELECT COUNT(*) n ${from} AND ${EX}`, L)[0].n

const rows = q(`SELECT r.metadata md ${from}`, L)
let jsGap = 0
let jsBd = 0
let jsExt = 0
const gapShapes = new Map<string, number>()
for (const r of rows) {
  let j: any = {}
  try { j = JSON.parse(r.md || "{}") } catch {}
  const ext = j.isExternalTarget === true || j.isExternalTarget === 1 || j.isExternalTarget === "true"
  if (ext) { jsExt++; continue }
  const pol = j.bindingPolicy ?? null
  if (pol != null && pol !== "") {
    if (isByDesignPolicy(pol)) jsBd++
    continue
  }
  const isGap = j.bindingPolicy === undefined && j.isExternalTarget === undefined && j.externalReason === undefined
  if (isGap) jsGap++
  else gapShapes.set(`policy=${JSON.stringify(j.bindingPolicy)} ext=${JSON.stringify(j.isExternalTarget)} reason=${JSON.stringify(j.externalReason)}`, (gapShapes.get(`policy=${JSON.stringify(j.bindingPolicy)} ext=${JSON.stringify(j.isExternalTarget)} reason=${JSON.stringify(j.externalReason)}`) ?? 0) + 1)
}
console.log(`${L} symbol-scoped unbound=${rows.length}`)
console.log(`  external   SQL ${sqlExt}   JS ${jsExt}`)
console.log(`  byDesign   SQL ${sqlBd}   JS ${jsBd}   delta ${jsBd - sqlBd}`)
console.log(`  gap        SQL ${sqlGap}  JS ${jsGap}  delta ${jsGap - sqlGap}`)
const total = jsExt + jsBd + jsGap + [...gapShapes.values()].reduce((a, b) => a + b, 0)
console.log(`  JS closes? ${total} of ${rows.length}`)
console.log("  unbound, no external flag, no policy, NOT gapSql-shaped:")
for (const [k, n] of [...gapShapes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`    ${String(n).padStart(5)} ${k}`)
