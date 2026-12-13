// Open the "unexplained" bucket of a store: what are these rows, by kind and target, and does a
// declaration exist anywhere in the store that they could bind to?  Without this, a census reports a
// cause that is not a cause.
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const L = process.argv[3]!
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
const EX = `(COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0) IN (1,'1','true'))`
const scope = `FROM brain_relationship r
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  JOIN brain_file f ON f.id = s.file_id
  WHERE f.language=? AND r.target_symbol_id IS NULL AND NOT ${EX}
    AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
    AND json_extract(r.metadata,'$.externalReason') IS NULL`

console.log(`== ${L} unexplained, by kind`)
for (const r of q(`SELECT r.relationship_type k, COUNT(*) n ${scope} GROUP BY k ORDER BY n DESC`, L))
  console.log(`  ${String(r.n).padStart(6)} ${r.k}`)

console.log("\n== does a declaration with that name exist ANYWHERE in the store?")
const r = db.prepare(`SELECT
  SUM(CASE WHEN EXISTS (SELECT 1 FROM brain_symbol s2 WHERE s2.name = r.target_external) THEN 1 ELSE 0 END) declared,
  COUNT(*) total ${scope}`).get(L) as any
console.log("  declared somewhere:", r.declared, "of", r.total)

console.log("\n== metadata keys present on them")
const rows = q(`SELECT r.metadata md ${scope}`, L)
const keys = new Map<string, number>()
for (const x of rows) {
  let j: any = {}
  try { j = JSON.parse(x.md || "{}") } catch {}
  for (const k of Object.keys(j)) keys.set(k, (keys.get(k) ?? 0) + 1)
}
for (const [k, n] of [...keys.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14))
  console.log(`  ${String(n).padStart(6)} ${k}`)

console.log("\n== sample targets")
for (const x of q(`SELECT r.relationship_type k, r.target_external t ${scope} LIMIT 10`, L))
  console.log(`  ${String(x.k).padEnd(12)} ${JSON.stringify(x.t)}`)
