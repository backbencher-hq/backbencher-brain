process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
console.log("=== every row whose target_external contains _checkFinancialGates ===")
const rows = db.prepare(`SELECT r.relationship_type rt, r.source_symbol_id src, r.target_symbol_id tgt, r.target_external ext, r.confidence c, r.evidence_class ec, s.name sname, tf.relative_path tfile, ts.line_start sls, s.line_start srcLine
  FROM brain_relationship r
  LEFT JOIN brain_symbol s ON s.id=r.source_symbol_id
  LEFT JOIN brain_file tf ON tf.id=s.file_id
  LEFT JOIN brain_symbol ts ON ts.id=r.source_symbol_id
  WHERE r.project_id=? AND r.target_external LIKE '%_checkFinancialGates%'`).all(PROJ) as any[]
for (const r of rows) {
  console.log(r.rt.padEnd(9), "ext="+JSON.stringify(r.ext), "c="+r.c, "ec="+r.ec, "| srcSym="+(r.sname||"-")+"@"+(r.srcLine||"-"), "| tgtId="+(r.tgt?"SET":"NULL"))
}
console.log()
console.log("=== what encloses line 642 of business_deletion_service.js ===")
const encl = db.prepare(`SELECT s.name, s.line_start, s.line_end FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND f.relative_path=? AND s.symbol_type='function' AND s.line_start <= 642 AND (s.line_end >= 642 OR s.line_end IS NULL)`).all(PROJ, "functions/services/business_deletion_service.js") as any[]
console.log(encl)
