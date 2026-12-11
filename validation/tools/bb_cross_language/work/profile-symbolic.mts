import { Database } from "bun:sqlite"
const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(DB, { readonly: true })
const FAM = (c: string) => `CASE lower(${c}) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(${c}) END`
// OUTER JOIN alternative so the planner drives from the copy name.
const SQL = `
SELECT COUNT(*) AS c FROM brain_symbol s
  CROSS JOIN brain_relationship r ON r.source_symbol_id = s.id
  LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  JOIN brain_file sf ON sf.id = s.file_id
  LEFT JOIN brain_file tf ON tf.id = ts.file_id
 WHERE s.name = ? AND r.project_id = ?
   AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND ${FAM("sf.language")} <> ${FAM("tf.language")}
   AND r.is_cross_language = 0`
const SQL2 = SQL.replace("r.source_symbol_id = s.id", "r.target_symbol_id = s.id")
  .replace("LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id", "LEFT JOIN brain_symbol ts ON ts.id = r.source_symbol_id")
  .replace("JOIN brain_file sf ON sf.id = s.file_id", "JOIN brain_file sf ON sf.id = ts.file_id")
  .replace("LEFT JOIN brain_file tf ON tf.id = ts.file_id", "LEFT JOIN brain_file tf ON tf.id = s.file_id")
const t = (label: string, sql: string, name: string) => {
  const st = db.prepare(sql)
  const plan = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(name, P) as any[]).map((r) => r.detail).join(" | ")
  const t0 = performance.now(); const v = (st.get(name, P) as any).c
  return { label, name, ms: Math.round(performance.now() - t0), value: v, plan }
}
console.log(JSON.stringify([t("src arm", SQL, "AnalyticsDashboard"), t("tgt arm", SQL2, "AnalyticsDashboard"), t("src arm", SQL, "QueryRouter")], null, 2))
db.close()
