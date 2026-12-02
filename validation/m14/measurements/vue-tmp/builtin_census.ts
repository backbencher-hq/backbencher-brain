import { readdirSync, statSync } from "node:fs"
import { join, extname } from "node:path"
import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const ROOT = "/home/ishaq2321/bb_tests/repositories"
function walk(d: string, out: string[] = []): string[] {
  for (const e of readdirSync(d)) {
    if (e === "node_modules" || e === ".git") continue
    const p = join(d, e); let st; try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out); else if (extname(p) === ".vue") out.push(p)
  }
  return out
}
const BUILTINS = new Set(["Component","Transition","TransitionGroup","KeepAlive","Teleport","Suspense","Fragment"])
const hits: any[] = []
let total = 0
for (const f of walk(ROOT)) {
  const r: any = await parseFile(f, ROOT)
  for (const rel of r.relationships ?? []) {
    if (rel.type !== "renders") continue
    total++
    if (BUILTINS.has(String(rel.target))) hits.push({ target: rel.target, file: f })
  }
}
console.log(`renders total=${total}  PASCAL-CASE BUILTIN TARGETS=${hits.length}`)
const byT: Record<string, number> = {}
for (const h of hits) byT[h.target] = (byT[h.target] ?? 0) + 1
console.log("by target:", JSON.stringify(byT))
const byRepo: Record<string, number> = {}
for (const h of hits) { const rp = h.file.split("/repositories/")[1].split("/")[0]; byRepo[rp] = (byRepo[rp] ?? 0) + 1 }
console.log("by repo:", JSON.stringify(byRepo))
const files = new Set(hits.map(h => h.file))
console.log("distinct files affected:", files.size)
for (const f of [...files].slice(0,12)) console.log("  ", f.split("/repositories/")[1])
