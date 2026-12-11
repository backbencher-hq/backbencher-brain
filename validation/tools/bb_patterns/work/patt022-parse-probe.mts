// PATT-022: cost of partialParseFacts — a correlated EXISTS over brain_symbol per file.
import Database from "better-sqlite3"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(`<corpus-root>/.bb/projects/${projectId}/brain.db`, { readonly: true })
const SQL = `SELECT f.relative_path AS rel, f.has_syntax_errors AS syntaxErrors,
  (COALESCE(f.line_count,0) > 0 AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id = f.id AND COALESCE(s.line_end,0) > f.line_count)) AS extentsOver
  FROM brain_file f WHERE f.project_id = ?
  AND (f.has_syntax_errors = 1 OR (COALESCE(f.line_count,0) > 0 AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id=f.id AND COALESCE(s.line_end,0) > f.line_count)))`
for (let r = 0; r < 3; r++) {
  const s = performance.now(); const rows = db.prepare(SQL).all(projectId)
  console.log(`round ${r}: partialParseFacts ${(performance.now()-s).toFixed(0)} ms rows=${rows.length}`)
}
console.log("\nPLAN:")
for (const p of db.prepare(`EXPLAIN QUERY PLAN ${SQL}`).all(projectId) as any[]) console.log("  ", p.detail)
