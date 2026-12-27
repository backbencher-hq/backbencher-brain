import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  // calls / sources
  ["ctorInClass", `class A { constructor(private svc: Svc) { svc.init() } }\nclass Svc { init(){} }`],
  ["superMethod", `class B { m(){} }\nclass C extends B { m(){ super.m() } }`],
  ["thisFieldChain", `class A { svc = new Svc(); go(){ this.svc.run() } }\nclass Svc { run(){} }`],
  ["staticBlockCall", `class A { static { A.init() } static init(){} }`],
  ["arrowInField", `class A { handler = () => { helper() }; m(){} }\nfunction helper(){}`],
  ["chainedCall", `class A { m(){ return this.b().c() } b(){ return this } c(){} }`],
  ["optionalChainField", `class A { b?: { c(): void }; m(){ this.b?.c() } }`],
  ["nestedFnClass", `class A { m(){ function inner(){ helper() }; inner() } }\nfunction helper(){}`],
  ["tryCatchCalls", `function f(){ try { risky() } catch(e) { handle(e) } }\nfunction risky(){}\nfunction handle(e:any){}`],
  ["classDecoratorArg", `@Dec(helper())\nclass A {}\nfunction helper(){}\nfunction Dec(x:any){ return (c:any)=>c }`],
  ["methodDecoratorArg", `class A { @Get(route()) m(){} }\nfunction route(){ return "/" }`],
  // symbol kinds
  ["enumConst", `const enum E { A, B }`],
  ["abstractClass", `abstract class A { abstract m(): void; abstract p: number }`],
  ["getterInInterface", `interface I { get x(): number }`],
  ["computedField", `const k = "a"\nclass A { [k] = 1 }`],
  ["ctorOverload", `class A { constructor(a: string); constructor(a: number); constructor(a: any) {} }`],
  ["objectShorthandMethod", `const obj = { run() {} }`],
  ["nestedNamespace", `namespace A { export namespace B { export function f(){} } }`],
  ["moduleAugment", `declare module "express" { interface Request { user?: string } }`],
  ["destructuredParamProps", `class A { constructor({ a, b }: { a: number; b: number }) {} }`],
  ["genericDefault", `function f<T = string>(x: T): T { return x }`],
  ["classTypeParam2", `class A<T extends object, U = string> { m(x: T, y: U): void {} }`],
  // relationship kinds
  ["extendsGenericArgs", `class B<T> {}\nclass C extends B<number> {}`],
  ["implementsDotted", `namespace Ns { export interface I { a(): void } }\nclass C implements Ns.I { a(){} }`],
  ["decoratorNamespace", `@nest.Module()\nclass A {}`],
  ["mixinCall", `class X extends Mixin(Base) {}\nfunction Mixin(b:any){ return class extends b {} }\nclass Base {}`],
  ["jsxRenderNested", `function App(){ return <div><Comp/></div> }\nfunction Comp(){ return null }`, "p.tsx"],
  ["exportStar", `export * from "./a"\nexport * as ns from "./b"`],
  ["importTypeOnly", `import type { Foo } from "./a"\nexport function f(x: Foo){}`],
  ["importRequire", `import x = require("./a")`],
  ["exportEquals", `const api = {}\nexport = api`],
  ["enumMemberRef", `enum E { A }\nfunction f(){ return E.A }`],
  ["classStaticRef", `class A { static x = 1 }\nconst y = A.x`],
  ["interfaceMemberRead", `interface I { a: string }\nconst x: I = null as any\nconst y = x.a`],
  ["typePredicate", `interface Foo { a: number }\nfunction isFoo(x: any): x is Foo { return true }`],
  ["satisfiesCall", `function f(){ const o = { m(){} } satisfies C; o.m() }\ninterface C { m(): void }`],
  ["asConstArray", `const roles = ["a","b"] as const`],
  ["nameSpaceEnum", `namespace N { export enum E { A } }\nconst x = N.E.A`],
  ["typeofQuery", `const o = { a: 1 }\ntype O = typeof o`],
  ["keyofType", `interface I { a: number; b: string }\ntype K = keyof I`],
  ["indexAccessType", `interface I { a: number }\ntype V = I["a"]`],
  ["conditionalType", `interface Foo { a: number }\ntype C<T> = T extends Foo ? number : string`],
  ["mappedTypeKeyof", `interface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  ["templateLiteralType", `type K = \`on\${string}\``],
  ["brand", `type Id = string & { __brand: "id" }`],
]
for (const [name, src, p] of cases) {
  const { res } = await run(src, p ?? "probe.ts")
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}${r.metadata?.isTypeReference?"[TR]":""}${r.metadata?.localBinding?"[LB:"+r.metadata.bindingKind+"]":""}`).join("\n        "))
}
