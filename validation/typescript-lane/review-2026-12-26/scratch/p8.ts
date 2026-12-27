import { run } from "./probe"
for (const [name, src] of [
  ["implementsGeneric", `interface I<T> { x: T }\nclass C implements I<string> { x = "a" }`],
  ["fnTypeParam", `function f<T>(a: T): T { return a }`],
  ["dupUses", `class A { run() { this.same() } }\nclass B { run() { this.same() } }`],
  ["namespacedCall", `namespace N { export function f() {} }\nN.f()`],
  ["privateCall", `class A { #step(){}\n run(){ this.#step() } }`],
  ["staticBlockSym", `class A { static { init() } }\nfunction init(){}`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name)
  for (const r of res.relationships) console.log(r.type, r.source, "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
