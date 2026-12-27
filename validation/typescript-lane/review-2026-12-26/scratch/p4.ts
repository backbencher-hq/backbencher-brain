import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["asConst", `const o = { m() { h() } } as const\nfunction h(){}`],
  ["satisfiesObj", `const o = { m() { h() } } satisfies C\ninterface C { m(): void }\nfunction h(){}`],
  ["objDirect", `const o = { m() { h() } }\nfunction h(){}`],
  ["ctorPlainParam", `class A { constructor(svc: Svc) { this.go(svc) } go(x: any){} }\nclass Svc {}`],
  ["ctorParamProp", `class A { constructor(private readonly svc: Svc) {} }\nclass Svc {}`],
  ["moduleUse", `function f(){}\nconst x = f`],
  ["moduleEnumUse", `enum E { A }\nconst e = E.A`],
  ["moduleObjUse", `const props = { a: 1 }\nconst b = props.a`],
  ["nestedNamespaceExport", `namespace N { export function f(){} }\nnamespace M { export const x = 1 }`],
  ["exportedNamespace", `export namespace N { export function f(){} }`],
  ["topLevelAwait", `const x = await fetch("/api")`],
  ["jsxTop", `export const UI = { Button: () => null }\nexport function App(){ return <UI.Button /> }`],
  ["decoratorArgCall2", `@Dec(make())\nclass A {}\nfunction make(){}\nfunction Dec(x:any){return (c:any)=>c}`],
  ["arrowInsideArrow", `const outer = () => { const inner = () => helper(); inner() }\nfunction helper(){}`],
  ["nestedGenericImpl", `interface Box<T> { v: T }\nclass B<T> implements Box<T> { v: T }`],
  ["docstring", `/** Doc */\nexport function f(){}\n\n/** Doc2 */\nclass C {}`],
]
for (const [name, src, path] of cases) {
  const { res } = await run(src, path ?? "probe.ts")
  console.log("=== " + name + " ===")
  console.log("SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?" {o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join("\n     "))
}
