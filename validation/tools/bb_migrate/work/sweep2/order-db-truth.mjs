// ADVERSARIAL: verify the emitted order against the STORE, not against the tool's own
// edge list. If the tool derived edges that omit a real dependency, its self-consistent
// "0 violations" would be vacuous. Here the edge set comes from brain_relationship and
// the placement from the ANSWER.
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"
const db=new Database(process.env.DB,{readonly:true})
const P="4c7590f1cba319aac298a50453c0ec440f2dc857"
const answer=JSON.parse(readFileSync(process.argv[2],"utf8"))
const order=answer.dependencyOrder
const pos=new Map(order.map((n,i)=>[n,i]))
const nameOf=(id)=>answer.plans.find(p=>p.symbolId===id)?.componentName
const ids=answer.plans.map(p=>p.symbolId)
const CH=300; let rows=[]
for(let i=0;i<ids.length;i+=CH){
  const s=ids.slice(i,i+CH)
  rows.push(...db.prepare(`SELECT source_symbol_id src,target_symbol_id tgt,relationship_type k FROM brain_relationship WHERE project_id=? AND source_symbol_id IN (${s.map(()=>"?").join(",")}) AND target_symbol_id IN (${s.map(()=>"?").join(",")})`).all(P,...s,...s))
}
let checked=0, violations=[]
for(const r of rows){
  if(!r.src||!r.tgt||r.src===r.tgt) continue
  const depName=nameOf(r.tgt)      // the thing depended on
  const dentName=nameOf(r.src)     // the dependent
  if(depName===undefined||dentName===undefined) continue
  if(!pos.has(depName)||!pos.has(dentName)) continue
  checked++
  if(pos.get(dentName)<pos.get(depName)) violations.push({dependent:dentName,dependency:depName,kind:r.k,posDependent:pos.get(dentName),posDependency:pos.get(depName)})
}
console.log(JSON.stringify({
  storeEdgesAmongPlacedComponents:checked,
  violationsAgainstStore:violations.length,
  sample:violations.slice(0,5),
  orderLength:order.length,
},null,1))
db.close()
