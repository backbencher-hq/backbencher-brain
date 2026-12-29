import { run } from "./probe"
for (const [n, src] of [
  ["type-alias", `export const p = { a: 1 }\nexport type T = typeof p`],
  ["interface-prop", `export const p = { a: 1 }\nexport interface I { x: typeof p }`],
  ["iface-method-ret", `export const p = { a: 1 }\nexport interface I { m(): typeof p }`],
  ["module-var", `export const p = { a: 1 }\nexport const q: typeof p = p`],
  ["fn-local-var", `export const p = { a: 1 }\nexport function f() { const q: typeof p = p; return q }`],
  ["class-field", `export const p = { a: 1 }\nexport class C { x: typeof p = p }`],
  ["param", `export const p = { a: 1 }\nexport function f(x: typeof p) { return x }`],
  ["generic-arg", `export const p = { a: 1 }\nexport const q: Array<typeof p> = [p]`],
] as Array<[string,string]>) {
  const { res } = await run(src, "t.ts")
  const rows = (res.relationships as any[]).filter(r=>String(r.target)==="p" && (r.type==="uses"||r.type==="references"))
  const uses = rows.filter(r=>r.type==="uses").map(r=>r.source)
  const refs = rows.filter(r=>r.type==="references").map(r=>r.source)
  console.log(n.padEnd(18), "uses:", uses.join(",")||"-", "| refs:", refs.join(",")||"-")
}
