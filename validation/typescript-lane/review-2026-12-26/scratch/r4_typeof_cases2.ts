import { run } from "./probe"
for (const [n, src] of [
  ["alias", `export const p = { a: 1 }\nexport type P = typeof p`],
  ["class-field", `export const p = { a: 1 }\nexport class C { x: typeof p = p }`],
  ["param", `export const p = { a: 1 }\nexport function f(x: typeof p) { return x }`],
  ["iface-prop", `export const p = { a: 1 }\nexport interface I { x: typeof p }`],
  ["merge-expr", `export const p = { a: 1 }\nexport const q: typeof p & { b: number } = p`],
  ["return-type", `export const p = { a: 1 }\nexport function f(): typeof p { return p }`],
] as Array<[string,string]>) {
  const { res } = await run(src, "t.ts")
  const rows = (res.relationships as any[]).filter(r=>r.type==="uses" && String(r.target)==="p")
  console.log(n.padEnd(14), rows.map(r=>`${r.source}(${r.metadata?.declaredTypeRole??"-"})`).join(", ") || "(no uses->p)")
}
