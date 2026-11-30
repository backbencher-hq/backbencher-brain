// CAN THE MISPARSE BE DETECTED AND REPAIRED FROM THE NODE TREE ALONE?
// The shape is unmistakable: a `field_declaration` whose declared TYPE is a generic_type whose
// type_identifier is the literal text "def". No Groovy program declares a type named `def`.
import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)
const CASES: Array<[string,string]> = [
  ["def-form generic method", "class A { def <T> T f(T x) { x } }"],
  ["REAL field of type def<T>?", "class A { def<T> xs }"],
  ["def field (normal)", "class A { def name }"],
  ["def field typed", "class A { def String name }"],
]
for (const [label, src] of CASES) {
  const t = parser.parse(src)
  console.log(`\n=== ${label}: ${src}`)
  const walk = (n: any, d = 0) => {
    if (n.type === "field_declaration" || n.type === "constructor_declaration") {
      console.log(`${"  ".repeat(d)}${n.type} text=${JSON.stringify(n.text)}`)
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        console.log(`${"  ".repeat(d)}  ${c.type} ${JSON.stringify(c.text.slice(0,30))}`)
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1)
  }
  walk(t.rootNode)
}
