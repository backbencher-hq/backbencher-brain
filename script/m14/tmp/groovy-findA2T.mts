import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
await (wts.Parser ?? wts.default ?? wts).init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const mod: any = await import(`${ROOT}/src/ast/real-groovy-analyzer.ts`)
const a = new mod.RealGroovyAnalyzer()
const src = "class A { def <T> T f(T x) { x } }"
const p = new ParserClass(); p.setLanguage(grammar)
const t = p.parse(src)
const res = a.analyze(t.rootNode, src, "A.groovy")
for (const r of (res.relationships ?? [])) {
  if (String(r.target) === "T") console.log(JSON.stringify({ src: r.source, tgt: r.target, type: r.type, md: r.metadata, line: r.line_number }, null, 1))
}
