import { run } from "./probe"
for (const [n, s] of [
  ["forEach", `class W { go(){} }\nfunction f(items: W[]){ items.forEach(it => it.go()) }`],
  ["map", `class W { go(){} }\nfunction f(items: W[]){ items.map(it => it.go()) }`],
  ["typedParam", `class W { go(){} }\nfunction f(items: W[]){ items.forEach((it: W) => it.go()) }`],
  ["noElem", `class W { go(){} }\nfunction f(items: unknown[]){ items.forEach(it => it.go()) }`],
  ["objElem", `class W { go(){} }\nfunction f(items: { w: W }[]){ items.forEach(it => it.w.go()) }`],
  ["newArray", `class W { go(){} }\nfunction f(){ const items = new Array<W>(); items.forEach(it => it.go()) }`],
  ["forOfControl", `class W { go(){} }\nfunction f(items: W[]){ for (const it of items) it.go() }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
