// PROBE the pinned groovy wasm's actual type-parameter shapes — do NOT copy another lane's answer.
// Swift's lesson: `childForFieldName("name")` returned the BOUND, and the field was truthy, so a
// fallback behind `if (!nameNode)` never ran.
import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)

const CASES: Array<[string, string]> = [
  ["simple", "class Box<T> { }"],
  ["bounded extends", "class Box<T extends Comparable> { }"],
  ["multiple", "class Pair<K, V> { }"],
  ["wildcard extends", "class Holder<? extends Foo> { }"],
  ["generic method", "def <T> T identity(T x) { x }"],
  ["generic interface", "interface Repo<T> { T find() }"],
  ["generic enum", "enum E<T> { A }"],
  ["trait generic", "trait T1<A> { }"],
]
for (const [label, src] of CASES) {
  const tree = parser.parse(src)
  console.log(`\n=== ${label}: ${src}`)
  const walk = (n: any, d = 0) => {
    if (d > 5) return
    if (/type_parameter/.test(n.type) || /type_parameters|type_arguments/.test(n.type)) {
      console.log(`${"  ".repeat(d)}${n.type}  text=${JSON.stringify(n.text)}`)
      for (const f of ["name", "bound", "type"]) {
        const c = n.childForFieldName?.(f)
        if (c) console.log(`${"  ".repeat(d)}  field[${f}] -> ${c.type} ${JSON.stringify(c.text)}`)
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        console.log(`${"  ".repeat(d)}  child[${i}] ${c.type} ${JSON.stringify(c.text)}`)
      }
      return
    }
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1)
  }
  walk(tree.rootNode)
}
