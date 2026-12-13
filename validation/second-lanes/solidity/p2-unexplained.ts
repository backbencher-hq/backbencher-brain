// The 1,414 UNEXPLAINED solidity rows: what are they, by kind and by target?
// A P1 census that names a cause is only useful if the "unexplained" bucket can be opened.
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const EX = `(COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0) IN (1,'1','true'))`
const scope = `FROM brain_relationship r
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  JOIN brain_file f ON f.id = s.file_id
  WHERE f.language='solidity' AND r.target_symbol_id IS NULL AND NOT ${EX}
    AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
    AND json_extract(r.metadata,'$.externalReason') IS NULL`

console.log("== by kind")
for (const r of q(`SELECT r.relationship_type k, COUNT(*) n ${scope} GROUP BY k ORDER BY n DESC`))
  console.log(`  ${String(r.n).padStart(5)} ${r.k}`)

console.log("\n== metadata discriminators present on them")
const rows = q(`SELECT r.metadata md ${scope}`)
const keys = new Map<string, number>()
for (const r of rows) {
  let j: any = {}
  try { j = JSON.parse(r.md || "{}") } catch {}
  for (const k of Object.keys(j)) keys.set(k, (keys.get(k) ?? 0) + 1)
}
for (const [k, n] of [...keys.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16))
  console.log(`  ${String(n).padStart(5)} ${k}`)

console.log("\n== do their targets exist as a declaration ANYWHERE in the store?")
const r = db.prepare(`SELECT
  SUM(CASE WHEN EXISTS (SELECT 1 FROM brain_symbol s2 WHERE s2.name = r.target_external) THEN 1 ELSE 0 END) declared,
  COUNT(*) total ${scope}`).get() as any
console.log("  ", JSON.stringify(r))

console.log("\n== sample targets")
for (const x of q(`SELECT r.relationship_type k, r.target_external t ${scope} LIMIT 12`))
  console.log(`  ${x.k.padEnd(12)} ${JSON.stringify(x.t)}`)
