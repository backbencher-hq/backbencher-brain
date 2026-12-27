import { run } from "./probe"
for (const [n, s] of [
  ["typedLocal", `interface C { run(): void }\nfunction f(){ const o: C = {} as C; (o satisfies C).run() }`],
  ["untypedLiteral", `interface C { run(): void }\nfunction f(){ const o = {} as C; (o satisfies C).run() }`],
  ["typedParam", `interface C { run(): void }\nfunction f(o: C){ (o satisfies C).run() }`],
  ["plainSatisfiesLocal", `interface C { run(): void }\nfunction f(){ const o = {} satisfies C; o.run() }`],
  ["plainAsConst", `interface C { run(): void }\nfunction f(){ const o = {} as C; o.run() }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, res.relationships.filter((r:any)=>r.type==="calls").map((r:any)=>`${r.source}->${r.target}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
