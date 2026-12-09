// Audit the owner cascade with the IMPLEMENTATION'S OWN semantics: a class is cleared
// only when a member is used by a symbol OUTSIDE the owner family. "Same file" is the
// wrong test — _WorkProfileView is used by WorkProfileScreen.build in its own file, and
// that IS a real consumer. Check owner-family attribution, then verify by source.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync, writeFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(()=>"?").join(",")
const base = JSON.parse(readFileSync("validation/tools/bb_patterns/work/census-corrected.json","utf8")).findings
const casc = new Set(JSON.parse(readFileSync("validation/tools/bb_patterns/work/census-ownercascade2.json","utf8")).findings.map((f:any)=>`${f.file}:${f.line}:${f.symbol}`))
const removed = base.filter((f:any)=>f.rule==="orphaned_class" && !casc.has(`${f.file}:${f.line}:${f.symbol}`))
const contains = db.prepare(`SELECT r.source_symbol_id o, r.target_symbol_id m FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type='contains'`).all(PROJ) as any[]
const memberOwner = new Map<string,string>()
for (const r of contains) memberOwner.set(r.m, r.o)
const attribute = (id:string) => memberOwner.get(id) ?? id
const sym = db.prepare(`SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.name=? AND f.relative_path=?`)
const kids = db.prepare(`SELECT r.target_symbol_id t FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type='contains' AND r.source_symbol_id=?`)
const users = db.prepare(`SELECT r.source_symbol_id s FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_symbol_id=? AND r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id`)
let genuine=0, selfOnly=0
const selfish: any[]=[]
for (const c of removed) {
  const d = sym.get(PROJ,c.symbol,c.file) as any
  if (!d) continue
  let hasOutside=false, sawAny=false
  for (const k of kids.all(PROJ,d.id) as any[]) {
    for (const u of users.all(PROJ,...USAGE,k.t) as any[]) {
      sawAny=true
      if (attribute(u.s) !== d.id) { hasOutside=true; break }
    }
    if (hasOutside) break
  }
  if (hasOutside) genuine++
  else if (sawAny) { selfOnly++; if (selfish.length<10) selfish.push(c.symbol+" @ "+c.file) }
  else selfOnly++
}
console.log(`cascade removed: ${removed.length}`)
console.log(`  cleared by a consumer OUTSIDE the owner family (CORRECT) : ${genuine}`)
console.log(`  cleared only by the class consuming itself (OVER-CLEAR)   : ${selfOnly}`)
writeFileSync("validation/tools/bb_patterns/work/cascade-audit2.json", JSON.stringify({removed:removed.length,genuine,selfOnly,selfish},null,1))
for (const s of selfish) console.log("   over-clear:", s)
