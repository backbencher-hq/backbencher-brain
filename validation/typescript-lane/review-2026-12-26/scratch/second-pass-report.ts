import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["R009-moduleUse", `function f(){}\nconst x = f`],
  ["R009-moduleEnumUse", `enum E { A }\nconst e = E.A`],
  ["R009-moduleObjUse", `const props = { a: 1 }\nconst b = props.a`],
  ["R009-residual-typeDup", `interface B { y: number }\ninterface A { x: B }`],
  ["R009-residual-aliasDup", `interface B { y: number }\ntype T = B`],
  ["R009-residual-arrayDestructure", `const arr = [1]\nconst [a, b] = arr`],
  ["R009-residual-renameDestructure", `const obj = { a: 1 }\nconst { a: b } = obj`],
  ["R010-exact", `interface I<T> { x: T }\nclass C implements I<string> { x = "a" }`],
  ["R010-no-member", `interface I<T> { x: number }\nclass C implements I<string> { x = 1 }`],
  ["R010-iface-only", `interface I<T> { x: T }`],
  ["R011-as-default", `const x = 1\nexport { x as default }`],
  ["R011-reexport-as-default", `export { a as default } from "./m"`],
  ["R012-anon-default-class", `class Base { m(){} }\nexport default class extends Base { n(){} }`],
  ["R012-anon-class-expr", `class Base { m(){} }\nconst C = class extends Base { n(){} }`],
  ["R013-ns-call", `namespace N { export function f() {} }\nN.f()`],
  ["R013-ns-field", `namespace N { export const x = 1 }\nconst y = N.x`],
  ["R013-ns-export-leak", `namespace N { export function f(){} }\nexport namespace M { export function g(){} }`],
]
for (const [name, src] of cases) {
  const { res } = await run(src, "probe.ts")
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  EXPORTS:", JSON.stringify(res.exports.map((e:any)=>({name:e.name,isDefault:e.isDefault,type:e.type}))))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${(r.metadata as any)?.relationshipType?"("+(r.metadata as any).relationshipType+")":""}${(r.metadata as any)?.typescriptUnresolvedReceiver?"[UR]":""}${(r.metadata as any)?.isTypeReference?"[TR]":""}${(r.metadata as any)?.localBinding?"[LB]":""}`).join("\n        "))
}
