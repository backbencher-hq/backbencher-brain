import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  // TS-R-009
  ["R009-moduleUse", `function f(){}\nconst x = f`],
  ["R009-moduleEnumUse", `enum E { A }\nconst e = E.A`],
  ["R009-moduleObjUse", `const props = { a: 1 }\nconst b = props.a`],
  ["R009-moduleTypeUse", `interface A {}\ntype B = A`],
  ["R009-moduleNew", `class A {}\nexport const a = new A`],
  // TS-R-010
  ["R010-implementsGeneric", `interface I<T> { x: T }\nclass C implements I<string> { x = "a" }`],
  ["R010-genericConstraint", `interface Shape { a(): number }\nfunction shrink<T extends Shape>(x: T): T { return x }`],
  ["R010-genericFn", `function f<T>(a: T): T { return a }`],
  ["R010-genericClass", `class Box<T> { v: T }`],
  ["R010-genericTypeAlias", `type Mapper<In, Out> = (a: In) => Out`],
  // TS-R-011
  ["R011-exportAliasDefault", `const x = 1\nexport { x as default }`],
  ["R011-exportDefaultDecl", `export default function f(){}`],
  // TS-R-012
  ["R012-anonDefaultClass", `export default class { m() { helper() } }\nfunction helper(){}`],
  // TS-R-013
  ["R013-namespaceCall", `namespace N { export function f() {} }\nN.f()`],
  ["R013-namespaceCallDeclared", `namespace N { export function f() {} }\nN.f()`],
  ["R013-objectCall", `const o = { m(){} }\no.m()`],
  // related
  ["related-exportAliasDefaultNoDefaultClause", `export { a as default, b } from "./m"`],
]
for (const [name, src, path] of cases) {
  const { res } = await run(src, path ?? "probe.ts")
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}${s.qualifiedName?"{q="+s.qualifiedName+"}":""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?" {o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}${r.metadata?.localBinding?"[LB:"+r.metadata.bindingKind+"]":""}${r.metadata?.isExternalTarget?"[EXT:"+r.metadata.externalReason+"]":""}`).join("\n        "))
  if (res.exports.length) console.log("  EXPORTS:", JSON.stringify(res.exports.map((e:any)=>({name:e.name,isDefault:e.isDefault,type:e.type}))))
}
