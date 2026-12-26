import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["crossClassSameMethod", `class A { run() { helper() } }\nclass B { run() { helper() } }\nfunction helper(){}`],
  ["crossClassSameMethodRef", `class A { run() { target } }\nclass B { run() { target } }\nconst target = 1`],
  ["crossClassFieldRead", `class A { go() { return this.name } }\nclass B { go() { return this.name } }\nconst name = "x"`],
  ["sameNameSameClass", `class A { a() { target } b() { target } }\nconst target = 1`],
  ["interfaceUseDup", `const a: A = null as any`],
  ["methodDecoratorArgs", `@Dec()\nclass A { @M() m(){} }`],
  ["optionalCall", `function f(o?: { m(): void }) { o?.m() }`],
  ["destructureCall", `function f({ m }: { m(): void }) { m() }`],
  ["typeArgsGenericCall", `interface Foo {}\nfunction f<T>(x: T){}\nf<Foo>({})`],
  ["importAlias", `import { basename as pathBasename } from "./path"\npathBasename("a")`],
  ["exportDefaultNamed", `export default function f(){}`],
  ["exportDefaultClass", `export default class C {}`],
  ["exportDefaultIdent", `const x = 1\nexport default x`],
  ["reexportEmptyClause", `export {} from "./m"`],
  ["reexportType", `export type { A } from "./m"`],
  ["importTypeInline", `import { type A, B } from "./m"`],
  ["importSideEffect", `import "./style.css"`],
  ["importRequire", `import x = require("./m")`],
  ["dynamicImport", `const m = await import("./lazy")`],
  ["requireCall", `const x = require("./m")`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}`).join(" | "))
}
