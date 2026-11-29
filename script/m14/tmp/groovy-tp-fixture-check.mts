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
const file = process.argv[2]
const src = readFileSync(file, "utf8")
const p = new ParserClass(); p.setLanguage(grammar)
const t = p.parse(src)
console.log("parse errors:", t.rootNode.hasError ? "YES" : "no")
const res = a.analyze(t.rootNode, src, file)
for (const s of (res.symbols ?? [])) {
  if (s.metadata?.isTypeParameter) {
    console.log(`  TP ${s.name} kind=${s.kind} owner=${s.ownerName} declaredOn=${s.metadata.declaredOn} bound=${s.metadata.bound ?? "-"} line=${s.range?.startLine}`)
  }
}
