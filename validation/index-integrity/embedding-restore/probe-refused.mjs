// Are the 773 remaining actually REFUSED (422), or merely never attempted?
// Probe each individually so a 422 is a per-item verdict, not a batch artifact.
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const P="1d3d57103be91b8f9716d70199fe28a3f39245d9"
const db=new DatabaseSync("/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db",{readOnly:true})
const rows=db.prepare(`SELECT s.id,s.name,s.qualified_name,s.docstring,s.source_text FROM brain_symbol s
 LEFT JOIN brain_semantic_embedding e ON e.project_id=s.project_id AND e.entity_id=s.id AND e.embedding_model=?
 WHERE s.project_id=? AND e.entity_id IS NULL`).all(cfg.embedding_model,P)
const texts=rows.map(r=>(r.source_text||[r.name,r.qualified_name,r.docstring].filter(Boolean).join(" ")).slice(0,4000))
const url=`${cfg.embedding_base_url}/embeddings`
async function one(t){
  const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${cfg.embedding_api_key}`},
    body:JSON.stringify({model:cfg.embedding_model,input:t,encoding_format:"float",input_type:"passage"}),
    signal:AbortSignal.timeout(120000)})
  const b=await res.text()
  return {status:res.status, body:b.slice(0,90)}
}
// sample spread across the whole remaining set, not just the head
const idxs=[]
for(let i=0;i<12;i++) idxs.push(Math.floor(i*(rows.length-1)/11))
const st={}
for(const i of idxs){
  const r=await one(texts[i])
  const k=r.status===200?"200_ok":`${r.status}`
  st[k]=(st[k]||0)+1
  console.log(`idx=${i} len=${texts[i].length} -> ${r.status} ${r.status===200?"":r.body.slice(0,70)}`)
}
console.log("\ncensus:",JSON.stringify(st))
