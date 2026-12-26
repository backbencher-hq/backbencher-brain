import { run } from "./probe"
for (const [name, src] of [
  ["namedClassExprExtends", `class Base { m(){} }\nconst C = class Inner extends Base { n(){} }`],
  ["anonClassExprExtends", `class Base { m(){} }\nconst C = class extends Base { n(){} }`],
  ["anonDefaultClassExtends", `class Base { m(){} }\nexport default class extends Base { n(){} }`],
  ["anonClassExprImplements", `interface I { m(): void }\nconst C = class implements I { m(){} }`],
  ["namedClassExprImplements", `interface I { m(): void }\nconst C = class Inner implements I { m(){} }`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
