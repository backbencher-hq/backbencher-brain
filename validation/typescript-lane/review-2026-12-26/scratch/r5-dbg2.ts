import { run } from "./probe"
for (const [n, s] of [
  ["fnLocal", `class Foo {}\nfunction f(){ const b = get() as Foo }`],
  ["fnLocalUse", `class Foo {}\nfunction f(){ const b = get() as Foo; return b }`],
  ["fnAnnot", `class Foo {}\nfunction f(){ const b: Foo = make() }`],
  ["moduleCast", `class Foo {}\nconst b = get() as Foo`],
  ["cbCast", `class Foo {}\ntest("x", () => { const b = get() as Foo })`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("=== " + n)
  for (const r of res.relationships as any[]) if (r.type==="references" || r.type==="uses") console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
