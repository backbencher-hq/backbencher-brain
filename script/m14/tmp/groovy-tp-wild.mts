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
  ["class wildcard extends", "class Holder<? extends Foo> { }"],
  ["field wildcard", "class A { List<? extends Foo> xs }"],
  ["method ret wildcard", "class A { List<? super T> f() { } }"],
  ["bound is a wildcard", "class Box<T extends ?> { }"],
  ["err recovery", "class Box<T extends> { }"],
]
for (const [label, src] of CASES) {
  const t = parser.parse(src)
  console.log(`\n=== ${label}: ${src}`)
  const walk = (n: any, d = 0) => {
    if (/type_parameter|wildcard|type_arguments/.test(n.type)) {
      console.log(`${"  ".repeat(d)}${n.type} ${JSON.stringify(n.text)}`)
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        console.log(`${"  ".repeat(d)}  child[${i}] ${c.type} ${JSON.stringify(c.text)}`)
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1)
  }
  walk(t.rootNode)
}
