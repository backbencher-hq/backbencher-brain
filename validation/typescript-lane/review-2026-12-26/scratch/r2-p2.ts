import { run } from "./probe"
for (const [n, s] of [
  ["privSelfCall", `class A { run(){ this.#step() } #step(){} }`],
  ["privFieldRead", `class A { #count = 1; get(){ return this.#count } }`],
  ["privSelfCall2", `class A { #step(){ this.#other() } #other(){} }`],
  ["privSelfCallNoOwner", `class A { #step(){ target() } }\nfunction target(){}`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, r.source, "->", r.target, JSON.stringify(r.metadata))
}
