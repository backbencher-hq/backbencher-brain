import { readdirSync, statSync, readFileSync } from "node:fs"
import { join, extname } from "node:path"
import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"

const ROOT = "/home/ishaq2321/bb_tests/repositories/element-plus"
function walk(d: string, out: string[] = []): string[] {
  for (const e of readdirSync(d)) {
    if (e === "node_modules" || e === ".git") continue
    const p = join(d, e)
    let st; try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out)
    else if (extname(p) === ".vue") out.push(p)
  }
  return out
}
// names declared as SYMBOLS in any .vue file
const byName = new Map<string, string[]>()
const files = walk(ROOT)
let fallback = 0, hasErr = 0, threw = 0
for (const f of files) {
  try {
    const r: any = await parseFile(f, ROOT)
    if (r.fallback === true) fallback++
    for (const s of r.symbols ?? []) {
      if (!s.name) continue
      const arr = byName.get(s.name) ?? []
      if (arr.length < 4) arr.push(f)
      byName.set(s.name, arr)
    }
  } catch { threw++ }
}
console.log(`files=${files.length} distinctSymbolNames=${byName.size} fallback=${fallback} threw=${threw}`)
// tail names
const fs = readFileSync("/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-calls-tails-names-2026-12-02.txt","utf8").trim().split("\n")
let declaredInVue = 0
const examples: string[] = []
for (const n of fs) if (byName.has(n)) { declaredInVue++; if (examples.length < 15) examples.push(n) }
console.log(`tailNames=${fs.length} declaredAsSymbolInSomeVueFile=${declaredInVue}`)
console.log("examples:", examples.join(", "))
