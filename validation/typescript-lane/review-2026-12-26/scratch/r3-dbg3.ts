import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const t = p.parse(`function f(){ new Ns.W().run() }`)
const call = t.rootNode.namedChild(0).childForFieldName("body").namedChild(0).namedChild(0)
const callee = call.namedChild(0)
const obj = callee.childForFieldName("object")
console.log("callee type", callee.type, "obj type", obj.type)
console.log("obj.field object", obj.childForFieldName("object")?.type, "ctor", obj.childForFieldName("constructor")?.type)
