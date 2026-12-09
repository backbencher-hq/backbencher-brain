// THE PRECISION ROOT CAUSE. An edge for `OrderColors.placed` targets the PROPERTY
// `placed`, not the owning CLASS `OrderColors`. bb_graph folds member edges onto the
// owner (owner-cascade); orphan detection does NOT, so a class whose only consumers
// touch its static members looks unreferenced.
// Measure: of the orphaned_class candidates, how many have incoming edges to a MEMBER?
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync, writeFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(()=>"?").join(",")
const census = JSON.parse(readFileSync("validation/tools/bb_patterns/work/census-corrected.json","utf8")).findings
const classes = census.filter((f:any)=>f.rule==="orphaned_class")
console.log("orphaned_class candidates:", classes.length)

// member name -> owning class, from the class's contains edges
const memberToOwner = new Map<string, Set<string>>()
const rel = db.prepare(`SELECT r.source_symbol_id src, r.target_symbol_id tgt FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type='contains'`).all(PROJ) as any[]
for (const r of rel) { if (!memberToOwner.has(r.tgt)) memberToOwner.set(r.tgt,new Set()); memberToOwner.get(r.tgt)!.add(r.src) }

const incoming = db.prepare(`SELECT r.target_symbol_id tgt, COUNT(*) n FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type IN (${types}) GROUP BY r.target_symbol_id`).all(PROJ,...USAGE) as any[]
const inCount = new Map<string, number>(incoming.map((r:any)=>[r.tgt, r.n]))

let viaMember=0, noEvidenceAtAll=0, samples: any[]=[]
for (const c of classes) {
  const d = db.prepare(`SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.name=? AND f.relative_path=?`).get(PROJ,c.symbol,c.file) as any
  if (!d) { noEvidenceAtAll++; continue }
  // any member of this class with incoming usage edges?
  const members = (db.prepare(`SELECT r.target_symbol_id tgt FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type='contains' AND r.source_symbol_id=?`).all(PROJ,d.id) as any[]).map((x:any)=>x.tgt)
  const memberHits = members.filter((m:string)=>(inCount.get(m)??0)>0)
  if (memberHits.length) { viaMember++; if (samples.length<10) samples.push({symbol:c.symbol,file:c.file,members:members.length,usedMembers:memberHits.length}) }
  else noEvidenceAtAll++
}
console.log(`  class has NO symbol row matched          : ${noEvidenceAtAll}`)
console.log(`  class unreferenced but ITS MEMBERS are used : ${viaMember}  <-- the over-report class`)
writeFileSync("validation/tools/bb_patterns/work/memberfold.json", JSON.stringify({total:classes.length, viaMember, noEvidenceAtAll, samples},null,1))
for (const s of samples) console.log("   ", s.symbol, `(${s.usedMembers}/${s.members} members used)`, s.file)
