// What is the ~4.5s the engine's phaseMs does not cover? Time the import-resolution
// block and the candidate loops separately by instrumenting via a proxy: run
// detectOrphans on progressively-invalidated indexes is not possible, so instead
// time the two blocks the phase list omits, using the same SQL they run.
import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const ms = (t: number) => (performance.now() - t) | 0
let t = performance.now()
const devs = db.prepare("SELECT id, relative_path AS rp, language, line_count AS lc FROM brain_file WHERE project_id=?").all(projectId) as any[]
console.log(`${String(ms(t)).padStart(6)}ms  files`)
t = performance.now()
const syms = db.prepare(`SELECT s.id, s.name, s.symbol_type AS st, f.relative_path AS file, f.id AS fileId, f.language AS lang, f.line_count AS flc, COALESCE(s.line_start,0) AS ln, COALESCE(s.line_end,0) AS lne, s.visibility FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.symbol_type IN ('function','method','class','interface','struct','enum')`).all(projectId) as any[]
console.log(`${String(ms(t)).padStart(6)}ms  symbols (${syms.length} rows, ${(JSON.stringify(syms).length/1e6).toFixed(1)} MB JSON)`)
t = performance.now()
const qc = db.prepare("SELECT file_id AS fileId, qualified_calls AS calls FROM brain_symbol WHERE project_id=? AND qualified_calls IS NOT NULL").all(projectId) as any[]
console.log(`${String(ms(t)).padStart(6)}ms  qualified_calls (${qc.length})`)
t = performance.now()
let n = 0
for (const c of qc) { if (!c.calls) continue; try { const p = JSON.parse(c.calls); if (Array.isArray(p)) n += p.length } catch {} }
console.log(`${String(ms(t)).padStart(6)}ms  parse qualified_calls (${n} entries)`)
t = performance.now()
const imp = db.prepare("SELECT file_id AS fileId, import_path AS ip FROM brain_import WHERE project_id=?").all(projectId) as any[]
console.log(`${String(ms(t)).padStart(6)}ms  brain_import (${imp.length})`)
t = performance.now()
const it = db.prepare(`SELECT r.target_external AS ext, r.source_symbol_id AS src, s.file_id AS srcFile FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id=r.source_symbol_id WHERE r.project_id=? AND r.relationship_type='imports'`).all(projectId) as any[]
console.log(`${String(ms(t)).padStart(6)}ms  import target rows (${it.length})`)
// the per-import-involved-file symbol reads
t = performance.now()
const files = new Set<string>()
for (const r of imp) files.add(r.fileId)
const stmt = db.prepare("SELECT id, name FROM brain_symbol WHERE file_id=?")
let rows2 = 0
for (const f of files) rows2 += (stmt.all(f) as any[]).length
console.log(`${String(ms(t)).padStart(6)}ms  declaredNames per-file reads (${files.size} files, ${rows2} rows)`)
