import { run } from "./probe"
for (const [name, src] of [
  ["nsExportLeak", `namespace N { export function f(){} }\nexport namespace M { export function g(){} }`],
  ["nsExportLeakLocal", `namespace N { export const x = 1 }`],
  ["anonClassExprHeritage", `class Base { m(){} }\nconst C = class extends Base { n(){} }`],
  ["anonClassExprImplements", `interface I { m(): void }\nconst C = class implements I { m(){} }`],
  ["arrayDestructure", `const arr = [1]\nconst [a, b] = arr`],
  ["objectDestructureRename", `const obj = { a: 1 }\nconst { a: b } = obj`],
  ["ifaceMemberTypeDup", `interface B { y: number }\ninterface A { x: B }`],
  ["typeAliasRHSDup", `interface B { y: number }\ntype T = B`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  EXPORTS:", JSON.stringify(res.exports.map((e:any)=>({name:e.name,isDefault:e.isDefault}))))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.isTypeReference?"[TR]":""}${r.metadata?.localBinding?"[LB]":""}`).join(" | "))
}
