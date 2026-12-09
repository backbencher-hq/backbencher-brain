process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
for (const name of ["calculateTotalCents","parsePhoneNumber","fromFlags","checkCapabilities"]) {
  const rows = db.prepare(`SELECT relationship_type rt, source_symbol_id src, target_external ext, confidence c, evidence_class ec FROM brain_relationship WHERE project_id=? AND target_external LIKE ? AND instr(target_external, char(0))>0`).all(PROJ, "%"+name) as any[]
  console.log("\n===", name, "compound rows:", rows.length)
  for (const r of rows.slice(0,4)) {
    const src = r.src ? r.src.split(":").slice(-2).join(":") : "NULL"
    console.log("  ", r.rt, "src="+src, "ext="+JSON.stringify(r.ext), "c="+r.c, r.ec)
  }
}
