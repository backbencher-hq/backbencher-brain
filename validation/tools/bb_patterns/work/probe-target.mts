// WHERE do `OrderColors.placed` rows actually point?
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const rows = db.prepare(`SELECT r.target_symbol_id tgt, r.target_external ext, t.id tid, t.name tname, t.symbol_type ttype, tf.relative_path tfile, t.line_start tline
  FROM brain_relationship r LEFT JOIN brain_symbol t ON t.id=r.target_symbol_id LEFT JOIN brain_file tf ON tf.id=t.file_id
  WHERE r.project_id=? AND r.target_external LIKE 'OrderColors%'`).all(PROJ) as any[]
console.log("rows naming OrderColors.*:", rows.length)
const seen=new Set()
for (const r of rows) {
  const k=r.tgt||"NULL"
  if (seen.has(k)) continue; seen.add(k)
  console.log(`  ext=${(r.ext||"").padEnd(24)} -> tgt=${r.tname??"(unresolved)"} (${r.ttype??"-"}) @ ${r.tfile??"-"}:${r.tline??"-"}`)
}
console.log()
console.log("=> if tgt is NULL the store FAILED to bind `OrderColors` although it is declared once.")
