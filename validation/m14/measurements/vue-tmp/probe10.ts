import { readdirSync, statSync } from "node:fs"
import { join, extname } from "node:path"
import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
import { writeFileSync } from "node:fs"
const ROOT = "/home/ishaq2321/bb_tests/repositories/element-plus"
function walk(d: string, out: string[] = []): string[] {
  for (const e of readdirSync(d)) {
    if (e === "node_modules" || e === ".git") continue
    const p = join(d, e); let st; try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out); else if (extname(p) === ".vue") out.push(p)
  }
  return out
}
const files = walk(ROOT)
// symbol names published by any .vue file
const decl = new Map<string, number>()
const rows: any[] = []
for (const f of files) {
  const r: any = await parseFile(f, ROOT)
  for (const s of r.symbols ?? []) if (s.name) decl.set(s.name, (decl.get(s.name) ?? 0) + 1)
  for (const rel of r.relationships ?? []) if (rel.type === "renders") {
    const md = rel.metadata ?? {}
    rows.push({ target: String(rel.target), file: f, line: rel.line, isComp: md.isComponentUsage === true, res: md.resolution ?? null, tag: md.tagAsWritten ?? null, bound: md.localBinding === true || md.importedBinding !== undefined })
  }
}
const cap = rows.filter(r => { const c = r.target[0] ?? ""; return c === c.toUpperCase() && c !== c.toLowerCase() })
const lower = rows.filter(r => { const c = r.target[0] ?? ""; return !(c === c.toUpperCase() && c !== c.toLowerCase()) })
const lowerDecl = lower.filter(r => decl.has(r.target) && (decl.get(r.target) ?? 0) === 1)
console.log(`rows=${rows.length} capitalized=${cap.length} lowercase=${lower.length}`)
console.log(`lowercase whose name is declared exactly once as a .vue symbol: ${lowerDecl.length}`)
console.log(`capitalized with isComponentUsage: ${cap.filter(r=>r.isComp).length}/${cap.length}`)
console.log(`capitalized bound (local/imported): ${cap.filter(r=>r.bound).length}`)
writeFileSync("/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-tmp/renders_rows.json", JSON.stringify(rows.slice(0,200000)))
writeFileSync("/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-tmp/vue_decl_counts.json", JSON.stringify(Object.fromEntries(decl)))
