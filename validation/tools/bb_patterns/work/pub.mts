process.env.BB_NO_AUTO_REFRESH = "1"
const dbPath = process.argv[2]
const projectId = process.argv[3]
import Database from "better-sqlite3"
const raw = new Database(dbPath, { readonly: true, fileMustExist: true })
const t0 = performance.now()
const row = raw.prepare(
  `SELECT COUNT(*) AS totalFiles,
     COALESCE(SUM(CASE WHEN f.has_syntax_errors = 1 THEN 1 ELSE 0 END), 0) AS syntaxErrorFiles,
     COALESCE(SUM(CASE WHEN f.has_syntax_errors = 0 AND (COALESCE(f.line_count, 0) > 0
       AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id = f.id AND COALESCE(s.line_end, 0) > f.line_count)) THEN 1 ELSE 0 END), 0) AS extentsOnly,
     COALESCE(SUM(CASE WHEN f.has_syntax_errors = 1 OR (COALESCE(f.line_count, 0) > 0
       AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id = f.id AND COALESCE(s.line_end, 0) > f.line_count)) THEN 1 ELSE 0 END), 0) AS incompleteFiles
   FROM brain_file f WHERE f.project_id = ?`).get(projectId)
console.log("one-pass:", (performance.now()-t0).toFixed(0), "ms", JSON.stringify(row))
// what the OLD four statements produced, for equality
const a = raw.prepare(`SELECT COUNT(*) c FROM brain_file WHERE project_id=?`).get(projectId) as any
const b = raw.prepare(`SELECT COUNT(*) c FROM brain_file WHERE project_id=? AND has_syntax_errors=1`).get(projectId) as any
const c = raw.prepare(`SELECT COUNT(*) c FROM brain_file f WHERE f.project_id=? AND COALESCE(f.line_count,0)>0 AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id=f.id AND COALESCE(s.line_end,0)>f.line_count)`).get(projectId) as any
const d = raw.prepare(`SELECT COUNT(*) c FROM brain_file f WHERE f.project_id=? AND (f.has_syntax_errors=1 OR (COALESCE(f.line_count,0)>0 AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id=f.id AND COALESCE(s.line_end,0)>f.line_count)))`).get(projectId) as any
console.log("old:", JSON.stringify({ totalFiles: a.c, syntaxErrorFiles: b.c, extentsBeyondLineCount: c.c, incompleteFiles: d.c }))
