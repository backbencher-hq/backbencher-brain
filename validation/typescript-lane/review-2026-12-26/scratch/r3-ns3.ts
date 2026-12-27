import { run } from "./probe"
for (const [n, s] of [
  ["nsIface", `namespace Ns { export interface I { a: number } }\nconst x: Ns.I = null as any`],
  ["nsEnum", `namespace Ns { export enum E { A } }\nconst e = Ns.E.A`],
  ["nsClassNewCall", `namespace Ns { export class W { run(){} } }\nfunction f(){ new Ns.W().run() }`],
  ["nsClassStaticCall", `namespace Ns { export class W { static make(){} } }\nfunction f(){ Ns.W.make() }`],
  ["nsClassTypeAnn", `namespace Ns { export class W {} }\nfunction f(w: Ns.W){ w.run() }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
