import { run } from "./probe"
// Which rows exist for type-usage-graph before any dedupe? Inspect main-pass emitted refs
for (const [n, s] of [
  ["fnCast", `class Foo {}\nfunction f(){ const b = get() as Foo; return b }`],
  ["fnCastRival", `class Foo {}\nclass Bar { m(): Foo { return null as any } }\nfunction f(){ const b = get() as Foo; return b }`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("=== " + n)
  for (const r of res.relationships as any[]) if (r.type==="references") console.log("  ", r.source, "->", r.target, JSON.stringify(r.metadata))
}
