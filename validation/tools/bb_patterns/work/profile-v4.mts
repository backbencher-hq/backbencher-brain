process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const dbPath = process.argv[2], projectId = process.argv[3]
const db = new Database(dbPath, { readonly: true, fileMustExist: true })
let t = performance.now()
const show = (l: string) => { console.log(((performance.now()-t)).toFixed(0).padStart(7), "ms", l); t = performance.now() }
// qualified_calls scan
db.prepare("SELECT file_id AS fileId, qualified_calls AS calls FROM brain_symbol WHERE project_id = ? AND qualified_calls IS NOT NULL").all(projectId)
show("qualified_calls scan")
db.prepare("SELECT file_id AS fileId, import_path AS importPath FROM brain_import WHERE project_id = ?").all(projectId)
show("brain_import scan")
// per-file symbol reads for import-involved files (reproduce the loop cost)
const files = db.prepare("SELECT id FROM brain_file WHERE project_id = ?").all(projectId) as any[]
const stmt = db.prepare("SELECT id, name FROM brain_symbol WHERE file_id = ?")
let n = 0
for (const f of files) n += stmt.all(f.id).length
show(`per-file symbol reads (${files.length} files, ${n} rows)`)
// the candidate loops are JS; measure the map work
const syms = db.prepare("SELECT id, name FROM brain_symbol WHERE project_id = ?").all(projectId) as any[]
const m = new Map<string, number>()
t = performance.now()
for (const s of syms) m.set(s.name, (m.get(s.name) ?? 0) + 1)
show(`name-count map over ${syms.length} symbols`)
