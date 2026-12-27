import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["privateSelfCall", `class A { #step(){} run(){ this.#step() } }`],
  ["privateFieldRead", `class A { #count = 1; get(){ return this.#count } }`],
  ["privateFieldAssign", `class A { #count = 1; set(){ this.#count = 2 } }`],
  ["classGetterCalls", `class A { get size(): number { return this.compute() } compute(): number { return 1 } }`],
  ["classGetterCalls2", `class A { m(){} get size(): number { return this.m() } }`],
  ["objGetterCalls", `const o = { get size(){ return this.compute() }, compute(){ return 1 } }`],
  ["objGetterCallsNoSibling", `const o = { get size(){ return helper() } }\nfunction helper(){}`],
  ["computedMethod", `class A { [Symbol.iterator]() { return this } }`],
  ["computedProp", `const o = { [Symbol.iterator]: () => 1 }`],
  ["computedKeyRef", `class A { [key]() {} }\nconst key = Symbol()`],
  ["arrowParamOverload", `function parse(a: string): number;\nfunction parse(a: number): string;\nfunction parse(a: any): any { return a }`],
  ["overloadWithBodyCall", `function parse(a: string): number\nfunction parse(a: any): any { helper(); return a }\nfunction helper(){}`],
  ["mappedTypeRHS", `interface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  ["mappedTypeWithConst", `const K = 1\ninterface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  ["exportEqualIdent", `const api = { go(){} }\nexport = api`],
  ["exportEqualObj", `export = { go(){} }`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  EXP:", JSON.stringify(res.exports.map((e:any)=>({name:e.name,isDefault:e.isDefault,type:e.type}))))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}${r.metadata?.localBinding?"[LB:"+r.metadata.bindingKind+"]":""}`).join(" | "))
}
