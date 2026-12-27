import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["typeParamLeak", `interface I<T> { x: T }\nclass C implements I<string> { x = "a" }`],
  ["namespaceSelf", `namespace N { export function f() {} }`],
  ["namespaceTwo", `namespace N { export function a() {} export function b() {} }\nN.a()`],
  ["namespaceCall", `namespace N { export function f() {} }\nN.f()`],
  ["sameCallTwice", `function f(){ g() }\nfunction g(){}`],
  ["multilineGeneric", `const m: Map<\n  string,\n  number\n> = new Map()`],
  ["typeOnlyImport", `import type { Foo } from "./foo"\nexport function f(x: Foo) {}`],
  ["reexport", `export { a, b as c } from "./m"\nexport * from "./z"\nexport * as ns from "./y"`],
  ["satisfiesAssign", `const x = { m(){} } satisfies Foo\ninterface Foo { m(): void }`],
  ["mixin", `class X extends Mixin(Base) {}`],
  ["partof", `/// <reference path="./a.ts" />\nconst x = 1`],
  ["computedProp", `const o = { [key]: 1 }`],
  ["abstractMethod", `abstract class A { abstract m(): void; }`],
  ["ctorParamProps", `class A { constructor(private readonly svc: Svc) {} run(){ this.svc.go() } }\nclass Svc { go(){} }`],
  ["overrideKeyword", `class B { m(){} }\nclass C extends B { override m(){} }`],
  ["indexSigInterface", `interface I { [key: string]: number }`],
  ["decoratorArgCall", `function f(){ @Dec(make()) class A {} }`],
]
for (const [name, src, path] of cases) {
  const { res } = await run(src, path ?? "probe.ts")
  console.log("=== " + name + " ===")
  console.log("SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?" {o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}${r.metadata?.isTypeReference?"[TR]":""}`).join("\n     "))
}
