import { run } from "./probe"
for (const [n, s] of [
  ["newMemberCtor", `namespace Ns { export class W { run(){} } }\nfunction f(){ new Ns.W().run() }`],
  ["newMemberCtorLocal", `const Ns = { W: class { run(){} } }\nfunction f(){ new Ns.W().run() }`],
  ["nsTypeAnnParam", `namespace Ns { export interface I { a: number } }\nfunction f(x: Ns.I){ return x.a }`],
  ["nsTypeAnnLocal", `namespace Ns { export interface I { a: number } }\nfunction f(){ const x: Ns.I = null as any; return x.a }`],
  ["memberCtorChain", `namespace Ns { export class W { run(){} } }\nconst w = new Ns.W(); w.run()`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships.filter((x:any)=>x.type==="calls"||x.type==="uses"||x.type==="references")) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "", (r.metadata as any)?.relationshipType ? "("+(r.metadata as any).relationshipType+")" : "")
}
