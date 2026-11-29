import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
await (wts.Parser ?? wts.default ?? wts).init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const p = new ParserClass(); p.setLanguage(grammar)
const t = p.parse("class A { def <T> T f(T x) { x } }")
const find = (n: any, ty: string): any => { if (n.type === ty) return n; for (let i=0;i<n.namedChildCount;i++){const r=find(n.namedChild(i),ty); if(r) return r} return null }
const fd = find(t.rootNode, "field_declaration")
const a1 = fd.namedChild(0), a2 = fd.namedChild(0)
console.log("same call twice identical object:", a1 === a2)
console.log("id equal:", a1.id === a2.id, "ids:", a1.id, a2.id)
// Does Set work with these node objects?
const set = new Set()
set.add(a1)
console.log("Set.has(same node):", set.has(a2))
