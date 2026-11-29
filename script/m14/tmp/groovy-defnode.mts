import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)
const t = parser.parse("class A { def <T> T f(T x) { x } }")
const walk = (n: any, d = 0) => {
  console.log(`${"  ".repeat(d)}${n.type} text=${JSON.stringify(n.text.slice(0,40))}`)
  for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1)
}
walk(t.rootNode)
