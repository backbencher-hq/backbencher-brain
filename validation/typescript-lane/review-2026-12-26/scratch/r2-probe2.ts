import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["privateMethodSource", `class A { #step() { target() } target(){} }`],
  ["privateMethodThis", `class A { #step() { this.helper() } helper(){} }`],
  ["accessorSource", `class A { get size(): number { return this.compute() } compute(): number { return 1 } }`],
  ["setterSource", `class A { set size(v: number) { this.assign(v) } assign(v: number) {} }`],
  ["fnOverloadSymbols", `function parse(a: string): number;\nfunction parse(a: number): string;\nfunction parse(a: any): any { return a }\nparse("x")`],
  ["exportEquals", `const api = { go(){} }\nexport = api`],
  ["exportEqualsFn", `function go(){}\nexport = go`],
  ["importEquals", `import x = require("./m")\nx.go()`],
  ["conditionalType", `type IsString<T> = T extends string ? true : false\ninterface Foo { a: number }`],
  ["templateLiteralType", `type Key = \`on\${string}\`\ntype Handler = { [K in Key]: () => void }`],
  ["mappedType", `interface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  ["declMergeIface", `interface A { x: number }\ninterface A { y: string }`],
  ["importAliasType", `import { Foo as Bar } from "./foo"\nconst x: Bar = null as any`],
  ["decoratorProp", `class A { @dec() field = 1 }`],
  ["objMethodSatisfies", `const o = { m() { helper() } } satisfies C\ninterface C { m(): void }\nfunction helper(){}`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
