// Time every phase of the bb_patterns read path on a real index.
process.env.BB_NO_AUTO_REFRESH = "1"
const dbPath = process.argv[2]
const projectId = process.argv[3]
import Database from "better-sqlite3"
const t = (label: string, t0: number) => console.log(((performance.now()-t0)/1000).toFixed(2).padStart(7), "s ", label)

let t0 = performance.now()
const raw = new Database(dbPath, { readonly: true, fileMustExist: true })
t("open", t0)

t0 = performance.now()
const totalRow = raw.prepare(`SELECT COUNT(*) AS c FROM brain_file WHERE project_id = ?`).get(projectId)
t("parseCompleteness: total", t0)
t0 = performance.now()
const syntaxRow = raw.prepare(`SELECT COUNT(*) AS c FROM brain_file WHERE project_id = ? AND has_syntax_errors = 1`).get(projectId)
t("parseCompleteness: syntax", t0)
t0 = performance.now()
const extentsRow = raw.prepare(`SELECT COUNT(*) AS c FROM brain_file f WHERE f.project_id = ? AND COALESCE(f.line_count, 0) > 0 AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id = f.id AND COALESCE(s.line_end, 0) > f.line_count)`).get(projectId)
t("parseCompleteness: extents EXISTS", t0)
t0 = performance.now()
const unionRow = raw.prepare(`SELECT COUNT(*) AS c FROM brain_file f WHERE f.project_id = ? AND (f.has_syntax_errors = 1 OR (COALESCE(f.line_count, 0) > 0 AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id = f.id AND COALESCE(s.line_end, 0) > f.line_count)))`).get(projectId)
t("parseCompleteness: union EXISTS", t0)

t0 = performance.now()
const rows = raw.prepare(`SELECT f.relative_path AS rel FROM brain_file f WHERE f.project_id = ? AND (f.has_syntax_errors = 1 OR (COALESCE(f.line_count, 0) > 0 AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id = f.id AND COALESCE(s.line_end, 0) > f.line_count)))`).all(projectId)
t(`partialParseFiles (${rows.length} rows)`, t0)

t0 = performance.now()
const bound = raw.prepare(`SELECT COUNT(*) AS bound FROM brain_relationship WHERE project_id = ? AND relationship_type = 'imports' AND target_symbol_id IS NOT NULL`).get(projectId)
t("storeBoundImports", t0)
