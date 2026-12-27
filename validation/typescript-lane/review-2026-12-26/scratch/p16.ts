import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["ifaceMethodParamType", `interface Foo { bar: number }\ninterface I { m(a: Foo): void }`],
  ["ambientFnParamType", `interface Foo { bar: number }\ndeclare function f(a: Foo): void`],
  ["moduleJsx", `function Button() { return null }\nconst el = <Button />`, "probe.tsx"],
  ["exportConstJsx", `function Button() { return null }\nexport const el = <Button />`, "probe.tsx"],
  ["assignExistingLocal", `function f(){ let x; x = make(); }`, ],
  ["functionParamTypeRef", `interface Foo {}\nfunction f(a: Foo): void {}`],
]
for (const [name, src, path] of cases) {
  const { res } = await run(src, path ?? "probe.ts")
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.isTypeReference?"[TR]":""}`).join(" | "))
}
