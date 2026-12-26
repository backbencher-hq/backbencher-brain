import { run, dump } from "./probe"
for (const [n, src] of [
  ["plain", `class B { m(){} }\nclass A extends B { m(){ super.m() } }`],
  ["optional", `class B { m(){} }\nclass A extends B { m(){ super.m?.() } }`],
  ["computed", `class B { m(){} }\nclass A extends B { m(){ super["m"]() } }`],
  ["nested", `class B { m(){} }\nclass C extends B { m(){ super.m() } }\nclass D extends C { m(){ super.m() } }`],
] as Array<[string,string]>) {
  const { res } = await run(src, "probe.ts")
  console.log(n, "RELS:", res.relationships.filter((r:any)=>r.type==="calls").map((r:any)=>`${r.source}->${r.target}{callee=${JSON.stringify(r.metadata?.calleeExpression)} ur=${!!r.metadata?.typescriptUnresolvedReceiver}}`).join(" | "))
}
