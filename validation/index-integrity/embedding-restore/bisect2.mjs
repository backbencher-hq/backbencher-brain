import { readFileSync } from "node:fs"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const url=`${cfg.embedding_base_url}/embeddings`
async function s(t){
  const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${cfg.embedding_api_key}`},
    body:JSON.stringify({model:cfg.embedding_model,input:t,encoding_format:"float",input_type:"passage"}),
    signal:AbortSignal.timeout(120000)})
  await r.text(); return r.status
}
const k=["data:","data","data: any","Data:","DATA:","metadata:","my_data:","data :","data:x","xdata:","data:\n","a data: b","DATA","data: ","url:","http:","src:","path:","file:"]
for(const t of k) console.log(`${(await s(t))===200?"ok  ":"422 "} ${JSON.stringify(t)}`)
