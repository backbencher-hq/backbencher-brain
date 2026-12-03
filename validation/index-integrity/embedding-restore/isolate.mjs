import { readFileSync } from "node:fs"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const url=`${cfg.embedding_base_url}/embeddings`
async function one(t, extra={}){
  const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${cfg.embedding_api_key}`},
    body:JSON.stringify({model:cfg.embedding_model,input:t,encoding_format:"float",input_type:"passage",...extra}),
    signal:AbortSignal.timeout(120000)})
  return res.status
}
const cases=[
 ["full refused",       "  publishSafe(event: string, data: any): void {\n    EventBus.emit(event, data)\n  },"],
 ["no leading space",   "publishSafe(event: string, data: any): void {\n    EventBus.emit(event, data)\n  },"],
 ["single line",        "publishSafe(event: string, data: any): void { EventBus.emit(event, data) }"],
 ["name only",          "publishSafe"],
 ["just signature",     "publishSafe(event: string, data: any): void"],
 ["emit line only",     "EventBus.emit(event, data)"],
 ["control add",        "function add(a: number, b: number): number { return a + b }"],
 ["control w/ event",   "function on(event: string, data: any): void { bus.emit(event, data) }"],
 ["control publish",    "function publish(event: string, data: any): void { bus.emit(event, data) }"],
 ["DesiredOverride",    "type DesiredOverride = { id: string; source: PhpMethod; target: PhpMethod; spelling: string; metadata: string }"],
 ["control type",       "type Foo = { id: string; source: string; target: string; spelling: string; metadata: string }"],
]
for(const [label,t] of cases){
  const s=await one(t)
  console.log(`${s===200?"ok  ":"422 "} ${label.padEnd(20)} len=${String(t.length).padEnd(4)} ${JSON.stringify(t.slice(0,60))}`)
}
