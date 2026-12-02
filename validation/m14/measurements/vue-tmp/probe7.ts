import { readdirSync, statSync } from "node:fs"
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
const byTarget = new Map<string, number>()
const HTML = new Set("div span p a ul li ol table tr td th thead tbody img input button form label select option textarea h1 h2 h3 h4 h5 h6 section header footer main nav aside article pre code blockquote hr br strong em b i small sub sup svg path circle rect line g defs use 2".split(" "))
let total = 0, lower = 0, upper = 0
const lowerTargets = new Map<string, number>(), upperTargets = new Map<string, number>()
for (const f of walk(ROOT)) {
  const r: any = await parseFile(f, ROOT)
  for (const rel of r.relationships ?? []) {
    if (rel.type !== "renders") continue
    total++
    const t = String(rel.target)
    const first = t[0] ?? ""
    const isCap = first === first.toUpperCase() && first !== first.toLowerCase()
    if (isCap) { upper++; upperTargets.set(t, (upperTargets.get(t) ?? 0) + 1) }
    else { lower++; lowerTargets.set(t, (lowerTargets.get(t) ?? 0) + 1) }
    byTarget.set(t, (byTarget.get(t) ?? 0) + 1)
  }
}
console.log(`renders total=${total}  capitalized=${upper}  lowercase=${lower}`)
console.log("\n=== LOWERCASE targets (markup?) top 40 ===")
console.log([...lowerTargets.entries()].sort((a,b)=>b[1]-a[1]).slice(0,40).map(([k,v])=>`${k}:${v}`).join(" "))
const inHtml = [...lowerTargets.keys()].filter(k=>HTML.has(k))
console.log(`\nlowercase targets that are HTML tag names: ${inHtml.length} distinct of ${lowerTargets.size}`)
const notHtml = [...lowerTargets.keys()].filter(k=>!HTML.has(k))
console.log(`lowercase targets NOT in my HTML list (${notHtml.length}): ${notHtml.slice(0,40).join(" ")}`)
