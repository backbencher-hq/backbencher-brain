import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
await (wts.Parser ?? wts.default ?? wts).init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const mod: any = await import(`${ROOT}/src/ast/real-groovy-analyzer.ts`)
const a = new mod.RealGroovyAnalyzer()
const src = "class A { def <T> T f(T x) { x } }"
const p = new ParserClass(); p.setLanguage(grammar)
const t = p.parse(src)
// Patch analyze to see relationships as emitted? Instead: check the whole tree for generic_type with def head.
const walk = (n: any, out: any[]) => {
  if (n.type === "generic_type") {
    const head = a.findChild(n, (x: any) => x.type === "type_identifier")
    out.push({ parent: n.parent?.type, text: n.text, head: head?.text })
  }
  for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), out)
}
const out: any[] = []
walk(t.rootNode, out)
console.log("generic_types in tree:", JSON.stringify(out, null, 1))
