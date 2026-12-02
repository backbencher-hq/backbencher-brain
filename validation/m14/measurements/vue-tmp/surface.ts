import { readdirSync, statSync } from "node:fs"
import { join, extname } from "node:path"
import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
import { writeFileSync } from "node:fs"
const ROOT = "/home/ishaq2321/bb_tests/repositories"
function walk(d: string, out: string[] = []): string[] {
  for (const e of readdirSync(d)) {
    if (e === "node_modules" || e === ".git") continue
    const p = join(d, e); let st; try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out); else if (extname(p) === ".vue") out.push(p)
  }
  return out
}
const byKinds: Record<string, number> = {}
const markers: Record<string, number> = {}
const names: Record<string, number> = {}
let files = 0, rels = 0, syms = 0
const files2 = walk(ROOT)
for (const f of files2) {
  files++
  const r: any = await parseFile(f, ROOT)
  for (const s of r.symbols ?? []) {
    syms++
    const k = String(s.kind)
    byKinds[k] = (byKinds[k] ?? 0) + 1
    const md = s.metadata ?? {}
    for (const key of Object.keys(md)) markers[key] = (markers[key] ?? 0) + 1
    const n = String(s.name ?? "")
    if (n.startsWith("use")) names["composable_like:" + (names["composable_like:total"] = (names["composable_like:total"] ?? 0)) && 1]
  }
  for (const rel of r.relationships ?? []) {
    rels++
    const md = rel.metadata ?? {}
    for (const key of Object.keys(md)) markers[key] = (markers[key] ?? 0) + 1
  }
}
console.log(`files=${files} symbols=${syms} relationships=${rels}`)
console.log("SYMBOL KINDS:", JSON.stringify(byKinds, null, 0))
writeFileSync("/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-tmp/kinds_markers.json", JSON.stringify({ byKinds, markers, files, syms, rels }, null, 1))
