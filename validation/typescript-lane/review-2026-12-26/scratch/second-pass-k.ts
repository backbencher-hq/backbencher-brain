import * as fs from "fs"
import * as path from "path"
import { run } from "./probe"
// Why doesn't implements I<Widget> emit references C -> Widget (type_argument)?
const { res } = await run(`interface I<T> { x: T }\ninterface Widget { w: number }\nclass C implements I<Widget> { x = null as any }`)
console.log(res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${(r.metadata as any)?.relationshipType?"("+(r.metadata as any).relationshipType+")":""}`).join("\n"))
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(process.cwd(), "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(process.cwd(), "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
console.log(p.parse(`class C implements I<Widget> {}`).rootNode.toString())
