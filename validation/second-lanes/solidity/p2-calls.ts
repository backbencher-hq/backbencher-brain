// The 1,243 unexplained solidity `calls`: they carry calleeKind + calleeOwner, so the analyzer KNEW
// what they were. Let me read what it knew and why it still refused.
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
const EX = `(COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0) IN (1,'1','true'))`
const scope = `FROM brain_relationship r
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  JOIN brain_file f ON f.id = s.file_id
  WHERE f.language='solidity' AND r.target_symbol_id IS NULL AND NOT ${EX}
    AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
    AND json_extract(r.metadata,'$.externalReason') IS NULL
    AND r.relationship_type='calls'`

console.log("== calleeKind distribution")
for (const r of q(`SELECT json_extract(r.metadata,'$.calleeKind') k, COUNT(*) n ${scope} GROUP BY k ORDER BY n DESC`))
  console.log(`  ${String(r.n).padStart(5)} ${r.k}`)

console.log("\n== calleeOwner distribution (top 12)")
for (const r of q(`SELECT json_extract(r.metadata,'$.calleeOwner') o, COUNT(*) n ${scope} GROUP BY o ORDER BY n DESC LIMIT 12`))
  console.log(`  ${String(r.n).padStart(5)} ${JSON.stringify(r.o)}`)

console.log("\n== is the calleeOwner a contract DECLARED in the store?")
const r = db.prepare(`SELECT
  SUM(CASE WHEN EXISTS (SELECT 1 FROM brain_symbol s2 WHERE s2.name = json_extract(r.metadata,'$.calleeOwner')) THEN 1 ELSE 0 END) ownerDeclared,
  SUM(CASE WHEN EXISTS (SELECT 1 FROM brain_symbol s2 WHERE s2.name = r.target_external) THEN 1 ELSE 0 END) methodDeclared,
  COUNT(*) total ${scope}`).get() as any
console.log("  ", JSON.stringify(r))

console.log("\n== samples")
for (const x of q(`SELECT r.target_external t, json_extract(r.metadata,'$.calleeKind') k,
   json_extract(r.metadata,'$.calleeOwner') o, json_extract(r.metadata,'$.isSolidityCall') s ${scope} LIMIT 10`))
  console.log(`  target=${JSON.stringify(x.t)} kind=${x.k} owner=${JSON.stringify(x.o)} solCall=${x.s}`)
