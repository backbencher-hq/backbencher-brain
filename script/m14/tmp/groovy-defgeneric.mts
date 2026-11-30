import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)
const CASES = [
  "class A { def <T> T id(T x) { x } }",
  "class A { def <T> T waitFor(Map params = [:], Closure<T> block) { } }",
  "class A {\n    def <T> T id(T x) { x }\n}",
]
for (const src of CASES) {
  const t = parser.parse(src)
  const hasTP = /type_parameters/.test(t.rootNode.toString())
  console.log(`\n${JSON.stringify(src).slice(0,70)}`)
  console.log(`  hasError=${t.rootNode.hasError}  has type_parameters=${hasTP}`)
  console.log(`  sexpr: ${t.rootNode.toString().slice(0, 260)}`)
}
