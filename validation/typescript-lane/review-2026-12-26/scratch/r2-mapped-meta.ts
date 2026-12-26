import { run } from "./probe"
for (const [n, s] of [
  ["mappedDeclK", `const K = 1\ninterface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`],
  ["mappedDeclP", `const P = 1\ninterface Foo { a: number }\ntype M = { [P in keyof Foo]: Foo[P] }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, r.source, "->", r.target, JSON.stringify(r.metadata))
}
