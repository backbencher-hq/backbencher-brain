import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
// A published TARGET must be a name. Any target carrying bracket/space reader syntax is not one.
const rows = q(`SELECT r.relationship_type kind, r.target_external tgt, COUNT(*) n
  FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='clojure'
    AND (r.target_external LIKE '%[%' OR r.target_external LIKE '%]%' OR r.target_external LIKE '% %')
  GROUP BY kind, tgt ORDER BY n DESC`)
let total = 0
for (const r of rows) { total += r.n; console.log(`  ${String(r.n).padStart(3)} ${r.kind.padEnd(12)} ${JSON.stringify(r.tgt)}`) }
console.log(`\nmalformed targets: ${rows.length} distinct, ${total} rows`)
