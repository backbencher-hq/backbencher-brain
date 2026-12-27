import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["interface", `interface A { x: number }`],
  ["typeAlias", `type T = string`],
  ["enum", `enum E { A }`],
  ["namespace", `namespace N { export const x = 1 }`],
  ["declareFn", `declare function f(): void`],
  ["ambientIface", `declare interface A { x: number }`],
  ["exportDeclareConst", `export declare const x: number`],
  ["class", `class C { m(){} }`],
  ["abstractClass", `abstract class A { m(){} }`],
  ["function", `function f(){ return 1 }`],
  ["typeAliasWithMemberType", `interface M { y: number }\ntype T = M`],
  ["enumMemberRef", `enum E { A, B }\nconst e = E.A`],
  ["genericIface", `interface Box<T> { v: T }`],
  ["abstractMethodIface", `interface I { m(): void }`],
  ["interfaceWithTypeParamUsage", `interface Box<T> { v: T\n get(): T }`],
  ["moduleLevelTypeMention", `interface A { x: number }\nfunction f(a: A) {}`],
  ["moduleLevelExtends", `interface A { x: number }\ninterface B extends A {}`],
  ["topLevelVarTypeRef", `interface A { x: number }\nlet v: A | null = null`],
  ["topLevelSatisfies", `interface A { x: number }\nconst v = {} satisfies A`],
  ["topLevelAsCast", `interface A { x: number }\nconst v = {} as A`],
  ["topLevelNew", `class A {}\nconst x = new A()`],
  ["topLevelClassStatic", `class A { static m(){} }\nA.m()`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}`).join(" | "))
}
