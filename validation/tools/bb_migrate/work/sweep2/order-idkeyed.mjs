// IDENTITY-KEYED: only store edges whose BOTH endpoints are symbolIds of the plans.
// The name-keyed version matched `Message`/`Name` symbols anywhere in the project, so it
// counted edges among components the request never named. This is the honest set.
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"
const db=new Database(process.env.DB,{readonly:true})
const P="4c7590f1cba319aac298a50453c0ec440f2dc857"
const a=JSON.parse(readFileSync(process.argv[2],"utf8"))
const idToName=new Map(a.plans.map(p=>[p.symbolId,p.componentName]))
const ids=[...idToName.keys()]
const pos=new Map(a.dependencyOrder.map((n,i)=>[n,i]))
let rows=[]
const CH=300
for(let i=0;i<ids.length;i+=CH){
  const s=ids.slice(i,i+CH)
  rows.push(...db.prepare(`SELECT source_symbol_id src,target_symbol_id tgt,relationship_type k FROM brain_relationship WHERE project_id=? AND source_symbol_id IN (${s.map(()=>"?").join(",")}) AND target_symbol_id IN (${s.map(()=>"?").join(",")})`).all(P,...s,...s))
}
const real=rows.filter(r=>r.src&&r.tgt&&r.src!==r.tgt)
const emitted=new Set(a.dependencyGraph.edges.map(e=>`${e.dependent}|${e.dependency}|${e.relationshipType}`))
let missing=[],viol=[]
for(const r of real){
  const dn=idToName.get(r.src), dtn=idToName.get(r.tgt)
  if(dn===dtn) continue
  const key=`${dn}|${dtn}|${r.k}`
  if(!emitted.has(key)) missing.push(key)
  if(pos.has(dn)&&pos.has(dtn)&&pos.get(dn)<pos.get(dtn)) viol.push({key,posDep:pos.get(dn),posDependency:pos.get(dtn)})
}
console.log(JSON.stringify({
  plans:ids.length,
  identityEdgesAmongPlanned:real.length,
  missingFromToolGraph:missing.length,
  missingSample:missing.slice(0,5),
  orderViolationsAgainstStore:viol.length,
  violationSample:viol.slice(0,6),
},null,1))
db.close()
