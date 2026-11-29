// WHAT ARE THE `decorates` TARGETS, counted from the ANALYZER's own emission (not a regex over text).
// This is the decorates analogue of the gate's marker table: it names the cause of the residual.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPOS = ["grails-core", "geb", "graphql-java"]
const LIMIT = Number(process.env.LIMIT ?? "0")

const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const mod: any = await import(`${ROOT}/src/ast/real-groovy-analyzer.ts`)
const analyzer = new mod.RealGroovyAnalyzer()
const ctor: any = analyzer?.constructor
if (typeof ctor?.setGrammar === "function") { try { ctor.setGrammar((grammar as any), (ParserClass as any)) } catch {} }

const counts = new Map<string, number>()
let edges = 0, files = 0
for (const r of REPOS) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gradle' '*.gvy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) {
    if (LIMIT > 0 && files >= LIMIT) break
    let src = ""
    try { src = readFileSync(`${CORPUS}/${r}/${rel}`, "utf8") } catch { continue }
    files++
    const parser = new ParserClass()
    parser.setLanguage(grammar)
    const tree = parser.parse(src)
    let res: any
    try { res = await analyzer.analyze(tree.rootNode, src, `${CORPUS}/${r}/${rel}`) } catch { continue }
    for (const x of res.relationships ?? []) {
      if (String(x.type) !== "decorates") continue
      edges++
      counts.set(String(x.target), (counts.get(String(x.target)) ?? 0) + 1)
    }
    parser.delete?.()
  }
}
const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1])
console.log(`files analysed: ${files}   decorates edges: ${edges}   distinct targets: ${sorted.length}`)
console.log(`top 40 targets:`)
for (const [n, c] of sorted.slice(0, 40)) console.log(`  ${String(c).padStart(7)}  ${n}`)
console.log(`\ncoverage of top 40: ${(sorted.slice(0, 40).reduce((a, [, c]) => a + c, 0) / edges * 100).toFixed(1)}%`)
