import { run } from "./probe"
for (const [n, s] of [
  ["tpShadowFn", `interface T { x: number }\nfunction f<T>(v: T): T { return v }`],
  ["tpShadowClass", `interface T { x: number }\nclass Box<T> { v: T }`],
  ["tpShadowIface", `interface T { x: number }\ninterface I<T> { v: T }`],
  ["tpNoShadow", `interface U { x: number }\nfunction f<T>(v: T): T { return v }`],
  ["mappedK", `const K = 1\ninterface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  ["mappedKNoDecl", `interface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  ["inferX", `const X = 1\ntype U<T> = T extends Array<infer X> ? X : T`],
  ["mappedNoKDecl", `interface K { z: string }\ninterface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.relationshipType ?? "", (r.metadata as any)?.localBinding ? "[LB:"+(r.metadata as any).bindingKind+"]" : "", (r.metadata as any)?.isTypeReference ? "[TR]" : "")
}
