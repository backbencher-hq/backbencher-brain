// Which import-resolution metadata keys does protobuf actually write? The resolver arm reads
// `importProjectFile`; if the lane writes that on only some rows, the rest need a named disposition.
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const keys = ["importProjectFile", "modulePath", "filePath", "sourcePathClaim"]
const base = `FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='protobuf' AND r.relationship_type='imports'`
console.log("protobuf imports:", JSON.stringify(q(`SELECT COUNT(*) n ${base}`)[0]))
for (const k of keys) {
  console.log(
    `  ${k.padEnd(20)}`,
    JSON.stringify(q(`SELECT COUNT(*) n, SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) bound ${base} AND json_extract(r.metadata,'$.${k}') IS NOT NULL`)[0]),
  )
}
