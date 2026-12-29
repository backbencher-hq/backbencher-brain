import { run } from "./probe"
for (const [n, src] of [
  ["alias", `export const p = { a: 1 }\nexport type P = typeof p`],
  ["iface-prop", `export const p = { a: 1 }\nexport interface I { x: typeof p }`],
  ["class-field", `export const p = { a: 1 }\nexport class C { x: typeof p = p }`],
] as Array<[string,string]>) {
  const { res } = await run(src, "t.ts")
  const rows = (res.relationships as any[]).filter(r=>(r.type==="references"||r.type==="uses") && String(r.target)==="p")
  console.log("==", n, "->", rows.map(r=>`${r.type}:${r.source}`).join(", ") || "(none)")
}
