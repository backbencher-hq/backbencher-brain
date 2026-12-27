import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
console.log(p.parse(`function put<T extends HasId>(t: T){}`).rootNode.toString())
console.log(p.parse(`function put<T extends HasId>(t: T){}`).rootNode.namedChild(0).namedChild(0).toString())
