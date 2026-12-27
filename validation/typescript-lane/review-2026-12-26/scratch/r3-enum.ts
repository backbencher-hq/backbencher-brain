import { run } from "./probe"
for (const [n, s] of [
  ["enumRead", `enum E { A, B }\nfunction f(){ return E.A }`],
  ["enumCall", `enum E { A }\nfunction f(){ return E.A.toString() }`],
  ["enumUnknownProp", `enum E { A }\nfunction f(){ return E.Zzz }`],
  ["enumNested", `namespace N { export enum E { A } }\nfunction f(){ return N.E.A }`],
  ["classControl", `class C { static x = 1 }\nfunction f(){ return C.x }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
