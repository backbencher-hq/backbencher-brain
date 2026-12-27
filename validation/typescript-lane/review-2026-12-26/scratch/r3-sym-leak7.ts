import { run } from "./probe"
for (const [n, s] of [
  ["staticPrivate", `class A { static #x = 1; static m(){ return A.#x } }`],
  ["staticPrivateCall", `class A { static #m(){} static run(){ A.#m() } }`],
  ["instancePrivate", `class A { #x = 1; m(){ return this.#x } }`],
  ["staticPublic", `class A { static x = 1; static m(){ return A.x } }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
