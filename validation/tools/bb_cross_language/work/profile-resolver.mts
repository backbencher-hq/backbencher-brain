import { Database } from "bun:sqlite"
const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(DB, { readonly: true })
const t = (label: string, sql: string, params: any[]) => {
  const st = db.prepare(sql)
  const plan = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as any[]).map((r) => r.detail).join(" | ")
  const t0 = performance.now(); const rows = st.all(...params) as any[]
  return { label, ms: Math.round(performance.now() - t0), n: rows.length, sample: rows.slice(0, 3).map((r) => r.name), plan }
}
const out = [
  t("exact", `SELECT s.id, s.name FROM brain_symbol s WHERE s.project_id=? AND s.name=? LIMIT 5`, [P, "processPayment"]),
  t("case-folded", `SELECT s.id, s.name FROM brain_symbol s WHERE s.project_id=? AND s.name=? COLLATE NOCASE LIMIT 5`, [P, "processpayment"]),
  t("qualified", `SELECT s.id, s.name, s.qualified_name FROM brain_symbol s WHERE s.project_id=? AND s.qualified_name=? LIMIT 5`, [P, "firestore.indexes.indexes[0]"]),
  t("qualified-suffix", `SELECT s.id, s.name, s.qualified_name FROM brain_symbol s WHERE s.project_id=? AND (s.qualified_name=? OR s.qualified_name LIKE ? ESCAPE '\\') LIMIT 5`, [P, "indexes[0]", "%.indexes[0]"]),
  t("owner+member", `SELECT m.id, m.name FROM brain_symbol o CROSS JOIN brain_symbol m ON m.owner_symbol_id=o.id WHERE o.project_id=? AND o.name=? AND m.name=? LIMIT 5`, [P, "QueryRouter", "getX"]),
  t("containment", `SELECT s.id, s.name FROM brain_symbol s WHERE s.project_id=? AND s.name LIKE ? ESCAPE '\\' ORDER BY s.gravity_score DESC, s.id ASC LIMIT 5`, [P, "%processPayment%"]),
]
console.log(JSON.stringify(out, null, 2))
db.close()
