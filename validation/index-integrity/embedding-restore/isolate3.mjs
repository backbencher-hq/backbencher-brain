import { readFileSync } from "node:fs"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const url=`${cfg.embedding_base_url}/embeddings`
async function s(t){
  const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${cfg.embedding_api_key}`},
    body:JSON.stringify({model:cfg.embedding_model,input:t,encoding_format:"float",input_type:"passage"}),
    signal:AbortSignal.timeout(120000)})
  return r.status
}
const k=[
 ["': any' bare",      ": any"],
 ["':any' nospace",    ":any"],
 ["'any' bare",        "any"],
 ["'any' word",        "the any value"],
 ["'any' in prose",    "select any item"],
 ["': unknown'",       ": unknown"],
 ["': any[]'",         ": any[]"],
 ["'as any'",          "as any"],
 ["'any ' plural",     "anything"],
 ["'ANY' upper",       ": ANY"],
 ["'data: any'",       "data: any"],
 ["'x: any = 1'",      "x: any = 1"],
 ["'foo(any)'",        "foo(any)"],
 ["'no-space anyx'",   "anyx"],
 ["'manly'",           "manly"],
 ["'company'",         "company"],
]
for(const [l,t] of k) console.log(`${(await s(t))===200?"ok  ":"422 "} ${l.padEnd(18)} ${JSON.stringify(t)}`)
