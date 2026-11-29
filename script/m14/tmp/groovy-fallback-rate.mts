// THE FALLBACK RATE. A file that fails to parse falls back and emits SUCCESSFUL edges at confidence
// 0.4/0.5 (pool-worker.ts:458/:484) while reporting filesFailed: 0 — no gate can see it. The only
// honest measure is: parse every admitted file and count (a) trees with ERROR nodes, (b) trees with
// MISSING nodes, (c) files where analyze() throws.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const LIMIT = Number(process.env.LIMIT ?? "800")
const wts: any = await import("web-tree-sitter")
await (wts.Parser ?? wts.default ?? wts).init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const mod: any = await import(`${ROOT}/src/ast/real-groovy-analyzer.ts`)
const a = new mod.RealGroovyAnalyzer()
const files: string[] = []
for (const r of ["grails-core", "geb", "graphql-java"]) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gvy' '*.gradle'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) files.push(`${CORPUS}/${r}/${rel}`)
}
files.sort((x, y) => x.localeCompare(y))
const slice = files.slice(0, LIMIT)
let err = 0, missing = 0, threw = 0, clean = 0
const errFiles: string[] = []
const missingFiles: string[] = []
for (const f of slice) {
  let src = ""; try { src = readFileSync(f, "utf8") } catch { continue }
  const p = new ParserClass(); p.setLanguage(grammar)
  const t = p.parse(src)
  if (t.rootNode.hasError) { err++; if (errFiles.length < 5) errFiles.push(f.split("/repositories/")[1]) }
  else clean++
  let m = 0
  const walk = (n: any) => { if (n.isMissing) m++; for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i)) }
  walk(t.rootNode)
  if (m > 0) { missing++; if (missingFiles.length < 5) missingFiles.push(f.split("/repositories/")[1]) }
  try { a.analyze(t.rootNode, src, f) } catch { threw++ }
  p.delete?.()
}
console.log(`files parsed: ${slice.length}`)
console.log(`  clean trees (no ERROR)     : ${clean} (${(clean/ slice.length*100).toFixed(2)}%)`)
console.log(`  trees WITH ERROR nodes     : ${err} (${(err/ slice.length*100).toFixed(2)}%)`)
console.log(`  trees with MISSING nodes   : ${missing} (${(missing/ slice.length*100).toFixed(2)}%)`)
console.log(`  analyze() threw            : ${threw}`)
if (errFiles.length) console.log(`  error samples: ${errFiles.join(" | ")}`)
if (missingFiles.length) console.log(`  missing samples: ${missingFiles.join(" | ")}`)
