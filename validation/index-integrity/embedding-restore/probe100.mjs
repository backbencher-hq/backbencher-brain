import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const cfg = JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const dbPath="/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db"
const P="1d3d57103be91b8f9716d70199fe28a3f39245d9"
const db=new DatabaseSync(dbPath,{readOnly:true})
const rows=db.prepare(`SELECT s.id,s.source_text FROM brain_symbol s
 LEFT JOIN brain_semantic_embedding e ON e.project_id=s.project_id AND e.entity_id=s.id AND e.embedding_model=?
 WHERE s.project_id=? AND e.entity_id IS NULL AND s.source_text IS NOT NULL`).all(cfg.embedding_model,P)
const texts=rows.map(r=>(r.source_text||"").slice(0,4000))
const url=`${cfg.embedding_base_url}/embeddings`
async function probe(n,off,to=180000){
  const t0=Date.now()
  try{
    const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${cfg.embedding_api_key}`},
      body:JSON.stringify({model:cfg.embedding_model,input:texts.slice(off,off+n),encoding_format:"float",input_type:"passage"}),
      signal:AbortSignal.timeout(to)})
    const ms=Date.now()-t0; const txt=await res.text()
    if(res.status!==200) return {ok:false,status:res.status,ms,msg:txt.slice(0,100)}
    const j=JSON.parse(txt); return {ok:true,status:200,ms,vectors:j.data?.length}
  }catch(e){return {ok:false,status:0,ms:Date.now()-t0,msg:String(e?.message).slice(0,80)}}
}
// 40 batches of 100 across the queue = the real reconcile mix
const out=[]
for(let i=0;i<40;i++){ const off=i*100; const r=await probe(100,off); r.off=off; out.push(r);
  process.stdout.write(`${r.ok?"ok":"FAIL"} ${r.ms}ms ${r.ok?r.vectors+"v":"HTTP"+r.status+" "+r.msg}\n`) }
const ok=out.filter(r=>r.ok).map(r=>r.ms).sort((a,b)=>a-b)
const pct=p=>ok.length?ok[Math.min(ok.length-1,Math.floor(p/100*ok.length))]:null
console.log(`\nsuccess ${ok.length}/${out.length}`)
console.log(`latency p50=${pct(50)} p90=${pct(90)} p95=${pct(95)} max=${ok[ok.length-1]} min=${ok[0]}`)
const st={};for(const r of out)st[r.status||"err"]=(st[r.status||"err"]||0)+1
console.log("status census:",JSON.stringify(st))
