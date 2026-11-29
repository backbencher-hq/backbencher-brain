import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)
// WHERE does type_parameters sit for a generic METHOD, and what is its parent?
for (const [label, src] of [
  ["generic method in class", "class A { def <T> T id(T x) { x } }"],
  ["generic method script", "def <T> T id(T x) { x }"],
  ["generic ctor", "class A { def <T> A(T x) { } }"],
] as Array<[string, string]>) {
  const t = parser.parse(src)
  console.log(`\n=== ${label}`)
  const walk = (n: any, d = 0, parent: any = null) => {
    if (n.type === "type_parameters") {
      console.log(`  type_parameters parent=${parent?.type} text=${JSON.stringify(n.text)}`)
      // what symbol-kind node is the grandparent?
      console.log(`  parent text=${JSON.stringify(parent?.text?.slice(0,60))}`)
    }
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1, n)
  }
  walk(t.rootNode)
}
