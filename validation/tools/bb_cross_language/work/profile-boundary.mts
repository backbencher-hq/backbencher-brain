// Read-only benchmark of the boundary-population formulations.
import { Database } from "bun:sqlite"
const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const name = process.argv[2] ?? "QueryRouter"
const db = new Database(DB, { readonly: true })

const q = (label: string, sql: string, params: any[]) => {
  const t0 = performance.now()
  let n: any
  try { n = (db.prepare(sql).get(...params) as any)?.c } catch (e: any) { n = `ERR ${e.message}` }
  return { label, ms: Math.round(performance.now() - t0), value: n }
}

const out: any[] = []
// A. current shape (project-wide) — known ~60 s, run last if at all.
// B. language map CTE, project-wide
out.push(q("B langmap CTE project", `
WITH lang AS (SELECT s.id AS sid, f.language AS lang FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
              WHERE s.project_id = ? AND f.language IS NOT NULL AND f.language <> '')
SELECT COUNT(*) AS c FROM brain_relationship r
  JOIN lang a ON a.sid = r.source_symbol_id
  JOIN lang b ON b.sid = r.target_symbol_id
 WHERE r.project_id = ? AND COALESCE(r.is_cross_language,0) = 0 AND a.lang <> b.lang`, [P, P]))

// C. per-symbol driven from the name (two index seeks), no project-wide
out.push(q("C per-symbol indexed caller", `
SELECT COUNT(*) AS c FROM brain_symbol s
  CROSS JOIN brain_relationship r ON r.source_symbol_id = s.id AND r.is_cross_language = 0
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  JOIN brain_file tf ON tf.id = ts.file_id
  JOIN brain_file sf ON sf.id = s.file_id
 WHERE s.name = ? AND r.project_id = ?
   AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language`, [name, P]))
out.push(q("C2 per-symbol indexed callee", `
SELECT COUNT(*) AS c FROM brain_symbol s
  CROSS JOIN brain_relationship r ON r.target_symbol_id = s.id AND r.is_cross_language = 0
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file sf ON sf.id = ss.file_id
  JOIN brain_file tf ON tf.id = s.file_id
 WHERE s.name = ? AND r.project_id = ?
   AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language`, [name, P]))
console.log(JSON.stringify(out, null, 2))
db.close()
