import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["typePredicateThis", `class A { isA(): this is A { return true } }`],
  ["assertsFn", `interface Foo { a: number }\nfunction assertFoo(x: unknown): asserts x is Foo {}`],
  ["abstractGetter", `abstract class A { abstract get x(): number }`],
  ["readonlyProp", `interface I { readonly a: number }\nclass C implements I { readonly a = 1 }`],
  ["indexSigRead", `interface Dict { [k: string]: number }\nfunction f(d: Dict){ return d["a"] }`],
  ["genericConstraintClass", `interface HasId { id: number }\nclass Store<T extends HasId> { put(t: T){ return t.id } }`],
  ["arrowReturningClass", `class A { m(): A { return this } }\nconst f = (a: A) => a.m()`],
  ["classInFunction", `function f(){ class A { m(){} }; return new A() }`],
  ["importMeta", `const url = import.meta.url`],
  ["optionalChainingCall", `interface Svc { run(): void }\nfunction f(s?: Svc){ s?.run() }`],
  ["nullishDefault", `interface Svc { run(): void }\nfunction f(s?: Svc){ (s ?? new Svc()).run() }`],
  ["computedMethodName", `class A { ["run"](){ return 1 } }`],
  ["getterShort", `class A { get count(){ return 1 } }`],
  ["setterOnly", `class A { set count(v: number){} }`],
  ["typeAliasIntersection", `interface A { a: number }\ninterface B { b: number }\ntype C = A & B`],
  ["interfaceInNamespace", `namespace N { export interface I { a: number } }\nfunction f(x: N.I){ return x.a }`],
  ["enumAsType", `enum E { A }\nfunction f(e: E){ return e }`],
  ["mappedTypeWithKeyof", `interface I { a: number }\ntype M = { [K in keyof I]: I[K] }`],
  ["typeofThisParam", `function f(this: Window){ return this.location }`],
  ["exportedConstFn", `export const foo: (x: number) => number = (x) => x + 1`],
  ["classImplementsGeneric", `interface I<T> { m(t: T): void }\nclass C implements I<string> { m(t: string){} }`],
  ["abstractMethodImpl", `abstract class A { abstract m(): void }\nclass B extends A { m(){} }`],
  ["constructorAssignThis", `class A { x: number\n constructor(){ this.x = 1 } }`],
]
for (const [name, src, p] of cases) {
  const { res } = await run(src, p ?? "probe.ts")
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
