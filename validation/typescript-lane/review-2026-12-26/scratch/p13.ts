import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["getterOnly", `class A { get size(): number { return this.compute() } compute(): number { return 1 } }`],
  ["getterSetter", `class A { get size(): number { return this.compute() } set size(v: number) { this.assign(v) } compute(): number { return 1 } assign(v: number) {} }`],
  ["setterOnly", `class A { set size(v: number) { this.assign(v) } assign(v: number) {} }`],
  ["privateMethodBody1", `class A { #step() { target() } }\nfunction target(){}`],
  ["privateMethodBody2", `class A { #step() { target() } target(){} }`],
  ["privateFieldRead", `class A { #count = 1; get(){ return this.#count } }`],
  ["staticBlockInit", `class A { static { init() } }\nfunction init(){}`],
  ["staticBlockVar", `class A { static x = 1; static { this.y = 2 } }`],
  ["namespaceNestedExport", `export namespace N { export function f(){} }`],
  ["namespaceUnexported", `namespace N { export function f(){} }`],
  ["namespaceNestedUnexported", `namespace N { namespace M { export function g(){} } }`],
  ["anonDefault", `export default class { m() { helper() } }\nfunction helper(){}`],
  ["anonClassExpr", `const C = class { m() { helper() } }\nfunction helper(){}`],
  ["namedClassExpr", `const C = class Inner { m() { helper() } }\nfunction helper(){}`],
  ["decoratorMember", `class A { @ns.Decorator() m(){} }`],
  ["decoratorClass", `@ns.Decorator() class A {}`],
  ["typeAliasMethodSig", `type T = { m<U>(x: U): U }`],
  ["typeParamConstraint", `function f<T extends HasId>(x: T): T { return x }\ninterface HasId { id: number }`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}${s.isStatic?"[static]":""}${s.qualifiedName?"(q="+s.qualifiedName+")":""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?" {o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
  console.log("  EXP:", JSON.stringify(res.exports.map((e:any)=>e.name+(e.isDefault?"(default)":""))))
}
