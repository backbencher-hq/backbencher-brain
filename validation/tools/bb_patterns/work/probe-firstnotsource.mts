// REFINEMENT: when the FIRST segment is NOT the row's own source, is it a REFERENCE?
// If every such row still names a scope/owner rather than a consumed declaration, the
// first segment carries no consumer information in ANY compound shape.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const rows = db.prepare(
  `SELECT r.target_external AS ext, r.relationship_type AS rt, s.name AS sname, s.symbol_type AS stype
   FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
   WHERE r.project_id=? AND r.relationship_type IN (${types})
     AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0
     AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred'`
).all(PROJ, ...USAGE) as any[]
const diff: any[] = []
for (const r of rows) {
  const parts = String(r.ext).split("\u0000")
  if (parts[0] !== r.sname) diff.push({ ...r, first: parts[0], last: parts[parts.length-1] })
}
console.log("compound rows where FIRST != row's own source:", diff.length, `of ${rows.length}`)
const byRt: Record<string, number> = {}
const bySrcType: Record<string, number> = {}
for (const d of diff) { byRt[d.rt]=(byRt[d.rt]||0)+1; bySrcType[String(d.stype)]=(bySrcType[String(d.stype)]||0)+1 }
console.log("by relationship type:", JSON.stringify(byRt))
console.log("by source symbol type:", JSON.stringify(bySrcType))
console.log("\nsamples (first <NUL> last):")
for (const d of diff.slice(0,25)) console.log(" ", d.rt.padEnd(9), "src="+String(d.sname||"(file-level)").padEnd(28), String(d.ext).replace(/\u0000/g," <NUL> ").slice(0,80))
