// Which segment of `<callable>\0<binding>` is the USED name?
// A segment is a USED name only when it is NOT the row's own source symbol.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const rows = db.prepare(
  `SELECT r.source_symbol_id AS src, r.target_external AS ext, r.confidence AS c, r.evidence_class AS ec,
          s.name AS sname
   FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
   WHERE r.project_id=? AND r.relationship_type IN (${types})
     AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0
     AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred'`
).all(PROJ, ...USAGE) as any[]
let firstEqualsSource = 0, lastEqualsSource = 0, total = 0
for (const r of rows) {
  total++
  const parts = r.ext.split("\u0000")
  const first = parts[0], last = parts[parts.length - 1]
  if (r.sname && first === r.sname) firstEqualsSource++
  if (r.sname && last === r.sname) lastEqualsSource++
}
console.log("compound clean rows:", total)
console.log("FIRST segment == the row's source symbol name:", firstEqualsSource, `(${(firstEqualsSource/total*100).toFixed(1)}%)`)
console.log("LAST  segment == the row's source symbol name:", lastEqualsSource, `(${(lastEqualsSource/total*100).toFixed(1)}%)`)
console.log()
console.log("=> the FIRST segment is the enclosing CALLABLE (the row's own source) in the")
console.log("   overwhelming majority; the LAST segment is the BINDING that is read.")
