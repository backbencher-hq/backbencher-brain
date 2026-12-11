import { readdirSync, statSync, readFileSync } from "node:fs"
import { join } from "node:path"
const root = process.argv[2]
const limit = Number(process.argv[3] ?? 40)
function walk(d: string, out: string[]) {
  for (const e of readdirSync(d)) {
    const p = join(d, e)
    let s: any; try { s = statSync(p) } catch { continue }
    if (s.isDirectory()) { if (!/node_modules|\.git/.test(e)) walk(p, out) }
    else if (e.endsWith(".vue")) out.push(p)
  }
}
const files: string[] = []; walk(root, files); files.sort()
const eng: any = await import("../../../../src/ast/engine")
let filesWith = 0, rowsTotal = 0, rowsRelative = 0
const byModule = new Map<string, number>()
for (const f of files.slice(0, limit)) {
  const content = readFileSync(f, "utf8")
  let res: any
  try { res = await eng.ASTEngine.parseFile(f, content) } catch { continue }
  const rel = (res.relationships ?? []).filter((x: any) => x.type === "imports")
  // a row is "relative-respelled" when target is <mod>:<item> and mod starts with . or /
  const bad = rel.filter((x: any) => {
    const m = x.metadata?.module
    return typeof m === "string" && (m.startsWith(".") || m.startsWith("/")) && String(x.target).startsWith(m + ":")
  })
  if (bad.length) { filesWith++; rowsTotal += rel.length; rowsRelative += bad.length
    for (const b of bad) { const m = String(b.metadata.module); byModule.set(m, (byModule.get(m) ?? 0) + 1) } }
}
console.log(`files parsed=${Math.min(limit,files.length)}  files with relative-respelled imports=${filesWith}  rows=${rowsRelative}  total imports rows on those files=${rowsTotal}`)
console.log("top specifiers:", [...byModule.entries()].sort((a,b)=>b[1]-a[1]).slice(0,10))
