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
 ["(o) =>",              "const row = (o) => ({ id: 'r' })"],
 ["payload: any",        "const flattenEnvelope = (payload: any): any => payload"],
 ["tool: any",           "function stalenessSection(tool: any): string {}"],
 ["(o: any) =>",         "const f = (o: any) => o"],
 ["x: any =>",           "const g = (x: any) => x.id"],
 ["(a, b) =>",           "const h = (a, b) => a + b"],
 ["payload: object",     "const fe = (payload: object): object => payload"],
 ["tool: Foo",           "function ss(tool: Foo): string {}"],
 ["'|' table",           "| a | b |\n| --- | --- |\n| x | y |"],
 ["'#3' hash",           "code_block.ts#3"],
 ["backtick triple",     "```ts\nconst x = 1\n```"],
]
for(const [l,t] of k) console.log(`${(await s(t))===200?"ok  ":"422 "} ${l.padEnd(18)} ${JSON.stringify(t.slice(0,55))}`)
