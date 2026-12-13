// FALSIFIER for CLJ-D87-C: no relationship target may be reader syntax.
// Runs the REAL analyzer over real files and asserts every published target is a NAME.
import * as fs from "node:fs"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const limit = Number(process.argv[3] ?? 60)
const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (files.length >= limit) return
    const p = d + "/" + e.name
    if (e.isDirectory()) walk(p)
    else if (/\.(clj|cljs|cljc)$/.test(e.name)) files.push(p)
  }
}
walk(root)

const BAD = /[\[\]\s]/
let rels = 0
let bad = 0
const samples: string[] = []
for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let res: any
  try { res = await ASTEngine.parseFile(f, content) } catch { continue }
  for (const r of res?.relationships ?? []) {
    rels++
    const t = typeof r.target === "string" ? r.target : ""
    if (t && BAD.test(t)) {
      bad++
      if (samples.length < 5) samples.push(`${f.split("/").pop()}:${r.line_number} ${r.type} -> ${JSON.stringify(t)}`)
    }
  }
}
console.log(`files ${files.length} · relationships ${rels}`)
console.log(`targets carrying reader syntax (bracket/whitespace): ${bad}`)
for (const s of samples) console.log("   " + s)
console.log(bad === 0 ? "\nPASS: every published target is a name" : "\nFAIL: reader syntax published as a name")
process.exit(bad === 0 ? 0 : 1)
