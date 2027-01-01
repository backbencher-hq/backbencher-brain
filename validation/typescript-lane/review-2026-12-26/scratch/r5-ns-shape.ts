import { run } from "./probe"
for (const [n, src] of [
  ["shorthand-return", `export const useNS = (block: string) => {
    const b = (s = '') => block + s
    const e = (s = '') => block + '-' + s
    return { b, e }
  }`],
  ["shorthand-return-fn", `export function useNS(block: string) {
    const b = (s = '') => block + s
    return { b }
  }`],
  ["const-return", `export const useNS = (block: string) => {
    const o = { b: (s = '') => block + s }
    return o
  }`],
] as Array<[string,string]>) {
  const { res } = await run(src, "t.ts")
  console.log("==", n)
  console.log("   symbols:", (res.symbols as any[]).map(s=>`${s.kind}:${s.name}`).join(", "))
  console.log("   contains:", (res.relationships as any[]).filter(r=>r.type==="contains").map(r=>`${r.source}->${r.target}`).join(", ") || "-")
  console.log("   exports:", (res.relationships as any[]).filter(r=>r.type==="exports").map(r=>`${r.source}->${r.target}`).join(", ") || "-")
}
