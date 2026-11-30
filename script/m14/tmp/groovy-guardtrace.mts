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
// Instrument findChild behaviour on the real node.
const find = (n: any, ty: string): any => { if (n.type === ty) return n; for (let i=0;i<n.namedChildCount;i++){const r=find(n.namedChild(i),ty); if(r) return r} return null }
const fd = find(t.rootNode, "field_declaration")
const gt = find(fd, "generic_type")
console.log("generic_type found:", gt?.type, JSON.stringify(gt?.text))
const head = a.findChild(gt, (x: any) => x.type === "type_identifier")
console.log("analyzer.findChild(generic_type, type_identifier) ->", head?.text)
