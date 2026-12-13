// How many published targets contain NUL, and are they all the same compound-key class?
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"
const root = process.argv[2]!
const limit = Number(process.argv[3] ?? 300)
const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".php")) files.push(p)
  }
}
walk(root)
const byShape = new Map<string, number>()
let rels = 0
for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  for (const r of out?.relationships ?? []) {
    rels++
    const t = String(r.target ?? "")
    if (!t.includes("\u0000")) continue
    const parts = t.split("\u0000")
    const shape = `${r.type}:${parts.length}parts:${parts[0]}`
    byShape.set(shape, (byShape.get(shape) ?? 0) + 1)
  }
}
console.log(`files ${files.length} · relationships ${rels}`)
console.log(`NUL-bearing target shapes:`)
for (const [k, n] of [...byShape.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`  ${String(n).padStart(6)} ${k}`)
const tot = [...byShape.values()].reduce((a, b) => a + b, 0)
console.log(`total NUL-bearing targets: ${tot}`)
