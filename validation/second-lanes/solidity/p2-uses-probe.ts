// What ARE the solidity `uses` targets that the census calls BINDABLE-SAME-FILE?
// If the name is declared in the same file and the resolver still refuses it, either the resolver is
// missing an arm or the refusal is right for a reason the census cannot see.
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const limit = Number(process.argv[3] ?? 80)
const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".sol")) files.push(p)
  }
}
walk(root)

const SHOW = 14
let shown = 0
for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  const declared = new Set<string>((out?.symbols ?? []).map((s: any) => String(s.name ?? "")))
  for (const r of out?.relationships ?? []) {
    if (String(r.type) !== "uses") continue
    const t = String(r.target ?? "")
    if (!t || !declared.has(t)) continue
    // it IS declared in this file — show what the analyzer said about it
    const md = r.metadata ?? {}
    console.log(
      `${path.basename(f)}:${r.line_number}  target=${JSON.stringify(t)}\n` +
        `    md=${JSON.stringify(md).slice(0, 220)}`
    )
    if (++shown >= SHOW) break
  }
  if (shown >= SHOW) break
}
console.log(`\nshown ${shown} same-file 'uses' rows whose target IS declared in that file`)
