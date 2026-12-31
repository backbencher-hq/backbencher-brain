import { run } from "./probe"
for (const [n, s] of [
  ["importNsCall", `import * as ns from './lib'\nfunction f(){ ns.run() }`],
  ["importNsRead", `import * as ns from './lib'\nfunction f(){ return ns.thing }`],
  ["importNsNew", `import * as ns from './lib'\nfunction f(){ return new ns.Thing() }`],
  ["importNsInstanceof", `import * as ns from './lib'\nfunction f(v: any){ return v instanceof ns.Thing }`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
