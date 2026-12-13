import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

console.log("== solidity uses unbound with isVariableReference: by policy")
for (const r of q(`SELECT COALESCE(json_extract(metadata,'$.bindingPolicy'),'<none>') p, COUNT(*) n
  FROM brain_relationship
  WHERE relationship_type='uses' AND target_symbol_id IS NULL
    AND json_extract(metadata,'$.isVariableReference')=1
  GROUP BY p ORDER BY n DESC LIMIT 8`)) console.log(`  ${String(r.n).padStart(6)} ${r.p}`)

console.log("\n== sample targets of the <none> ones")
for (const r of q(`SELECT target_external t, json_extract(metadata,'$.isMemberReference') mem,
   json_extract(metadata,'$.viaObjectBase') base
  FROM brain_relationship
  WHERE relationship_type='uses' AND target_symbol_id IS NULL
    AND json_extract(metadata,'$.isVariableReference')=1
    AND json_extract(metadata,'$.bindingPolicy') IS NULL
  LIMIT 10`)) console.log(`  ${JSON.stringify(r.t)}  member=${r.mem}  base=${JSON.stringify(r.base)}`)

console.log("\n== how many of those targets ARE declared somewhere in the store?")
const row = db.prepare(`SELECT
  SUM(CASE WHEN EXISTS (SELECT 1 FROM brain_symbol s2 WHERE s2.name = r.target_external) THEN 1 ELSE 0 END) declaredSomewhere,
  COUNT(*) total
  FROM brain_relationship r
  WHERE r.relationship_type='uses' AND r.target_symbol_id IS NULL
    AND json_extract(r.metadata,'$.isVariableReference')=1`).get() as any
console.log("  ", JSON.stringify(row))
