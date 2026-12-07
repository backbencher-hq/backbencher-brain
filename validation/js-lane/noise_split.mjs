import { readFileSync } from "node:fs"
import * as path from "node:path"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const src = readFileSync(path.join(ROOT, "src/ast/pool-worker.ts"), "utf8")
const m = src.match(/for \(const n of \[\s*([\s\S]*?)\]\s*\) \{\s*NOISE_TARGET_FAMILIES\[n\] = JS_FAMILY_LANGUAGES/)
const NOISE = new Set([...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]).concat(["setUp","tearDown","beforeEach","afterEach"]))
const files = readFileSync(path.join(ROOT, ".tmp-js-lane/js_files.txt"), "utf8").split(/\n/).filter(Boolean)
let total = 0, withSep = 0, withoutSep = 0
const lost = []
for (const rel of files) {
  const abs = path.join(ROOT, rel); const root = path.dirname(abs)
  let r = null
  try { r = await parseFile(abs, root, { projectRoot: root, admittedExtensions: ["js","jsx","mjs","cjs"] }) } catch { continue }
  for (const x of r?.relationships ?? []) {
    const md = x.metadata ?? {}
    const t = String(x.target ?? "")
    const isIdentifierSite = md.bareRead === true || md.chainRoot === true || md.callReceiver === true
    if (!isIdentifierSite || md.isFieldAccess !== true) continue
    const leaf = t.split("\u0000").pop()
    if (!NOISE.has(leaf)) continue
    total++
    if (t.includes("\u0000")) withSep++
    else { withoutSep++; lost.push({ rel, line: x.line_number, leaf, keys: Object.keys(md) }) }
  }
}
console.log(JSON.stringify({ total, withSep, withoutSep, lost }, null, 1))
