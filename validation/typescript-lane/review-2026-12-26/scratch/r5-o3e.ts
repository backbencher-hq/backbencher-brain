import { run } from "./probe"
for (const [n, s] of [
  ["fnLocal", `class Foo {}\nfunction f(){ const b = get() as Foo; return b }`],
  ["cbLocal", `class Foo {}\ntest("x", () => { const b = get() as Foo; return b })`],
  ["moduleLocal", `class Foo {}\nconst b = get() as Foo`],
  ["fnAnnotLocal", `class Foo {}\nfunction f(){ const b: Foo = make(); return b }`],
  ["cbAnnotLocal", `class Foo {}\ntest("x", () => { const b: Foo = make(); return b })`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("=== " + n, "| syms:", res.symbols.map((x:any)=>x.name).join(","), "|", (res.relationships as any[]).filter(x=>x.type==="references"&&["Foo"].includes(x.target)).map(x=>`${x.source}->${x.target}(${(x.metadata as any)?.relationshipType})`).join(" | "))
}
