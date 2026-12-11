// Read-only per-statement profile of the agent projection's SQL.
// Run: BB_DATA_DIR=<corpus-root>/.bb BB_NO_AUTO_REFRESH=1 npx tsx <this>
import { Database } from "bun:sqlite"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const name = process.argv[2] ?? "QueryRouter"
const db = new Database(DB, { readonly: true })
void ROOT

const SELF = `r.id AS row_id, r.relationship_type AS relationship_type, r.confidence AS confidence,
       r.bridge_mechanism AS bridge_mechanism, r.metadata AS metadata`
const COPY = `ts.id AS self_id, ts.name AS self_name, tf.relative_path AS self_file,
       tf.language AS self_language, ts.line_start AS self_line,
       NULL AS owner_id, NULL AS owner_name, NULL AS owner_file, NULL AS owner_language, NULL AS owner_line`
const OTHER_T = `ss.id AS other_id, ss.name AS other_name, sf.relative_path AS other_file,
       sf.language AS other_language, ss.line_start AS other_line`

const statements: Array<[string, string, any[]]> = [
  ["AGENT_FACTS", `
SELECT ${SELF}, 'caller' AS direction, ${COPY}, ${OTHER_T}
FROM brain_symbol ts CROSS JOIN brain_relationship r ON r.target_symbol_id = ts.id AND r.is_cross_language = 1
CROSS JOIN brain_symbol ss ON ss.id = r.source_symbol_id
JOIN brain_file tf ON tf.id = ts.file_id JOIN brain_file sf ON sf.id = ss.file_id
WHERE ts.name = ? AND r.project_id = ?
UNION ALL
SELECT ${SELF}, 'callee' AS direction, ${COPY}, ${OTHER_T}
FROM brain_symbol ts CROSS JOIN brain_relationship r ON r.source_symbol_id = ts.id AND r.is_cross_language = 1
CROSS JOIN brain_symbol ss ON ss.id = r.target_symbol_id
JOIN brain_file tf ON tf.id = ts.file_id JOIN brain_file sf ON sf.id = ss.file_id
WHERE ts.name = ? AND r.project_id = ?
ORDER BY self_file, self_line, direction, other_file, other_line, row_id`, [name, P, name, P]],
  ["MEMBER_FACTS", `
SELECT ${SELF}, 'caller' AS direction, m.id AS self_id, m.name AS self_name, mfile.relative_path AS self_file,
       mfile.language AS self_language, m.line_start AS self_line,
       owner.id AS owner_id, owner.name AS owner_name, ofile.relative_path AS owner_file,
       ofile.language AS owner_language, owner.line_start AS owner_line, ${OTHER_T}
FROM brain_symbol owner CROSS JOIN brain_symbol m ON m.owner_symbol_id = owner.id
CROSS JOIN brain_relationship r ON r.target_symbol_id = m.id AND r.is_cross_language = 1
JOIN brain_file mfile ON mfile.id = m.file_id JOIN brain_file ofile ON ofile.id = owner.file_id
JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
WHERE owner.name = ? AND r.project_id = ? AND m.name <> owner.name
UNION ALL
SELECT ${SELF}, 'callee' AS direction, m.id AS self_id, m.name AS self_name, mfile.relative_path AS self_file,
       mfile.language AS self_language, m.line_start AS self_line,
       owner.id AS owner_id, owner.name AS owner_name, ofile.relative_path AS owner_file,
       ofile.language AS owner_language, owner.line_start AS owner_line, ${OTHER_T}
FROM brain_symbol owner CROSS JOIN brain_symbol m ON m.owner_symbol_id = owner.id
CROSS JOIN brain_relationship r ON r.source_symbol_id = m.id AND r.is_cross_language = 1
JOIN brain_file mfile ON mfile.id = m.file_id JOIN brain_file ofile ON ofile.id = owner.file_id
JOIN brain_symbol ss ON ss.id = r.target_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
WHERE owner.name = ? AND r.project_id = ? AND m.name <> owner.name
ORDER BY self_file, self_line, owner_file, owner_line, direction, other_file, other_line, row_id`, [name, P, name, P]],
  ["ALL_COPIES", `SELECT s.id AS id FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.name = ? ORDER BY f.relative_path, s.line_start, s.id LIMIT ?`, [P, name, 200]],
  ["COPY_COUNT", `SELECT COUNT(*) AS total FROM brain_symbol WHERE project_id = ? AND name = ?`, [P, name]],
  ["COPY_LANGS", `SELECT DISTINCT f.language AS language FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.name = ? AND f.language IS NOT NULL AND TRIM(f.language) <> '' ORDER BY f.language`, [P, name]],
  ["DEEPER_DESC", `WITH RECURSIVE down(id, depth) AS (
  SELECT m.id, 1 FROM brain_symbol o CROSS JOIN brain_symbol m ON m.owner_symbol_id = o.id
  WHERE o.project_id = ? AND o.name = ?
  UNION ALL SELECT m.id, down.depth + 1 FROM brain_symbol m JOIN down ON m.owner_symbol_id = down.id)
SELECT COUNT(*) AS n FROM (
  SELECT r.id FROM down CROSS JOIN brain_relationship r ON r.target_symbol_id = down.id
  WHERE r.project_id = ? AND r.is_cross_language = 1 AND down.depth >= 2
  UNION
  SELECT r.id FROM down CROSS JOIN brain_relationship r ON r.source_symbol_id = down.id
  WHERE r.project_id = ? AND r.is_cross_language = 1 AND down.depth >= 2)`, [P, name, P, P]],
  ["BOUNDARY_UNMECH", `SELECT COUNT(*) AS c FROM brain_relationship r
   JOIN brain_symbol ss ON ss.id = r.source_symbol_id
   JOIN brain_file sf ON sf.id = ss.file_id
   JOIN brain_symbol ts ON ts.id = r.target_symbol_id
   JOIN brain_file tf ON tf.id = ts.file_id
  WHERE r.project_id = ? AND (ss.name = ? OR ts.name = ?)
    AND COALESCE(r.is_cross_language, 0) = 0
    AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language`, [P, name, name]],
  ["BOUNDARY_PROJECT", `SELECT COUNT(*) AS c FROM brain_relationship r
   JOIN brain_symbol ss ON ss.id = r.source_symbol_id
   JOIN brain_file sf ON sf.id = ss.file_id
   JOIN brain_symbol ts ON ts.id = r.target_symbol_id
   JOIN brain_file tf ON tf.id = ts.file_id
  WHERE r.project_id = ? AND COALESCE(r.is_cross_language, 0) = 0
    AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language`, [P]],
  ["EXISTS", `SELECT COUNT(*) AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.name = ?`, [P, name]],
]

const out: any[] = []
for (const [label, sql, params] of statements) {
  const st = db.prepare(sql)
  // eslint-disable-next-line no-constant-condition
  const plan = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as any[]).map((r) => r.detail)
  const t0 = performance.now()
  const rows = st.all(...params) as any[]
  const ms = performance.now() - t0
  out.push({ label, ms: Math.round(ms), rows: rows.length, plan })
}
console.log(JSON.stringify(out, null, 2))
db.close()
