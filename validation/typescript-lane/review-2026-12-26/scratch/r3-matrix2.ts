import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["ifaceFieldReadInFn", `interface I { a: string }\nfunction f(x: I){ return x.a }`],
  ["enumReadInFn", `enum E { A, B }\nfunction f(){ return E.A }`],
  ["enumCallInFn", `enum E { A }\nfunction f(){ return E["A"] }`],
  ["enumValueInFn", `enum E { A = 1 }\nfunction f(){ const v = E.A; return v }`],
  ["classStaticReadInFn", `class A { static x = 1 }\nfunction f(){ return A.x }`],
  ["classStaticCallInFn", `class A { static m(){} }\nfunction f(){ A.m() }`],
  ["nsMemberReadInFn", `namespace N { export const x = 1 }\nfunction f(){ return N.x }`],
  ["nsMemberCallInFn", `namespace N { export function g(){} }\nfunction f(){ N.g() }`],
  ["satisfiesObj", `interface C { m(): void }\nfunction f(){ const o = { m(){} } satisfies C; o.m() }`],
  ["asConstObj", `function f(){ const o = { m(){ return 1 } } as const; o.m() }`],
  ["objLiteralLocal", `function f(){ const o = { m(){ return 1 } }; o.m() }`],
  ["annotatedObjLocal", `interface I { m(): void }\nfunction f(){ const o: I = { m(){} }; o.m() }`],
  ["paramObj", `interface I { m(): void }\nfunction f(o: I){ o.m() }`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "", (r.metadata as any)?.relationshipType ? "("+(r.metadata as any).relationshipType+")" : "")
}
