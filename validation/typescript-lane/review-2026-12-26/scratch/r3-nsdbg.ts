import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const t = p.parse(`namespace Ns { export class B {} }`)
const ns = t.rootNode.namedChild(0).namedChild(0)
console.log("ns type:", ns.type, "name field:", ns.childForFieldName("name")?.text)
const body = ns.childForFieldName("body")
for (let i=0;i<body.namedChildCount;i++){const m=body.namedChild(i); console.log("child", m.type, "decl:", m.childForFieldName("declaration")?.type, "named:", m.namedChild(m.namedChildCount-1)?.type)}
