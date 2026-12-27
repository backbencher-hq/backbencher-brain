import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["constOnly", `const x = 1`],
  ["letOnly", `let y = 2`],
  ["fnOnly", `function f(){ return 1 }`],
  ["classOnly", `class C { m(){} }`],
  ["ifaceOnly", `interface A { x: number }`],
  ["typeOnly", `type T = string`],
  ["enumOnly", `enum E { A, B }`],
  ["constAnn", `const a: number = 1`],
  ["constArrow", `const run = () => 1`],
  ["declExport", `export const x = 1`],
  ["declExportFn", `export function f(){}`],
  ["declInterfaceExport", `export interface A { x: number }`],
  ["declTypeExport", `export type T = string`],
  ["namespaceOnly", `namespace N { export const x = 1 }`],
  ["importedUsed", `import { foo } from "./m"\nconst y = foo`],
  ["importedOnly", `import { foo } from "./m"`],
  ["moduleCall", `function h(){}\nh()`],
  ["moduleEnumMember", `enum E { A }\nconst e = E.A`],
  ["moduleObjProp", `const props = { a: 1 }\nconst b = props.a`],
  ["moduleThisField", `const x = foo.bar`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name + " :: " + JSON.stringify(src))
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}`).join(" | "))
}
