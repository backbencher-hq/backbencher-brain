import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)
// WHY does `def <T> T f()` sometimes emit and sometimes not? And which plain-form shapes are lost?
const CASES = [
  ["def + Closure param", "class A { def <T> T f(Map p = [:], Closure<T> b) { } }"],
  ["def + simple", "class A { def <T> T f(T x) { } }"],
  ["def, abstract-ish", "class A { abstract <T> T f(T x) }"],
  ["def multi-line", "class A {\n  def <T> T f(\n    T x\n  ) { }\n}"],
  ["plain, multiline params", "class A {\n  <T> T f(\n    T x\n  ) { }\n}"],
]
for (const [label, src] of CASES) {
  const t = parser.parse(src)
  const hasTP = /type_parameters/.test(t.rootNode.toString())
  console.log(`${label.padEnd(26)} hasError=${t.rootNode.hasError} type_parameters=${hasTP}`)
  if (!hasTP) console.log(`   ${t.rootNode.toString().slice(0,150)}`)
}
