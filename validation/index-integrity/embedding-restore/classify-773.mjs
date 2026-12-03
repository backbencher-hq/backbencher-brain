// How many of the 773 remaining contain the measured trigger substring?
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const P="1d3d57103be91b8f9716d70199fe28a3f39245d9"
const db=new DatabaseSync("/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db",{readOnly:true})
const rows=db.prepare(`SELECT s.id,s.name,s.symbol_type,s.file_id,s.docstring,s.source_text FROM brain_symbol s
 LEFT JOIN brain_semantic_embedding e ON e.project_id=s.project_id AND e.entity_id=s.id AND e.embedding_model=?
 WHERE s.project_id=? AND e.entity_id IS NULL`).all(cfg.embedding_model,P)
const trig = t => t.includes("data: any")
let hit=0, miss=0, hitLen=0
const missSamples=[]
for(const r of rows){
  const t=(r.source_text||[r.name,r.qualified_name,r.docstring].filter(Boolean).join(" ")).slice(0,4000)
  if(trig(t)){hit++;hitLen+=t.length} else {miss++; if(missSamples.length<6)missSamples.push({name:r.name,type:r.symbol_type,len:t.length,body:t.slice(0,90)})}
}
console.log(JSON.stringify({total:rows.length, contains_data_any:hit, no_trigger:miss, avg_len_with_trigger:Math.round(hitLen/Math.max(1,hit))},null,2))
console.log("\nnon-trigger samples (trigger not sufficient?):")
for(const m of missSamples) console.log("  ",JSON.stringify(m))
