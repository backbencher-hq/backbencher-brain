import { run } from "./probe"
for (const [n, s] of [
  ["newChain", `namespace Ns { export class W { run(){} } }\nfunction f(){ new Ns.W().run() }`],
  ["newChainImport", `import * as ns from './lib'\nfunction f(){ new ns.Thing().run() }`],
  ["newBareChain", `class W { run(){} }\nfunction f(){ new W().run() }`],
  ["newChainLocal", `const ns = { Thing: class { run(){} } }\nfunction f(){ new ns.Thing().run() }`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("=== " + n)
  for (const r of res.relationships.filter((x:any)=>["calls","instantiates","uses","references"].includes(x.type))) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
