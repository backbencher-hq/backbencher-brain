// THE THREE ZEROS: renders / mixes_in / part_of. Three-part test per the brief:
//   (a) does the pinned grammar HAVE the node?  (b) does the analyzer READ the payload?
//   (c) is the construct common in the corpus, WITH A COUNT?
import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
await (wts.Parser ?? wts.default ?? wts).init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const p = new ParserClass(); p.setLanguage(grammar)
const CASES: Array<[string,string,string]> = [
  ["mixes_in", "@Mixin / trait use", "class A { }\nclass B extends A { }"],
  ["mixes_in", "@Delegate", "class A { @Delegate List items }"],
  ["mixes_in", "trait with", "trait T { }\nclass C implements T { }"],
  ["part_of", "part directive", "part 'x.groovy'"],
  ["renders", "markup builder", "class A { def f() { new groovy.xml.MarkupBuilder(w).html { } } }"],
]
for (const [type, label, src] of CASES) {
  const t = p.parse(src)
  const types = new Set<string>()
  const walk = (n: any) => { types.add(n.type); for (let i=0;i<n.namedChildCount;i++) walk(n.namedChild(i)) }
  walk(t.rootNode)
  console.log(`\n${type.padEnd(9)} ${label}`)
  console.log(`   hasError=${t.rootNode.hasError}`)
  console.log(`   node types seen: ${[...types].filter(x => !["identifier","program","class_body","block"].includes(x)).slice(0,14).join(", ")}`)
}
