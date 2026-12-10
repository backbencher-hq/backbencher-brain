import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync("<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readOnly: true })
const pid = "7baab08fedaf7aa67a927f3908243a282e890c15"
const q = (sql: string, ...a: any[]) => db.prepare(sql).all(...a) as any[]
console.log("== file census by language ==")
for (const r of q("SELECT language l, COUNT(*) c FROM brain_file WHERE project_id=? GROUP BY language ORDER BY c DESC", pid)) {
  console.log(String(r.l).padEnd(14), r.c)
}
console.log("\n== god-class candidates: language x symbol_type ==")
for (const r of q(
  `SELECT f.language l, s.symbol_type t, COUNT(*) c FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
   WHERE s.project_id=? AND s.symbol_type IN ('class','interface','struct','trait','enum')
   GROUP BY f.language, s.symbol_type ORDER BY c DESC LIMIT 12`, pid)) {
  console.log(String(r.l).padEnd(12), String(r.t).padEnd(10), r.c)
}
console.log("\n== complexity>=15 candidates: language ==")
for (const r of q(
  `SELECT f.language l, COUNT(*) c FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
   WHERE s.project_id=? AND s.complexity IS NOT NULL AND s.complexity>=15
   GROUP BY f.language ORDER BY c DESC LIMIT 12`, pid)) {
  console.log(String(r.l).padEnd(12), r.c)
}
