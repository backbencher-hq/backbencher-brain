import { run } from "./probe"
for (const [n, src] of [
  ["const-obj-method", `export const o = { m() { return 1 }, n: 2 }`],
  ["returned-obj", `export function f() { return { m() { return 1 }, n: 2 } }`],
  ["obj-satisfies", `interface C { m(): number }\nexport const o = { m() { return 1 } } satisfies C`],
] as Array<[string,string]>) {
  const { res } = await run(src, "t.ts")
  console.log("==", n, "symbols:", (res.symbols as any[]).map(s=>`${s.kind}:${s.name}`).join(","))
  console.log("   contains:", (res.relationships as any[]).filter(r=>r.type==="contains").map(r=>`${r.source}->${r.target}`).join(",") || "-")
}
