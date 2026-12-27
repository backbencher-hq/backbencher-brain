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
console.log("call type", call.type)
const fn = call.childForFieldName("function")
console.log("fn type", fn.type, "obj type", fn.childForFieldName("object").type)
const ctor = fn.childForFieldName("object").childForFieldName("constructor")
console.log("ctor type", ctor.type, "property field:", ctor.childForFieldName("property")?.type, ctor.childForFieldName("property")?.text)
