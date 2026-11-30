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
for (const [label, src] of [
  ["plain", "class A { <T> T f(T x) { x } }"],
  ["def  ", "class A { def <T> T f(T x) { x } }"],
] as Array<[string,string]>) {
  const p = new ParserClass(); p.setLanguage(grammar)
  const t = p.parse(src)
  const res = a.analyze(t.rootNode, src, "A.groovy")
  console.log(`\n=== ${label}: ${src}`)
  for (const s of (res.symbols ?? [])) {
    console.log(`   sym ${String(s.kind).padEnd(12)} ${String(s.name).padEnd(8)} returnType=${s.returnType ?? "-"} owner=${s.ownerName ?? "-"}`)
  }
}
