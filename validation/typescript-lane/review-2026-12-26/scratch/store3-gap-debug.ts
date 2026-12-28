import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
// gaps with owner that look like externally-imported types
const rows = db.prepare(`
  SELECT r.id AS id, r.target_external AS leaf, r.metadata AS md, sf.relative_path AS srcPath
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx')
     AND r.target_symbol_id IS NULL AND r.relationship_type IN ('calls','uses','instantiates','references')
     AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
     AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
     AND json_extract(r.metadata,'$.externalReason') IS NULL
     AND json_extract(r.metadata,'$.owner') = 'Dayjs'
`).all(pid) as any[]
console.log("Dayjs gaps:", rows.length)
for (const g of rows.slice(0, 3)) {
  const md = JSON.parse(g.md)
  console.log("gap", g.leaf, "file:", g.srcPath, "owner:", md.owner)
  const imps = db.prepare(`SELECT target_external te, json_extract(metadata,'$.isExternalTarget') ext, json_extract(metadata,'$.bindingPolicy') bp, json_extract(metadata,'$.module') m FROM brain_relationship WHERE relationship_type='imports' AND source_external=?`).all(g.srcPath) as any[]
  console.log("  imports:", imps.filter((i:any)=>String(i.te).includes('Dayjs')))
}
