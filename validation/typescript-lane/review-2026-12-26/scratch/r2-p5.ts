import { run } from "./probe"
for (const [n, s] of [
  ["mappedNoDecl", `type M = { [K in keyof Foo]: Foo[K] }\ninterface Foo { a: number }`],
  ["mappedDeclK", `const K = 1\ntype M = { [K in keyof Foo]: Foo[K] }\ninterface Foo { a: number }`],
  ["mappedDeclP", `const P = 1\ntype M = { [P in keyof Foo]: Foo[P] }\ninterface Foo { a: number }`],
  ["inferX", `const X = 1\ntype U<T> = T extends Array<infer X> ? X : T`],
  ["inferNoDecl", `type U<T> = T extends Array<infer X> ? X : T`],
  ["fnTypeParam", `const T = 1\ntype Fn = <T>(x: T) => T`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.relationshipType ?? "", (r.metadata as any)?.localBinding ? "[LB:"+(r.metadata as any).bindingKind+"]" : "", (r.metadata as any)?.isTypeReference ? "[TR]" : "")
}
