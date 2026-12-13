// Protobuf lane: are its unbound imports the same class of defect solidity had (a table the resolver
// reads never being written), or something else?
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

console.log("brain_import total:", JSON.stringify(q("SELECT COUNT(*) n FROM brain_import")[0]))
console.log(
  "by language:",
  JSON.stringify(
    q(`SELECT f.language l, COUNT(*) n FROM brain_import i JOIN brain_file f ON f.id=i.file_id
       GROUP BY l ORDER BY n DESC LIMIT 5`),
  ),
)
console.log(
  "\nprotobuf imports rows by policy:",
  JSON.stringify(
    q(`SELECT COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'<none>') p, COUNT(*) n
       FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
       JOIN brain_file f ON f.id=s.file_id
       WHERE f.language='protobuf' AND r.relationship_type='imports' AND r.target_symbol_id IS NULL
       GROUP BY p ORDER BY n DESC LIMIT 5`),
  ),
)
console.log(
  "\nprotobuf imports sample targets:",
  JSON.stringify(
    q(`SELECT r.target_external t FROM brain_relationship r
       JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
       WHERE f.language='protobuf' AND r.relationship_type='imports' LIMIT 4`),
  ),
)
