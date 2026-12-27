import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["ifaceMergeContains", `interface A { x: number }\ninterface A { y: string }`],
  ["nsMergeContains", `namespace N { export function a(){} }\nnamespace N { export function b(){} }`],
  ["overrideInNs", `namespace N { export class B { m(){} } export class C extends B { override m(){} } }`],
  ["extendsExprClass", `class Base {}\nconst C = class extends Base {}`],
  ["defaultAnonClass", `export default class { m(){} }`],
  ["defaultAnonFn", `export default function (){ return 1 }`],
  ["genericNew", `class Box<T> {}\nconst b = new Box<string>()`],
  ["enumStringInit", `enum E { A = "a", B = "b" }`],
  ["importRequireType", `import type X = require("./x")`],
  ["exportDefaultInterface", `interface I { a: number }\nexport default I`],
  ["exportDefaultConst", `const x = 1\nexport default x`],
  ["importNamespace", `import * as ns from "./m"\nns.f()`],
  ["dynamicImportType", `type M = import("./m").Foo`],
  ["classPrivateStatic", `class A { static #x = 1; static m(){ return A.#x } }`],
  ["getterSetDecorator", `class A { @dec get x(){ return 1 } }`],
  ["paramDecorator", `class A { constructor(@Inject() svc: Svc){} }\nclass Svc{}`],
  ["methodGeneric", `class A { m<T>(x: T): T { return x } }`],
  ["abstractImpl", `abstract class A { abstract m(): void }\nclass B extends A { m(){} }`],
  ["multipleExtendsIface", `interface A {}\ninterface B {}\ninterface C extends A, B {}`],
  ["typeAliasFnBody", `type Fn = (a: number) => string`],
  ["arrowExportType", `export const run = (): void => { helper() }\nfunction helper(){}`],
  ["templateCallThis", `class A { m(){}\n run(){ return \`\${this.m()}\` } }`],
  ["classFieldTypeRef", `class A { svc: Svc }\nclass Svc {}`],
  ["interfaceExtendsExternal", `interface A extends Array<string> {}`],
  ["literalUnionEnum", `type Dir = "up" | "down"`],
  ["classImplementsMultiple", `interface A { a(): void }\ninterface B { b(): void }\nclass C implements A, B { a(){} b(){} }`],
  ["optionalMethodCall", `class A { m?(): void; run(){ this.m?.() } }`],
]
for (const [name, src, p] of cases) {
  const { res } = await run(src, p ?? "probe.ts")
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""} L${s.range?.startLine}`).join(", "))
  console.log("  EXP:", JSON.stringify(res.exports.map((e:any)=>({n:e.name,d:e.isDefault,t:e.type}))))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)} L${r.line_number}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join("\n        "))
}
