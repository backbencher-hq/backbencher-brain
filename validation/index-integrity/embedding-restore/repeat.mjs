import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const P="1d3d57103be91b8f9716d70199fe28a3f39245d9"
const db=new DatabaseSync("/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db",{readOnly:true})
const rows=db.prepare(`SELECT s.id,s.name,s.source_text FROM brain_symbol s
 LEFT JOIN brain_semantic_embedding e ON e.project_id=s.project_id AND e.entity_id=s.id AND e.embedding_model=?
 WHERE s.project_id=? AND e.entity_id IS NULL`).all(cfg.embedding_model,P)
const url=`${cfg.embedding_base_url}/embeddings`
async function s(t){
  const t0=Date.now()
  const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${cfg.embedding_api_key}`},
    body:JSON.stringify({model:cfg.embedding_model,input:t,encoding_format:"float",input_type:"passage"}),
    signal:AbortSignal.timeout(120000)})
  await r.text(); return {st:r.status,ms:Date.now()-t0}
}
// Same refused snippet 8 times: deterministic verdict, or a fluctuating screen/timeout?
const t=(rows[0].source_text||"").slice(0,4000)
const outs=[]
for(let i=0;i<8;i++){const r=await s(t); outs.push(`${r.st}@${r.ms}ms`)}
console.log("refused snippet x8:",outs.join(" "))
// A known-good control x8
const g="function add(a: number, b: number): number { return a + b }"
const ctl=[]
for(let i=0;i<8;i++){const r=await s(g); ctl.push(`${r.st}@${r.ms}ms`)}
console.log("control            x8:",ctl.join(" "))
