// THE DECISIVE ADVERSARIAL TEST: build the NAME-LEVEL dependency edges from the STORE
// for exactly the names the answer PLACED, and check (a) no store edge is violated by
// the order, and (b) how much of the store edge set the tool's own graph covers.
// A vacuous "0 violations" is one where the tool emitted only edges it liked.
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"
const db=new Database(process.env.DB,{readonly:true})
const P="4c7590f1cba319aac298a50453c0ec440f2dc857"
const a=JSON.parse(readFileSync(process.argv[2],"utf8"))
const pos=new Map(a.dependencyOrder.map((n,i)=>[n,i]))
const placedNames=new Set(a.dependencyOrder)
// id -> name for EVERY symbol the store knows under these files is too broad; instead
// resolve endpoint names from brain_symbol restricted to the placed names, then read
// relationships whose both endpoints are in that id set.
const idRows=db.prepare(`SELECT id,name FROM brain_symbol WHERE project_id=? AND name IN (${[...placedNames].map(()=>"?").join(",")})`).all(P,...placedNames)
const idToName=new Map(idRows.map(r=>[r.id,r.name]))
const ids=idRows.map(r=>r.id)
let edges=[]
const CH=300
for(let i=0;i<ids.length;i+=CH){
  const s=ids.slice(i,i+CH)
  edges.push(...db.prepare(`SELECT source_symbol_id src,target_symbol_id tgt,relationship_type k FROM brain_relationship WHERE project_id=? AND source_symbol_id IN (${s.map(()=>"?").join(",")}) AND target_symbol_id IN (${s.map(()=>"?").join(",")})`).all(P,...s,...s))
}
const storeNameEdges=new Map()
for(const e of edges){
  if(!e.src||!e.tgt||e.src===e.tgt) continue
  const dn=idToName.get(e.src), dtn=idToName.get(e.tgt)
  if(!placedNames.has(dn)||!placedNames.has(dtn)) continue
  if(dn===dtn) continue
  storeNameEdges.set(`${dn}|${dtn}|${e.k}`,{dependent:dn,dependency:dtn})
}
const emitted=new Set(a.dependencyGraph.edges.map(e=>`${e.dependent}|${e.dependency}|${e.relationshipType}`))
const violations=[]
for(const [k,e] of storeNameEdges){
  if(!pos.has(e.dependent)||!pos.has(e.dependency)) continue
  if(pos.get(e.dependent)<pos.get(e.dependency)) violations.push({...e,key:k})
}
const notEmitted=[...storeNameEdges.keys()].filter(k=>!emitted.has(k))
console.log(JSON.stringify({
  placedNames:placedNames.size,
  storeNameEdgesAmongPlaced:storeNameEdges.size,
  emittedEdges:a.dependencyGraph.edges.length,
  storeEdgesMissingFromToolGraph:notEmitted.length,
  storeViolationsByOrder:violations.length,
  violationSample:violations.slice(0,5),
  missingSample:notEmitted.slice(0,5),
},null,1))
db.close()
