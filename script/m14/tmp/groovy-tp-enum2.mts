import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)
for (const src of ["enum E { A }", "enum E implements I { A }", "enum E<T> { A }", "enum E { A; }"]) {
  const t = parser.parse(src)
  console.log(`${JSON.stringify(src).padEnd(30)} -> ${t.rootNode.hasError ? "PARSE ERROR" : "ok"}`)
  console.log("   ", t.rootNode.toString().slice(0, 150))
}
