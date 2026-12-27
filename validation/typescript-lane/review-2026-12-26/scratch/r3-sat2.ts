import { run } from "./probe"
for (const [n, s] of [
  ["satTypedOperand", `interface C { run(): void }\nfunction f(o: C){ (o satisfies C).run() }`],
  ["asTypedOperand", `interface C { run(): void }\nfunction f(o: C){ (o as C).run() }`],
  ["satNonnull", `interface C { run(): void }\nfunction f(o: C | null){ (o! satisfies C).run() }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, res.relationships.filter((r:any)=>r.type==="calls").map((r:any)=>`${r.source}->${r.target}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
