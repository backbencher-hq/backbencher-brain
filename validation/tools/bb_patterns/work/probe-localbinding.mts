// THE DECISIVE PROBE, third arm: metadata.localBinding is the analyzer's OWN proof that
// the row names a local/parameter, i.e. it CANNOT name a project declaration
// (parallel-indexer.ts:5115 states this in those words). So a compound row's BINDING end
// is a binding, not a reference to a declaration — which is the rule BINDING_SEP exists for.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const q = (extra: string) => db.prepare(
  `SELECT COUNT(*) AS n, COUNT(DISTINCT r.target_external) AS d FROM brain_relationship r
   WHERE r.project_id=? AND r.relationship_type IN (${types})
     AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0
     AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred' ${extra}`
).get(PROJ, ...USAGE) as any
const all = q("")
const lb1 = q(`AND json_extract(r.metadata,'$.localBinding') = 1`)
const lbNull = q(`AND json_extract(r.metadata,'$.localBinding') IS NULL`)
const notLb = q(`AND COALESCE(json_extract(r.metadata,'$.localBinding'),0) <> 1`)
const isLocalRead = q(`AND json_extract(r.metadata,'$.isLocalRead') = 1`)
console.log("compound CLEAN rows, all                              :", all.n, `(${all.d} distinct ext)`)
console.log("  metadata.localBinding = 1 (analyzer PROVED local)   :", lb1.n, `(${lb1.d} distinct)`)
console.log("  metadata.localBinding IS NULL                       :", lbNull.n, `(${lbNull.d} distinct)`)
console.log("  metadata.isLocalRead = 1                            :", isLocalRead.n)
console.log()
console.log("=> if localBinding is ~all of it, then EVERY compound row is a proven local")
console.log("   read and NO segment of it can clear a declaration.")
