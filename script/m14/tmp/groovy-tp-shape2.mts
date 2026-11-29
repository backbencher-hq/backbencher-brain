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
  ["multiple+bound", "class Pair<K, V extends Number> { }"],
  ["generic method", "def <T> T identity(T x) { x }"],
  ["generic method bounded", "def <T extends Number> T sum(T a, T b) { a }"],
]
for (const [label, src] of CASES) {
  const tree = parser.parse(src)
  console.log(`\n=== ${label}`)
  const find = (n: any): any => {
    if (n.type === "type_parameters") return n
    for (let i = 0; i < n.namedChildCount; i++) { const r = find(n.namedChild(i)); if (r) return r }
    return null
  }
  const tps = find(tree.rootNode)
  if (!tps) { console.log("  NO type_parameters"); continue }
  for (let i = 0; i < tps.namedChildCount; i++) {
    const tp = tps.namedChild(i)
    console.log(`  [${i}] ${tp.type} text=${JSON.stringify(tp.text)}  namedChildCount=${tp.namedChildCount}`)
    for (const f of ["name", "bound", "type", "typeBound"]) {
      const c = tp.childForFieldName?.(f)
      if (c) console.log(`       field[${f}] -> ${c.type} ${JSON.stringify(c.text)}`)
    }
    for (let j = 0; j < tp.namedChildCount; j++) {
      const c = tp.namedChild(j)
      console.log(`       child[${j}] ${c.type} ${JSON.stringify(c.text)}`)
      // one more level for the bound
      for (let k = 0; k < c.namedChildCount; k++) {
        const g = c.namedChild(k)
        console.log(`         grandchild[${k}] ${g.type} ${JSON.stringify(g.text)}`)
      }
    }
  }
}
