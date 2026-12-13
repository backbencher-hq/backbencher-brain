import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
const L = process.argv[3]!
const EX = `(COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0) IN (1,'1','true'))`

console.log(`== ${L}: unbound calls — are they LOCALLY DECLARED in the SAME file?`)
const r = db
  .prepare(
    `SELECT
      SUM(CASE WHEN EXISTS (
        SELECT 1 FROM brain_symbol t2
        WHERE t2.file_id = s.file_id AND t2.name = r.target_external) THEN 1 ELSE 0 END) sameFile,
      COUNT(*) total
     FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
     JOIN brain_file f ON f.id=s.file_id
     WHERE f.language=? AND r.target_symbol_id IS NULL AND NOT ${EX}
       AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
       AND json_extract(r.metadata,'$.externalReason') IS NULL
       AND r.relationship_type='calls'`,
  )
  .get(L) as any
console.log("  ", JSON.stringify(r))

console.log(`\n== ${L}: the 20 most frequent unbound call targets`)
for (const x of q(
  `SELECT r.target_external t, COUNT(*) n
   FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
   JOIN brain_file f ON f.id=s.file_id
   WHERE f.language=? AND r.target_symbol_id IS NULL AND NOT ${EX}
     AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
     AND json_extract(r.metadata,'$.externalReason') IS NULL
     AND r.relationship_type='calls'
   GROUP BY t ORDER BY n DESC LIMIT 20`,
  L,
))
  console.log(`  ${String(x.n).padStart(5)} ${JSON.stringify(x.t)}`)

console.log(`\n== ${L}: are ANY of those a project declaration?`)
const r2 = db
  .prepare(
    `SELECT COUNT(DISTINCT r.target_external) n FROM brain_relationship r
     JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
     WHERE f.language=? AND r.target_symbol_id IS NULL AND r.relationship_type='calls'
       AND EXISTS (SELECT 1 FROM brain_symbol t2 WHERE t2.name = r.target_external)`,
  )
  .get(L) as any
console.log("  distinct unbound call targets that DO name a project declaration:", JSON.stringify(r2))
