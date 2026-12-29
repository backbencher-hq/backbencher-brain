import { run } from "./probe"
for (const [n, src] of [
  ["in-fn", `interface Baz { a: number }\nconst qux = 1\nexport function f(){ const w = wrap<Baz>(qux); return w }`],
  ["module", `interface Baz { a: number }\nconst qux = 1\nconst w = wrap<Baz>(qux)`],
] as Array<[string,string]>) {
  const { res } = await run(src, "t.ts")
  console.log(n, "analyzer refs:", (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}`).join(", ")||"-")
}
