import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const P="1d3d57103be91b8f9716d70199fe28a3f39245d9"
const db=new DatabaseSync("/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db",{readOnly:true})
const rows=db.prepare(`SELECT s.id,s.name,s.qualified_name,s.symbol_type,s.file_id,s.docstring,s.source_text FROM brain_symbol s
 LEFT JOIN brain_semantic_embedding e ON e.project_id=s.project_id AND e.entity_id=s.id AND e.embedding_model=?
 WHERE s.project_id=? AND e.entity_id IS NULL`).all(cfg.embedding_model,P)
console.log("remaining:",rows.length)
const files={}, types={}
for(const r of rows){ files[r.file_id]=(files[r.file_id]||0)+1; types[r.symbol_type]=(types[r.symbol_type]||0)+1 }
console.log("\ntop files by refused count:")
for(const [f,n] of Object.entries(files).sort((a,b)=>b[1]-a[1]).slice(0,12)) console.log(`  ${n}\t${f.replace("1d3d57103be91b8f9716d70199fe28a3f39245d9:","")}`)
console.log("\nsymbol types:",JSON.stringify(types))
console.log("\nsample refused texts (repr, first 200 chars):")
for(const i of [0,1,2,150,400,700]){
  const r=rows[i]; if(!r) continue
  const t=(r.source_text||[r.name,r.qualified_name,r.docstring].filter(Boolean).join(" ")).slice(0,4000)
  console.log(`  [${i}] name=${r.name} type=${r.symbol_type} len=${t.length}`)
  console.log(`      ${JSON.stringify(t.slice(0,180))}`)
}
