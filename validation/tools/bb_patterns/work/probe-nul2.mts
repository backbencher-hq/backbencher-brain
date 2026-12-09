process.env.BB_NO_AUTO_REFRESH="1"
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.env.HOME!+"/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readOnly: true })
const PROJ="7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE=["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types=USAGE.map(()=>"?").join(",")
// Use length() and instr() INSIDE sqlite so JS string conversion cannot hide a NUL.
const q = db.prepare(`SELECT COUNT(*) AS n FROM (SELECT r.target_external AS ext FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_external IS NOT NULL AND instr(r.target_external, char(0)) > 0 GROUP BY r.target_external)`)
console.log("distinct values containing NUL (via instr):", q.get(PROJ, ...USAGE))
const q2 = db.prepare(`SELECT COUNT(*) AS n FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_external IS NOT NULL AND instr(r.target_external, char(0)) > 0`)
console.log("rows containing NUL:", q2.get(PROJ, ...USAGE))
const ex = db.prepare(`SELECT r.target_external AS e, length(r.target_external) AS L, instr(r.target_external, char(0)) AS nulAt FROM brain_relationship r WHERE r.project_id=? AND r.target_external LIKE '%FinancialGates%' LIMIT 4`).all(PROJ)
console.log("examples:", JSON.stringify(ex))
