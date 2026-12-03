import { readFileSync } from "node:fs"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const url=`${cfg.embedding_base_url}/embeddings`
async function s(t){
  const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${cfg.embedding_api_key}`},
    body:JSON.stringify({model:cfg.embedding_model,input:t,encoding_format:"float",input_type:"passage"}),
    signal:AbortSignal.timeout(120000)})
  await r.text(); return r.status
}
const full="  publishSafe(event: string, data: any): void {\n    EventBus.emit(event, data)\n  },"
console.log("full 83-char ->",await s(full))
// word-level bisect: which WORD carries it
for(const w of full.split(/\s+/)){
  if(!w||w.length<2)continue
  const st=await s(w)
  if(st!==200) console.log(`  TRIGGER word: ${JSON.stringify(w)} -> ${st}`)
}
// line-level
for(const ln of full.split("\n")) console.log(`  line ${JSON.stringify(ln)} -> ${await s(ln)}`)
