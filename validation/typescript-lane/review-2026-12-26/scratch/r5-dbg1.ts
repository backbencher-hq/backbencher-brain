import { run } from "./probe"
for (const [n, s] of [
  ["fnLocal", `class Foo {}\nfunction f(){ const b = get() as Foo }`],
  ["fnLocalUse", `class Foo {}\nfunction f(){ const b = get() as Foo; return b }`],
  ["fnAnnot", `class Foo {}\nfunction f(){ const b: Foo = make() }`],
  ["moduleCast", `class Foo {}\nconst b = get() as Foo`],
  ["cbCast", `class Foo {}\ntest("x", () => { const b = get() as Foo })`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("=== " + n, (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}:${(r.metadata as any)?.relationshipType}`).join(" | ") || "-")
}
