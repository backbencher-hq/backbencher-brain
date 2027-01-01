import { run } from "./probe"
for (const [n, s] of [
  ["newNs", `namespace Ns { export class W { run(){} } }\nfunction f(){ new Ns.W() }`],
  ["newImportNs", `import * as ns from './lib'\nfunction f(){ new ns.Thing() }`],
  ["newLocalObj", `const Ns = { W: class { run(){} } }\nfunction f(){ new Ns.W() }`],
  ["instanceofNs", `namespace Ns { export class W {} }\nfunction f(v: any){ return v instanceof Ns.W }`],
  ["instanceofImport", `import * as ns from './lib'\nfunction f(v: any){ return v instanceof ns.Thing }`],
  ["instanceofLocal", `class W {}\nfunction f(v: any){ return v instanceof W }`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
