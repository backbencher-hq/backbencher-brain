import { run } from "./probe"
for (const [n, s] of [
  ["plainNew", `class W { run(){} }\nfunction f(){ const w = new W(); w.run() }`],
  ["memberNew", `namespace Ns { export class W { run(){} } }\nfunction f(){ const w = new Ns.W(); w.run() }`],
  ["memberNewDirect", `namespace Ns { export class W { run(){} } }\nfunction f(){ new Ns.W().run() }`],
  ["memberNewLocalObj", `const Ns = { W: class { run(){} } }\nfunction f(){ const w = new Ns.W(); w.run() }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, res.relationships.filter((x:any)=>x.type==="calls").map((x:any)=>`${x.source}->${x.target}${x.metadata?.owner?"{o="+x.metadata.owner+"/"+x.metadata.ownerEvidence+"}":""}${x.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
