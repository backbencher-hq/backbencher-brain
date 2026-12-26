import { run } from "./probe"
for (const [n, s] of [
  ["typeAliasTP", `const A = 1\ntype Pair<A> = [A, A]`],
  ["conditional", `type IsString<T> = T extends string ? true : false`],
  ["infer", `type Unwrap<T> = T extends Array<infer U> ? U : T`],
  ["mapped", `const K = 1\ntype M = { [K in keyof Foo]: Foo[K] }\ninterface Foo { a: number }`],
  ["genericFn", `interface T { x: number }\nfunction f<T>(v: T): T { return v }`],
  ["genericClass", `interface T { x: number }\nclass Box<T> { v: T }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.relationshipType ?? "", (r.metadata as any)?.localBinding ? "[LB:"+(r.metadata as any).bindingKind+"]" : "")
}
