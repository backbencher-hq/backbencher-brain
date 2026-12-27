import { run } from "./probe"
for (const [n, s] of [
  ["ctorThis", `class A { constructor(){ this.init() } init(){} }`],
  ["ctorHelper", `class A { constructor(){ helper() } }\nfunction helper(){}`],
  ["ctorThisSaved", `class A { constructor(){ this.svc = new Svc() } }\nclass Svc {}`],
  ["methodBody", `class A { m(){ helper() } }\nfunction helper(){}`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, res.relationships.filter((r:any)=>r.type==="calls"||r.type==="references").map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
