process.env.BB_NO_AUTO_REFRESH="1"
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.env.HOME!+"/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readOnly: true })
const PROJ="7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE=["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types=USAGE.map(()=>"?").join(",")
const rows = db.prepare(`SELECT r.target_external AS ext, COUNT(*) c FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_external IS NOT NULL GROUP BY r.target_external`).all(PROJ, ...USAGE) as any[]
let withNul=0, withoutNul=0, rowsNul=0, rowsPlain=0
for (const r of rows) { if (r.ext.includes("\u0000")) { withNul++; rowsNul+=r.c } else { withoutNul++; rowsPlain+=r.c } }
console.log("distinct target_external values: withNUL="+withNul+" plain="+withoutNul)
console.log("relationship rows: withNUL="+rowsNul+" plain="+rowsPlain)
console.log("share of DISTINCT values containing NUL:", (withNul/rows.length*100).toFixed(1)+"%")
const sample = rows.filter((r:any)=>r.ext.includes("\u0000")).slice(0,6).map((r:any)=>JSON.stringify(r.ext)+" x"+r.c)
console.log(sample.join("\n"))
