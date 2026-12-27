import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["jsxFragment", `function App(){ return <><A/><B/></> }\nfunction A(){ return null }\nfunction B(){ return null }`, "p.tsx"],
  ["jsxSpread", `function App(){ return <Comp {...props} /> }\nfunction Comp(_: any){ return null }`, "p.tsx"],
  ["jsxMap", `function App(){ const items = [1,2]; return <div>{items.map(i => <Row key={i}/>)}</div> }\nfunction Row(_: any){ return null }`, "p.tsx"],
  ["overrideGetter", `class B { get x(){ return 1 } }\nclass C extends B { get x(){ return 2 } }`],
  ["overrideSetter", `class B { set x(v: number){} }\nclass C extends B { set x(v: number){} }`],
  ["decoratorField", `class A { @dec() field = 1 }`],
  ["decoratorParam", `class A { constructor(@Inject() svc: Svc){} }\nclass Svc {}`],
  ["decoratorMethodArg", `class A { @Route("/x") m(){} }`],
  ["decoratorClassArgCall", `class A { @Inject(TOKEN) m(){} }\nconst TOKEN = "t"`],
  ["namespaceClassExtends", `namespace Ns { export class B {} }\nclass C extends Ns.B {}`],
  ["namespaceClassNew", `namespace Ns { export class B {} }\nfunction f(){ new Ns.B() }`],
  ["implementsExternal", `interface A extends Iterable<string> {}`],
  ["overrideChain", `class A { m(){} }\nclass B extends A { m(){} }\nclass C extends B { override m(){} }`],
  ["typeOnlyImportUse", `import type { F } from "./f"\nfunction f(x: F): F { return x }`],
  ["inlineTypeImport", `import { type F, G } from "./f"\nconst x: F = null as any`],
  ["defaultImportCall", `import def from "./m"\ndef()`],
  ["namedImportCall", `import { fn } from "./m"\nfn()`],
  ["aliasImportCall", `import { fn as f2 } from "./m"\nf2()`],
  ["namespaceImportCall", `import * as ns from "./m"\nns.fn()`],
  ["reexportStar", `export * from "./m"`],
  ["exportTypeOnly", `export type { A } from "./m"`],
  ["exportEqualsObj", `export = { a: 1 }`],
  ["ambientGlobalIface", `declare global { interface Window { x: number } }`],
  ["moduleDecl", `declare module "m" { export function f(): void }`],
]
for (const [name, src, p] of cases) {
  const { res } = await run(src, p ?? "probe.ts")
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  EXP:", JSON.stringify(res.exports.map((e:any)=>e.name)))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)} L${r.line_number}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join("\n        "))
}
