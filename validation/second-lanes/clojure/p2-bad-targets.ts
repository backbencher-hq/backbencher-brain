import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
console.log("targets containing either bracket or a space or ':as' — malformed if present:")
for (const r of q(`SELECT r.target_external tgt, r.metadata md, f.relative_path p
  FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='clojure' AND r.relationship_type IN ('references','imports')
    AND r.target_symbol_id IS NULL
    AND (r.target_external LIKE '%[%' OR r.target_external LIKE '% %' OR r.target_external LIKE '%:as%')`))
  console.log(`  tgt=${JSON.stringify(r.tgt)}  file=${r.p}`)
