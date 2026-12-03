import { readFileSync } from "node:fs"
const cfg=JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const url=`${cfg.embedding_base_url}/embeddings`
async function s(t){
  const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${cfg.embedding_api_key}`},
    body:JSON.stringify({model:cfg.embedding_model,input:t,encoding_format:"float",input_type:"passage"}),
    signal:AbortSignal.timeout(120000)})
  return r.status
}
// publishSafe passed the NAME but failed the SIGNATURE: the trigger is the word "void"?
const k=[
 ["void keyword",      "x: void"],
 ["just void",         "void"],
 ["async void",        "async function f(): void {}"],
 ["Promise<void>",     "f(): Promise<void>"],
 ["newline+void",      "a\nvoid"],
 ["colon void paren",  "(): void"],
 ["interface kw",      "interface Foo { a: string }"],
 ["generic T",         "function f<T>(x: T): T { return x }"],
 ["=> arrow",          "const f = (x: string) => x"],
 ["any type",          "data: any"],
 ["string type",       "event: string"],
 ["semicolon",         "a; b; c"],
 ["comma trailing",    "a, b,"],
 ["brace only",        "{}"],
 ["type keyword",      "type Foo = string"],
 ["export keyword",    "export function f() {}"],
 ["class keyword",     "class Foo {}"],
]
for(const [l,t] of k) console.log(`${(await s(t))===200?"ok  ":"422 "} ${l.padEnd(18)} ${JSON.stringify(t)}`)
