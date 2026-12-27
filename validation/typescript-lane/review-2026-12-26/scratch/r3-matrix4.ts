import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["unionNullNonNull", `class A { run(){} }\nfunction f(x: A | null){ x!.run() }`],
  ["unionNullOptional", `class A { run(){} }\nfunction f(x: A | null){ x?.run() }`],
  ["unionTwoClasses", `class A { run(){} }\nclass B { run(){} }\nfunction f(x: A | B){ x.run() }`],
  ["optionalParamChain", `class Svc { run(){} }\nfunction f(svc?: Svc){ svc?.run() }`],
  ["enumRead", `enum E { A, B }\nfunction f(){ return E.A }`],
  ["enumReadLocal", `enum E { A, B }\nfunction f(){ const e = E.A; return e }`],
  ["enumCall", `enum E { A }\nfunction f(){ return E.A.toString() }`],
  ["forEachCallback", `class W { go(){} }\nfunction f(items: W[]){ items.forEach(it => it.go()) }`],
  ["mapCallback", `class W { go(){} }\nfunction f(items: W[]){ const out = items.map(it => it.go()); return out }`],
  ["filterCallback", `class W { go(){} }\nfunction f(items: W[]){ return items.filter(it => it.go()) }`],
  ["findCallback", `class W { go(){} }\nfunction f(items: W[]){ return items.find(it => it.go()) }`],
  ["annotatedCallback", `class W { go(){} }\nfunction f(items: W[]){ items.forEach((it: W) => it.go()) }`],
  ["optionalCallback", `class W { go(){} }\nfunction f(items?: W[]){ items?.forEach(it => it.go()) }`],
  ["nestedObjectTwoLevel", `class W { go(){} }\ninterface Cfg { svc: { w: W } }\nfunction f(c: Cfg){ c.svc.w.go() }`],
  ["localObjLiteralMethodType", `class W { go(){} }\nfunction f(){ const o = { w: new W() }; o.w.go() }`],
  ["localObjLiteralMethodParam", `class W { go(){} }\nfunction f(){ const o = { w: new W() }; o.w?.go() }`],
  ["objLiteralFieldCall", `function f(){ const o = { m(){} }; o.m() }`],
  ["returnTypedLocal", `class W { go(){} }\nfunction make(): W { return new W() }\nfunction f(){ const w = make(); w.go() }`],
  ["returnTypedChain", `class W { go(){} }\nfunction make(): W { return new W() }\nfunction f(){ make().go() }`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
