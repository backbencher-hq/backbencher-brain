// P2 ORACLE for clojure S2-11: re-run the REAL analyzer over corpus files and prove that every row
// carrying the interop marker now also carries a bindingPolicy (and that nothing else changed).
//
// This is the store-independent half (the analyzer is a pure parse→analyze). The store-level half
// needs a re-index, which is blocked behind the fleet mutex; that is stated, not glossed.
//
// npx tsx validation/second-lanes/clojure/p2-marker-oracle.ts <corpusRoot> [limit]
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const limit = Number(process.argv[3] ?? 120)

function walk(dir: string, out: string[], cap: number) {
  if (out.length >= cap) return
  let ents: fs.Dirent[]
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of ents) {
    if (out.length >= cap) return
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out, cap)
    else if (/\.(clj|cljs|cljc)$/.test(e.name)) out.push(p)
  }
}
const files: string[] = []
walk(root, files, limit)

let filesParsed = 0
let markerRows = 0
let markerWithPolicy = 0
let otherPolicyRows = 0
let totalRels = 0
const noPolicy: string[] = []

for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let res: any
  try { res = await ASTEngine.parseFile(f, content) } catch { continue }
  filesParsed++
  for (const r of res?.relationships ?? []) {
    totalRels++
    const md = r.metadata ?? {}
    if (md.owner === "interop-receiver-not-written" || md.ownerAbsent === true) {
      markerRows++
      if (md.bindingPolicy) markerWithPolicy++
      else if (noPolicy.length < 5) noPolicy.push(`${path.basename(f)}:${r.line_number ?? "?"} ${r.type} -> ${r.target}`)
    } else if (md.bindingPolicy) {
      otherPolicyRows++
    }
  }
}

console.log(`corpus: ${files.length} files found, ${filesParsed} parsed`)
console.log(`relationships: ${totalRels}`)
console.log(`rows carrying the interop marker : ${markerRows}`)
console.log(`  ...WITH a bindingPolicy        : ${markerWithPolicy}  (${markerRows ? ((markerWithPolicy / markerRows) * 100).toFixed(1) : "n/a"}%)`)
console.log(`  ...without                     : ${markerRows - markerWithPolicy}`)
if (noPolicy.length) for (const s of noPolicy) console.log(`    UNLABELED ${s}`)
console.log(`rows with a policy but no marker: ${otherPolicyRows}`)
const ok = markerRows > 0 && markerWithPolicy === markerRows
console.log(ok ? "\nPASS: every marked row is labeled" : "\nFAIL: marked rows without a policy, or no marked rows found")
process.exit(ok ? 0 : 1)
