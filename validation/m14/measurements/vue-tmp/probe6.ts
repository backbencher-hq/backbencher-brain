import { readdirSync, statSync, readFileSync } from "node:fs"
import { join, extname } from "node:path"
import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const ROOT = "/home/ishaq2321/bb_tests/repositories/element-plus"
function walk(d: string, out: string[] = []): string[] {
  for (const e of readdirSync(d)) {
    if (e === "node_modules" || e === ".git") continue
    const p = join(d, e); let st; try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out); else if (extname(p) === ".vue") out.push(p)
  }
  return out
}
const byName = new Map<string, Set<string>>()
for (const f of walk(ROOT)) {
  const r: any = await parseFile(f, ROOT)
  for (const s of r.symbols ?? []) {
    if (!s.name) continue
    const s2 = byName.get(s.name) ?? new Set(); s2.add(f); byName.set(s.name, s2)
  }
}
const out: Record<string, number> = {}
for (const [n, fs] of byName) out[n] = fs.size
import { writeFileSync } from "node:fs"
writeFileSync("/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-tmp/vue_symbol_files.json", JSON.stringify(out))
console.log("names:", Object.keys(out).length)
