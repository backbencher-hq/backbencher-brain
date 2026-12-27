import { run } from "./probe"
for (const [n, s] of [
  ["getterOverride", `class B { get x(){ return 1 } }\nclass C extends B { get x(){ return 2 } }`],
  ["getterOverrideKw", `class B { get x(){ return 1 } }\nclass C extends B { override get x(){ return 2 } }`],
  ["setterOverride", `class B { set x(v: number){} }\nclass C extends B { set x(v: number){} }`],
  ["ifaceAccessor", `interface I { get x(): number }\nclass C implements I { get x(){ return 1 } }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, "OV:", res.relationships.filter((r:any)=>r.type==="overrides").map((r:any)=>`${r.source}->${r.target}`).join(" | ") || "(none)", "SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}${x.metadata?.isOverride?"[ov]":""}`).join(","))
}
