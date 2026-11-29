// THE `decorates` RESIDUAL, BY NAMED CAUSE. For every decorates target the analyzer emits:
//   DECLARED-IN-CORPUS   some file declares it (`@interface X` / `class X`), so it CAN resolve
//   UNDECLARED-ANYWHERE  no file in the corpus declares it — the external/namespace class
//                        (Groovy AST transforms, Gradle, JUnit, Spring)
// Split by TARGET only, so the arithmetic is readable.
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

const declared = new Set<string>()
const counts = new Map<string, number>()
let edges = 0, files = 0
for (const r of REPOS) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gradle' '*.gvy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) {
    let src = ""
    try { src = readFileSync(`${CORPUS}/${r}/${rel}`, "utf8") } catch { continue }
    for (const m of src.matchAll(/@interface\s+([A-Za-z_][A-Za-z0-9_]*)/g)) declared.add(m[1])
    for (const m of src.matchAll(/(?:^|\n)\s*(?:public\s+|abstract\s+|final\s+)*class\s+([A-Za-z_][A-Za-z0-9_]*)/g)) declared.add(m[1])
    if (LIMIT > 0 && files >= LIMIT) continue
    files++
    const parser = new ParserClass(); parser.setLanguage(grammar)
    const tree = parser.parse(src)
    let res: any
    try { res = await analyzer.analyze(tree.rootNode, src, `${CORPUS}/${r}/${rel}`) } catch { continue }
    for (const x of res.relationships ?? []) {
      if (String(x.type) !== "decorates") continue
      edges++; counts.set(String(x.target), (counts.get(String(x.target)) ?? 0) + 1)
    }
    parser.delete?.()
  }
}
let hitDec = 0, hitUnd = 0
const und: Array<[string, number]> = []
for (const [n, c] of counts) { if (declared.has(n)) hitDec += c; else { hitUnd += c; und.push([n, c]) } }
und.sort((a, b) => b[1] - a[1])
console.log(`files analysed: ${files}   decorates edges: ${edges}   distinct targets: ${counts.size}`)
console.log(`  DECLARED in corpus : ${hitDec} edges (${(hitDec / edges * 100).toFixed(1)}%)`)
console.log(`  UNDECLARED anywhere: ${hitUnd} edges (${(hitUnd / edges * 100).toFixed(1)}%)  <- the namespace/external class`)
console.log(`\nALL ${und.length} UNDECLARED targets (descending), for the citation vocabulary:`)
for (const [n, c] of und) console.log(`  ${String(c).padStart(7)}  ${n}`)
