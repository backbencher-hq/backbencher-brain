import { run } from "./probe"
import * as fs from "fs"
const src = `export const useNamespace = (block: string) => {
  const ns = (x: string) => x
  const b = (s = '') => ns(block + s)
  const m = (mod = '') => ns(mod)
  return { b, m }
}
`
const { res } = await run(src, "t.ts")
console.log("symbols:", (res.symbols as any[]).map(s=>`${s.kind}:${s.name}`).join(", "))
console.log("contains:", (res.relationships as any[]).filter(r=>r.type==="contains").map(r=>`${r.source}->${r.target}`).join(", ") || "-")
