import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["classAccessorPair", `class A { get size(): number { return this.compute() } set size(v: number) { this.assign(v) } compute(): number { return 1 } assign(v: number) {} }`],
  ["privateMethodActor", `class A { #step() { target() } run(){} target(){} }`],
  ["privateMethodActor2", `class A { #step() { this.helper() } helper(){} }`],
  ["typeParamRefUses", `interface I<T> { x: T }\nfunction f<T>(a: T): T { return a }`],
  ["typeParamCallArg", `function f<T>(a: T) { return a }\nconst x = f<string>("a")`],
  ["genericClassMember", `class Box<T> { v: T\n get(): T { return this.v } }`],
  ["staticBlockClass", `class A { static { this.init() } static init(){} }`],
  ["staticFieldNew", `class A { static svc = new Svc() }\nclass Svc { m(){} }\nfunction f(){ A.svc.m() }`],
  ["arrowThis", `class A { m(){} run(){ const f = () => this.m(); f() } }`],
  ["nestedClassInMethod", `class A { run(){ class B { m(){} } new B() } }`],
  ["objLiteralMethodThis", `const o = { a() { return this.b() }, b(){} }`],
  ["satisfiesMemberCall", `const o = { m(){ return 1 } }\nconst x = o.m()`],
  ["commentInHeritage", `class A extends /* note */ B {}`],
  ["implementsGenericLocal", `interface I<T>{x:T}\nclass C implements I<string> {}`],
  ["typeArgsCall", `interface Foo {}\nfunction f<T>(x: T){}\nf<Foo>({})`],
  ["typeofRef", `const o = { a: 1 }\ntype O = typeof o`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name + " ===")
  console.log("SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}${s.isStatic?"[static]":""}`).join(", "))
  console.log("RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?" {o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join("\n     "))
}
