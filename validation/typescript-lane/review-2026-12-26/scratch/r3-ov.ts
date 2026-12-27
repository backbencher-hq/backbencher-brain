import { run } from "./probe"
for (const [n, s] of [
  ["chain3", `class A { m(){} }\nclass B extends A { m(){} }\nclass C extends B { m(){} }`],
  ["chain2", `class A { m(){} }\nclass B extends A { m(){} }`],
  ["ifaceChain", `interface A { m(): void }\ninterface B extends A { m(): void }\ninterface C extends B { m(): void }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships.filter((x:any)=>x.type==="overrides")) console.log("  ", r.source, "->", r.target)
}
