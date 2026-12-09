// Why is `OrderColors` (declared lib/theme/theme_colors.dart:150, used at
// lib/theme/app_theme.dart:92 as `OrderColors.placed`) reported as an orphan?
// Is the edge absent, or PRESENT AND REFUSED by the evidence gate?
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
for (const name of ["OrderColors","CleanColors","PcSnackBar","_ShimmerFill","PhoneNumberHelper"]) {
  console.log(`=== ${name} ===`)
  const decls = db.prepare(`SELECT s.id, s.name, s.symbol_type, f.relative_path, s.line_start FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.name=?`).all(PROJ,name) as any[]
  for (const d of decls) console.log(`  decl ${d.symbol_type} ${d.relative_path}:${d.line_start}  id=${d.id}`)
  const ids = decls.map((d:any)=>d.id)
  if (!ids.length) { console.log("  (no declaration)"); continue }
  const ph = ids.map(()=>"?").join(",")
  const rows = db.prepare(`SELECT r.relationship_type rt, r.target_symbol_id tgt, r.target_external ext, r.confidence c, COALESCE(r.evidence_class,'') ec, r.source_symbol_id src, s.name sname
    FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id=r.source_symbol_id
    WHERE r.project_id=? AND (r.target_symbol_id IN (${ph}) OR r.target_external LIKE ?) LIMIT 12`).all(PROJ,...ids,name) as any[]
  console.log(`  relationship rows naming it: ${rows.length}`)
  for (const r of rows) console.log(`    ${r.rt.padEnd(10)} tgt=${r.tgt?"SET":"NULL"} c=${r.c} ec=${r.ec||"-"} src=${r.sname||"-"} ext=${String(r.ext||"").slice(0,28)}`)
  // Is there a stored symbol for the USE site? count mentions via qualified_calls
  const qc = db.prepare(`SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND qualified_calls LIKE ?`).get(PROJ,`%${name}%`) as any
  console.log(`  symbols whose qualified_calls mention it: ${qc.n}`)
}
