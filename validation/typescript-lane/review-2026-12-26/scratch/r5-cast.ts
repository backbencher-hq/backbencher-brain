import { run } from "./probe"
for (const [n, s] of [
  ["asQualified", `function f(x: any){ return x as Ns.W }`],
  ["asQualifiedLocal", `class W {}\nnamespace Ns { export const W = 1 }\nfunction f(x: any){ return x as Ns.W }`],
  ["asBare", `class W {}\nfunction f(x: any){ return x as W }`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
