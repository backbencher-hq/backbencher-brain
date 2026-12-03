import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const db=new DatabaseSync("/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db",{readOnly:true})
const P="1d3d57103be91b8f9716d70199fe28a3f39245d9"
const rows=db.prepare(`SELECT s.id,s.name,s.source_text FROM brain_symbol s
 LEFT JOIN brain_semantic_embedding e ON e.project_id=s.project_id AND e.entity_id=s.id AND e.embedding_model=?
 WHERE s.project_id=? AND e.entity_id IS NULL`).all(cfg.embedding_model,P)
const url=`${cfg.embedding_base_url}/embeddings`
async function one(t){
  const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${cfg.embedding_api_key}`},
    body:JSON.stringify({model:cfg.embedding_model,input:t,encoding_format:"float",input_type:"passage"}),
    signal:AbortSignal.timeout(120000)})
  const b=await res.text(); return {status:res.status,body:b.slice(0,80)}
}
// The exact refused snippet, verbatim
const t0=rows[0].source_text
console.log("verbatim refused snippet:",JSON.stringify(t0))
console.log("  ->",JSON.stringify(await one(t0)))
// Is it deterministic? same text twice
console.log("  again ->",JSON.stringify(await one(t0)))
// Is it the text or the position? a benign neighbour of similar size
const t1=rows.find(r=>r.source_text&&r.source_text.length<120&&r.name!=='publishSafe'&&r.name!=='publish')
console.log("\nneighbour",t1?.name,JSON.stringify(t1?.source_text))
console.log("  ->",JSON.stringify(await one(t1.source_text)))
// Trivially benign control
console.log("\ncontrol 'function add(a: number, b: number): number { return a + b }'")
console.log("  ->",JSON.stringify(await one("function add(a: number, b: number): number { return a + b }")))
// Does batching the refused text WITH good text still 422 the whole request?
const good="export function hello(name: string): string { return `hi ${name}` }"
console.log("\npmixed batch [good, refused] ->",JSON.stringify(await one([good,t0])))
