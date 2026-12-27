import { run } from "./probe"
for (const [n, s] of [
  ["satExprAsCast", `interface C { run(): void }\nfunction f(){ const o = {} as C; o.run() }`],
  ["satDirect", `interface C { run(): void }\nfunction f(o: C){ (o satisfies C).run() }`],
  ["asDirect", `interface C { run(): void }\nfunction f(o: C){ (o as C).run() }`],
  ["satConst", `interface C { run(): void }\nconst o = {} satisfies C\nfunction f(){ o.run() }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, res.relationships.filter((r:any)=>r.type==="calls").map((r:any)=>`${r.source}->${r.target}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
