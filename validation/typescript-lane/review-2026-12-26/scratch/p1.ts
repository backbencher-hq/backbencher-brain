import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["fnExprAssign", `function outer() { const f = function handler() { helper() } }\nfunction helper(){}`],
  ["staticBlock", `class A { static { init() } }\nfunction init(){}`],
  ["privateMethod", `class A { #step() { helper() } run() { this.#step() } }\nfunction helper(){}`],
  ["optChain", `const a: A = new A()\na?.m()\nclass A { m(){} }`],
  ["consoleOpt", `function f(){ console?.log("x") }`],
  ["localTypeAnn", `function f() { const x: Foo = null as any; return x }\ninterface Foo {}`],
  ["decoratorQualified", `@ns.Decorator()\nclass A {}`],
  ["nestedType", `type X = ns.Foo`],
  ["satisfies", `const x = {} satisfies Config\ninterface Config {}`],
  ["dupUsesClassField", `class A { b: B }\ninterface B {}`],
  ["getterSetter", `const o = { get size() { return 1 }, set size(v: number) {} }`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name + " ===")
  console.log("SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}${r.metadata?.isTypeReference?"[TR]":""}`).join("\n     "))
  console.log("ERRORS:", res.errors.length)
}
