import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)
const t = parser.parse("class A { def <T> T f(T x) { x } }")
const find = (n: any, ty: string): any => { if (n.type === ty) return n; for (let i=0;i<n.namedChildCount;i++){const r=find(n.namedChild(i),ty); if(r) return r} return null }
const fd = find(t.rootNode, "field_declaration")
console.log("field_declaration text:", JSON.stringify(fd.text))
console.log("nextSibling:", fd.nextSibling?.type, JSON.stringify(fd.nextSibling?.text))
console.log("has nextSibling property:", "nextSibling" in fd)
// Can I read the type parameter text out of the field?
const gt = find(fd, "generic_type")
console.log("generic_type text:", JSON.stringify(gt?.text))
const ta = find(gt, "type_arguments")
console.log("type_arguments:", JSON.stringify(ta?.text), "children:", ta?.namedChildCount)
for (let i=0;i<(ta?.namedChildCount ?? 0);i++) console.log("   arg", i, ta.namedChild(i).type, JSON.stringify(ta.namedChild(i).text))
