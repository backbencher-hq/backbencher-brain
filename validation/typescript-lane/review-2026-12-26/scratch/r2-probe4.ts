import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["exportEquals_api", `const api = { go(){} }\nexport = api`],
  ["exportEquals_obj", `export = { go(){} }`],
  ["exportAsNamespace", `export as namespace MyLib`],
  ["mappedTypeSameName", `const K = 1\ninterface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  ["mappedTypeParam", `interface Foo { a: number }\ntype M = { [P in keyof Foo]: Foo[P] }`],
  ["overloadsSameName", `function parse(a: string): number;\nfunction parse(a: number): string;\nfunction parse(a: any): any { return a }\nconst r = parse("x")`],
  ["abstractProp", `abstract class A { abstract m(): void; abstract x: number }`],
  ["computedMethod", `class A { [Symbol.iterator]() { return this } }`],
  ["optionalCallChain", `function f(){ const g = () => 1; return g?.() }`],
  ["importEqualsMethod", `import cp = require("child_process")\ncp.execSync("ls")`],
  ["exportImportNs", `import x = MyNamespace.Inner`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  EXP:", JSON.stringify(res.exports.map((e:any)=>({name:e.name,isDefault:e.isDefault,type:e.type}))))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.localBinding?"[LB]":""}`).join(" | "))
}
