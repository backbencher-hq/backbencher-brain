import { run } from "./probe"
const cases: Array<[string, string]> = [
  // 1. private method actor
  ["priv-method-actor", `class A { #step() { target() } }\nfunction target(){}`],
  ["priv-method-actor-this", `class A { #step() { this.helper() } helper(){} }`],
  ["priv-method-same-class-call", `class A { #step() { this.#other() } #other(){} }`],
  ["pub-method-actor", `class A { step() { target() } }\nfunction target(){}`],
  // 2. accessor actor
  ["class-getter-actor", `class A { get size(): number { return this.compute() } compute(): number { return 1 } }`],
  ["class-setter-actor", `class A { set size(v: number) { this.assign(v) } assign(v: number) {} }`],
  ["obj-getter-actor", `const o = { get size(){ return this.compute() }, compute(){ return 1 } }`],
  ["class-method-actor", `class A { size(): number { return this.compute() } compute(): number { return 1 } }`],
  // 3. type parameter shadowing a file symbol
  ["typeparam-shadow-fn", `interface T { x: number }\nfunction f<T>(v: T): T { return v }`],
  ["typeparam-shadow-class", `interface T { x: number }\nclass Box<T> { v: T }`],
  // 4. mapped type parameter
  ["mapped-param-no-file-symbol", `interface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  ["mapped-param-with-file-symbol", `const K = 1\ninterface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  ["mapped-param-with-iface-symbol", `interface K { z: string }\ninterface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  // 5. top-level function overloads
  ["fn-overloads", `function parse(a: string): number;\nfunction parse(a: number): string;\nfunction parse(a: any): any { return a }\nparse("x")`],
  ["fn-overloads-two-groups", `function a(x: string): string;\nfunction a(x: any): any { return x }\nfunction b(y: string): string;\nfunction b(y: any): any { return y }`],
  ["class-overloads", `class A { m(a: string): void; m(a: number): void; m(a: any) {} }`],
  // 6. declare global exports
  ["declare-global-jsx", `import type { VNode } from 'vue'\ndeclare global {\n  namespace JSX {\n    export interface Element extends VNode {}\n    export interface IntrinsicElements {}\n  }\n}`],
  ["real-namespace-export", `namespace N { export function f(){} }`],
  ["export-namespace-export", `export namespace M { export function g(){} }`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  EXP:", JSON.stringify(res.exports.map((e:any)=>({n:e.name,def:e.isDefault}))))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.localBinding?"[LB:"+r.metadata.bindingKind+"]":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join("\n        "))
}
