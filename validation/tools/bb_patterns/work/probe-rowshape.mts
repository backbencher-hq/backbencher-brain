// Show the actual rows that name OrderColors from app_theme.dart, and why the store left
// target_symbol_id NULL although the name is declared exactly once in the project.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USE="lib/theme/app_theme.dart"
for (const name of ["OrderColors","CleanColors"]) {
  console.log(`=== ${name} rows from ${USE} ===`)
  const rows = db.prepare(`SELECT r.relationship_type rt, r.target_external ext, r.target_symbol_id tgt,
      r.confidence c, COALESCE(r.evidence_class,'') ec, s.name sname, s.symbol_type stype,
      json_extract(r.metadata,'$.localBinding') lb, json_extract(r.metadata,'$.isLocalRead') ilr,
      json_extract(r.metadata,'$.receiverMemberOutsideRun') rmo
    FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
    WHERE r.project_id=? AND f.relative_path=? AND r.target_external LIKE ?`).all(PROJ,USE,`%${name}%`) as any[]
  for (const r of rows) console.log(`  ${r.rt.padEnd(9)} ext=${JSON.stringify(r.ext).slice(0,42)} tgt=${r.tgt?"SET":"NULL"} c=${r.c} ec=${r.ec||"-"} src=${r.sname}(${r.stype}) lb=${r.lb} localRead=${r.ilr} rmo=${r.rmo}`)
  const declCount = db.prepare(`SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND name=?`).get(PROJ,name) as any
  console.log(`  declarations named ${name} project-wide: ${declCount.n}`)
  const qn = db.prepare(`SELECT s.qualified_name q, s.symbol_type t FROM brain_symbol s WHERE s.project_id=? AND s.name=? LIMIT 3`).all(PROJ,name) as any[]
  console.log(`  qualified_name(s): ${JSON.stringify(qn)}`)
  console.log()
}
