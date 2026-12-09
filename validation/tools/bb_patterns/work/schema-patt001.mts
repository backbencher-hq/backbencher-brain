import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
for (const t of ["brain_relationship","brain_symbol","brain_file","brain_import"]) {
  const sql = (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(t) as any)?.sql ?? "(none)"
  console.log("TABLE", t, "\n" + sql + "\n")
  const idx = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name=?").all(t) as any[]
  for (const i of idx) console.log("  IDX", i.name, "::", i.sql ?? "(auto)")
  console.log()
}
const rows = db.prepare("SELECT rel.relationship_type AS rt, COUNT(*) c FROM brain_relationship rel WHERE rel.project_id=? GROUP BY rel.relationship_type ORDER BY c DESC").all(projectId) as any[]
console.log("relationship types:", rows.map(r=>`${r.rt}=${r.c}`).join(" "))
const used = db.prepare(`SELECT COUNT(*) c FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type IN ('calls','instantiates','extends','implements','uses','references','imports','overrides','renders','decorates','mixes_in')`).get(projectId) as any
console.log("usage rows:", used.c)
const rep = db.prepare("SELECT COUNT(*) c FROM brain_symbol WHERE project_id=? AND symbol_type IN ('function','method','class','interface','struct','enum')").get(projectId) as any
console.log("reported symbols:", rep.c)
