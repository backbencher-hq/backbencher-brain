import { run } from "./probe"
for (const [n, s] of [
  ["chainAnnotated", `class W { run(): W { return this } }\nfunction f(){ new W().run().run() }`],
  ["chainNsAnnotated", `namespace Ns { export class W { run(): Ns.W { return this } } }\nfunction f(){ new Ns.W().run() }`],
  ["chainNsTwo", `namespace Ns { export class W { run(): Ns.W { return this } } }\nfunction f(){ new Ns.W().run().run() }`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("=== " + n, (res.relationships as any[]).filter(r=>r.type==="calls").map(r=>`${r.source}->${r.target}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
