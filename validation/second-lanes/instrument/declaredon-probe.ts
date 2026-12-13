import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
const L = process.argv[3]!

console.log(`== ${L}: declaredOn values on UNBOUND rows`)
for (const r of q(
  `SELECT json_extract(r.metadata,'$.declaredOn') v, COUNT(*) n
   FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
   JOIN brain_file f ON f.id=s.file_id
   WHERE f.language=? AND r.target_symbol_id IS NULL
     AND json_extract(r.metadata,'$.declaredOn') IS NOT NULL
   GROUP BY v ORDER BY n DESC LIMIT 12`,
  L,
))
  console.log(`  ${String(r.n).padStart(5)} ${JSON.stringify(r.v)}`)

console.log(`\n== ${L}: does the declaredOn file actually DECLARE the target name?`)
const r = db
  .prepare(
    `SELECT
      SUM(CASE WHEN EXISTS (
        SELECT 1 FROM brain_symbol t2 JOIN brain_file tf ON tf.id=t2.file_id
        WHERE tf.relative_path = json_extract(r.metadata,'$.declaredOn')
          AND t2.name = r.target_external) THEN 1 ELSE 0 END) resolvable,
      COUNT(*) total
     FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
     JOIN brain_file f ON f.id=s.file_id
     WHERE f.language=? AND r.target_symbol_id IS NULL
       AND json_extract(r.metadata,'$.declaredOn') IS NOT NULL`,
  )
  .get(L) as any
console.log("  ", JSON.stringify(r))
