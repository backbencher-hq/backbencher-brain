import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { bbProjectsDir } = await import(path.join(ROOT, "src/util/bb-data-dir.ts"))
const Database = (await import(path.join(ROOT, "node_modules/better-sqlite3/lib/index.js"))).default
const proj = "<corpus-root>/SampleApp"
const db = new Database(path.join(bbProjectsDir(), getProjectId(proj), "brain.db"), { readonly: true, fileMustExist: true })
const c = db.prepare(`SELECT s.name, COUNT(*) copies FROM brain_symbol s
   WHERE s.symbol_type IN ('function','method','class')
   GROUP BY s.name HAVING copies BETWEEN 2 AND 60 ORDER BY copies DESC`).all() as any[]
console.log("candidates:", c.length, c.slice(0,5).map(x=>x.name+":"+x.copies).join(" "))
const KINDS=["calls","instantiates","extends","implements"]; const k=KINDS.map(()=>"?").join(",")
for (const name of c.slice(0,3).map(x=>x.name)) {
  const copies = db.prepare(`SELECT s.id, f.relative_path rel, s.line_start line,
      (SELECT COUNT(DISTINCT r.source_symbol_id) FROM brain_relationship r
        WHERE r.target_symbol_id = s.id AND r.relationship_type IN (${k})) own
      FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.name = ?`).all(name, ...KINDS) as any[]
  console.log(name, "copies", copies.length, "totalOwn", copies.reduce((a,x)=>a+(x.own??0),0))
}
db.close()
