import { run } from "./probe"
for (const [n, s] of [
  ["nsClassUse", `namespace Ns { export class B {} }\nfunction f(){ new Ns.B() }`],
  ["nsClassExtends", `namespace Ns { export class B {} }\nclass C extends Ns.B {}`],
  ["nsFieldRead", `namespace Ns { export const x = 1 }\nfunction f(){ return Ns.x }`],
  ["nsClassType", `namespace Ns { export class B {} }\nconst v: Ns.B = null as any`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
