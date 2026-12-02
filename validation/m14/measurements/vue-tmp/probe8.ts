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
for (const f of walk(ROOT)) {
  const r: any = await parseFile(f, ROOT)
  for (const rel of r.relationships ?? []) {
    if (rel.type !== "renders") continue
    const t = String(rel.target)
    const first = t[0] ?? ""
    if (first === first.toUpperCase() && first !== first.toLowerCase()) continue
    const md = rel.metadata ?? {}
    console.log(`${t.padEnd(18)} ${f.replace(ROOT,"")}:${rel.line}  tag=${md.tagAsWritten ?? md.jsxElement ?? "-"} res=${md.resolution ?? "-"} ns=${md.namespace ?? "-"}`)
  }
}
