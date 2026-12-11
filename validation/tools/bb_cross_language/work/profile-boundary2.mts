import { Database } from "bun:sqlite"
const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(DB, { readonly: true })
const t = (label: string, sql: string, params: any[]) => {
  const st = db.prepare(sql)
  const plan = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as any[]).map((r) => r.detail).join(" | ")
  const t0 = performance.now()
  const v = (st.get(...params) as any)
  return { label, ms: Math.round(performance.now() - t0), value: Object.values(v ?? {})[0], plan }
}
const out: any[] = []
out.push(t("eq0 + covering idx", `
SELECT COUNT(*) AS c FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file sf ON sf.id = ss.file_id
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  JOIN brain_file tf ON tf.id = ts.file_id
 WHERE r.project_id = ? AND r.is_cross_language = 0
   AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language`, [P]))
out.push(t("family-normalised, sf.first", `
SELECT COUNT(*) AS c FROM brain_file sf CROSS JOIN brain_symbol ss ON ss.file_id = sf.id
  CROSS JOIN brain_relationship r ON r.source_symbol_id = ss.id AND r.is_cross_language = 0
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  JOIN brain_file tf ON tf.id = ts.file_id
 WHERE r.project_id = ? AND sf.language IS NOT NULL AND tf.language IS NOT NULL
   AND sf.language <> tf.language`, [P]))
console.log(JSON.stringify(out, null, 2))
db.close()
