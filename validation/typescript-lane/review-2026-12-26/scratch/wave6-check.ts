import { run } from "./probe"
for (const [name, src] of [
  ["defaultClassExtends", `class Base { m(){} }\nexport default class extends Base { n(){} }`],
  ["defaultClassImplements", `interface I { m(): void }\nexport default class implements I { m(){} }`],
  ["anonExprImplements", `interface I { m(): void }\nconst C = class implements I { m(){} }`],
  ["anonExprExtendsGeneric", `class Base<T> { m(){} }\nconst C = class extends Base<string> { n(){} }`],
  ["anonExprExtendsDotted", `namespace Ns { export class Base { m(){} } }\nconst C = class extends Ns.Base { n(){} }`],
  ["anonExprInCallArg", `class Base {}\nregister(class extends Base {})`],
  ["anonExprInReturn", `class Base {}\nfunction f(){ return class extends Base {} }`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}`).join(" | "))
}
