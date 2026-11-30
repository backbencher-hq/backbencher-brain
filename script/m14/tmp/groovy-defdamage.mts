import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const mod: any = await import(`${ROOT}/src/ast/real-groovy-analyzer.ts`)
const a = new mod.RealGroovyAnalyzer()
const CASES: Array<[string,string]> = [
  ["plain  <T> T f(T x)", "class A { <T> T f(T x) { x } }"],
  ["def    def <T> T f(T x)", "class A { def <T> T f(T x) { x } }"],
]
for (const [label, src] of CASES) {
  const p = new ParserClass(); p.setLanguage(grammar)
  const t = p.parse(src)
  const res = a.analyze(t.rootNode, src, "A.groovy")
  console.log(`\n=== ${label}`)
  for (const s of (res.symbols ?? [])) {
    console.log(`   sym ${String(s.kind).padEnd(11)} ${s.name.padEnd(6)} genericParams=${JSON.stringify(s.genericParameters)} isTP=${s.metadata?.isTypeParameter ?? false}`)
  }
  for (const r of (res.relationships ?? [])) console.log(`   rel ${String(r.type).padEnd(11)} ${r.source} -> ${r.target}`)
  console.log(`   sexpr: ${t.rootNode.toString().slice(0,300)}`)
}
