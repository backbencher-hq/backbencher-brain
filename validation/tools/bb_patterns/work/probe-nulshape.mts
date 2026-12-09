process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const rows = db.prepare(
  `SELECT DISTINCT r.target_external AS ext FROM brain_relationship r ` +
  `WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_external IS NOT NULL ` +
  `AND instr(r.target_external, char(0)) > 0 LIMIT 25`
).all(PROJ, ...USAGE) as Array<{ ext: string }>
for (const r of rows) console.log(JSON.stringify(r.ext), "-> segments:", JSON.stringify(r.ext.split("\u0000")))
const cnt = db.prepare(`SELECT COUNT(*) n FROM (SELECT DISTINCT r.target_external e FROM brain_relationship r WHERE r.project_id=? AND instr(r.target_external, char(0))>0)`).get(PROJ) as any
console.log("distinct NUL-bearing values:", cnt.n)
