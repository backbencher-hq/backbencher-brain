import { run } from "./probe"
for (const [n, s] of [
  ["direct", `function f(){ new Ns.W().run() }\nnamespace Ns { export class W { run(){} } }`],
  ["localNew", `namespace Ns { export class W { run(){} } }\nfunction f(){ const w = new Ns.W(); w.run() }`],
  ["directPlain", `class W { run(){} }\nfunction f(){ new W().run() }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, res.relationships.filter((x:any)=>x.type==="calls").map((x:any)=>`${x.source}->${x.target}${x.metadata?.owner?"{o="+x.metadata.owner+"/"+x.metadata.ownerEvidence+"}":""}${x.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
