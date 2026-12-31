import { run } from "./probe"
for (const [n, s] of [
  ["newChain", `namespace Ns { export class W { run(){} } }\nfunction f(){ new Ns.W().run() }`],
  ["newBareChain", `class W { run(){} }\nfunction f(){ new W().run() }`],
  ["newChainImport", `import * as ns from './lib'\nfunction f(){ new ns.Thing().run() }`],
  ["newChainMethod", `class W { run(){ return this } }\nfunction f(){ new W().run().run() }`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  const calls = res.relationships.filter((r:any)=>r.type==="calls").map((r:any)=>`${r.source}->${r.target}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`)
  console.log("=== " + n, calls.join(" | "))
}
