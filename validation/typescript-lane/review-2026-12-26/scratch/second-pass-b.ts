import { run } from "./probe"
const cases: Array<[string, string]> = [
  // R010: is I -> I\0T the interface's own member mention, or the implements clause?
  ["R010-ifaceOnly", `interface I<T> { x: T }`],
  ["R010-ifaceNoMember", `interface I<T> { x: number }\nclass C implements I<string> {}`],
  ["R010-ifaceWithMember", `interface I<T> { x: T }\nclass C implements I<string> {}`],
  ["R010-typeArgsCall", `interface Foo { a: number }\nfunction mk<T>(): T { return null as any }\nconst z = mk<Foo>()`],
  ["R010-typeArgsNew", `interface Foo { a: number }\nclass Box<T> { v: T }\nconst b = new Box<Foo>()`],
  // R009 side effects: does the (file) fallback now emit uses rows for DECLARATION names?
  ["R009-ifaceOnly", `interface A { x: number }`],
  ["R009-typeAliasOnly", `type B = string`],
  ["R009-enumOnly", `enum E { A, B }`],
  ["R009-classOnly", `class C { m(){} }`],
  ["R009-typeAliasMention", `interface A { x: number }\ntype B = A`],
  ["R009-constAnn", `interface A { x: number }\nconst a: A = null as any`],
  ["R009-fnReturnType", `interface A { x: number }\nfunction f(): A { return null as any }`],
  ["R009-constArrow", `function helper(){}\nexport const run = () => helper()`],
  ["R009-constArrowBody", `const target = 1\nconst run = () => target`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}${r.metadata?.isTypeReference?"[TR]":""}${r.metadata?.localBinding?"[LB]":""}`).join("\n        "))
}
