import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["overloadFunction", `function parse(a: string): number;\nfunction parse(a: number): string;\nfunction parse(a: any): any { return a }\nparse("x")`],
  ["anonDefaultClass", `export default class { m(){} }`],
  ["qualifiedDecorator", `@ns.Decorator()\n@plain\nclass A {}`],
  ["namespace", `namespace N { export function f() { g() } }\nfunction g() {}`],
  ["destructuredMethodCall", `function run() { const { m } = obj; m() }\nconst obj = { m() {} }`],
  ["privateField", `class A { #count = 1; get() { return this.#count } }`],
  ["optChainFull", `class A { m(){} }\nconst a = new A()\na?.m()`],
  ["optCall", `declare const obj: { m(): void }\nobj?.m()`],
  ["forOfElem", `class W { m(){} }\nconst items: W[] = []\nfor (const it of items) { it.m() }`],
  ["jsx", `function App(){ return <Button /> }\nfunction Button(){}`, "probe.tsx"],
  ["jsxNested", `function App(){ return <UI.Button /> }\nconst UI = { Button: () => null }`, "probe.tsx"],
  ["compareEnum", `enum E { A, B }\nconst e = E.A`],
  ["exportAliasDefault", `const x = 1\nexport { x as default }`],
  ["classFieldDecorator", `class A { @Dec() field = 1 }`],
  ["staticBlock2", `class A { static { this.x = 1 } }`],
  ["objectSpreadMethod", `const api = { ...base, m() { helper() } }\nfunction helper(){}`],
  ["nestedFnCall", `function outer() { function inner() { helper() } }\nfunction helper(){}`],
  ["methodOverload", `class A { m(a: string): void; m(a: number): void; m(a: any) {} }`],
  ["implementsGeneric", `interface I<T> { x: T }\nclass C implements I<string> { x = "a" }`],
  ["extendsGenericClass", `class B<T> {}\nclass C extends B<string> {}`],
]
for (const [name, src, path] of cases) {
  const { res } = await run(src, path ?? "probe.ts")
  console.log("=== " + name + " ===")
  console.log("SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}${s.decorators?" dec="+s.decorators:""}`).join(", "))
  console.log("RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?" {o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join("\n     "))
  console.log("EXPORTS:", JSON.stringify(res.exports))
}
