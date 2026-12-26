import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["anonClassExprExtends", `class Base { m(){} }\nconst A = class extends Base { n(){ helper() } }\nfunction helper(){}`],
  ["anonClassExprImplements", `interface I { m(): void }\nconst A = class implements I { m(){} }`],
  ["anonDefaultClassExtends", `class Base { m(){} }\nexport default class extends Base { n(){} }`],
  ["namespaceCallQualified", `namespace N { export function f() {} }\nN.f()`],
  ["namespaceFieldRead", `namespace N { export const x = 1 }\nconst y = N.x`],
  ["namespaceCallOwnerlessLocal", `namespace N { export function f() {} }\nfunction g(){ N.f() }`],
  ["enumMemberCall", `enum E { A }\nfunction f(){ const e = E.A }`],
  ["objectLiteralModuleCall", `const o = { m(){} }\no.m()`],
  ["importedNsCall", `import * as ns from "./m"\nns.f()`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}${s.qualifiedName?"{q="+s.qualifiedName+"}":""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join("\n        "))
}
