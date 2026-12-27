import { run } from "./probe"
for (const [n, s] of [
  ["getter", `class B { get x(){ return 1 } }\nclass C extends B { get x(){ return 2 } }`],
  ["setter", `class B { set x(v: number){} }\nclass C extends B { set x(v: number){} }`],
  ["iface", `interface I { get x(): number }\nclass C implements I { get x(){ return 1 } }`],
  ["fieldNotAccessor", `class B { x = 1 }\nclass C extends B { x = 2 }`],
  ["methodControl", `class B { m(){} }\nclass C extends B { m(){} }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships.filter((x:any)=>x.type==="overrides")) console.log("  ", r.source, "->", r.target, "L"+r.line_number, JSON.stringify(r.metadata))
}
