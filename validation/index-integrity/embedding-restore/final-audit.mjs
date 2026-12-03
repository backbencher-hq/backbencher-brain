import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const P="1d3d57103be91b8f9716d70199fe28a3f39245d9"
const db=new DatabaseSync("/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db",{readOnly:true})
const q=(x,...a)=>db.prepare(x).all(...a)
const one=(x,...a)=>db.prepare(x).get(...a)
const rows=q(`SELECT s.id,s.name,s.symbol_type,s.source_text,s.docstring,s.qualified_name FROM brain_symbol s
 LEFT JOIN brain_semantic_embedding e ON e.project_id=s.project_id AND e.entity_id=s.id AND e.embedding_model=?
 WHERE s.project_id=? AND e.entity_id IS NULL`,cfg.embedding_model,P)
let hit=0,miss=0; const missSamples=[]
for(const r of rows){
  const t=(r.source_text||[r.name,r.qualified_name,r.docstring].filter(Boolean).join(" ")).slice(0,4000)
  if(/data:/i.test(t))hit++; else {miss++; if(missSamples.length<5)missSamples.push({n:r.name,len:t.length,head:t.slice(0,70)})}
}
console.log(JSON.stringify({
  remaining:rows.length, contain_data_colon_ci:hit, no_trigger:miss,
  pct_explained_by_trigger:+(100*hit/rows.length).toFixed(2),
  sample_unexplained:missSamples
},null,2))
