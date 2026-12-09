// DOES THE MEMBER-FOLD DEFECT EXIST? Of the orphaned_class candidates, how many have a
// MEMBER whose incoming usage edge originates in a DIFFERENT file? Those are classes the
// repository really uses, reported as orphans because the edge lands on the member.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync, writeFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(()=>"?").join(",")
const census = JSON.parse(readFileSync("validation/tools/bb_patterns/work/census-corrected.json","utf8")).findings
const classes = census.filter((f:any)=>f.rule==="orphaned_class")
const sym = db.prepare(`SELECT s.id, f.relative_path fpath FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.name=?`)
const contains = db.prepare(`SELECT r.target_symbol_id tgt FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type='contains' AND r.source_symbol_id=?`)
const extUse = db.prepare(`SELECT COUNT(*) n FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
  WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_symbol_id=? AND f.relative_path <> ?`)
let external=0, internal=0, noMemberUse=0, unresolved=0
const samples: any[]=[]
for (const c of classes) {
  const d = sym.get(PROJ,c.symbol) as any
  if (!d) { unresolved++; continue }
  let extForThis=0, intForThis=0
  for (const m of contains.all(PROJ,d.id) as any[]) {
    const e = (extUse.get(PROJ, ...USAGE, m.tgt, d.fpath) as any).n
    if (e>0) extForThis+=e; else intForThis++
  }
  if (extForThis>0) { external++; if (samples.length<12) samples.push({symbol:c.symbol,file:c.file,extEdges:extForThis}) }
  else if (intForThis>0) internal++
  else noMemberUse++
}
console.log(`orphaned_class candidates: ${classes.length}`)
console.log(`  used from ANOTHER file via a MEMBER (over-report) : ${external}`)
console.log(`  member use is same-file only (genuinely dead)     : ${internal}`)
console.log(`  no member usage at all (genuinely dead)           : ${noMemberUse}`)
console.log(`  class row not resolvable                          : ${unresolved}`)
writeFileSync("validation/tools/bb_patterns/work/memberfold.json", JSON.stringify({total:classes.length, external, internal, noMemberUse, unresolved, samples},null,1))
for (const s of samples) console.log("   ", s.symbol, `ext=${s.extEdges}`, s.file)
