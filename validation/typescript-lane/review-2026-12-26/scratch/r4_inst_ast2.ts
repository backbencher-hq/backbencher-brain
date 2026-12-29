import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const root = p.parse(`function f(p: any){ if (p instanceof Qux) return 1 }`).rootNode
const w = (n: any) => { if (n.type === "binary_expression") { console.log("binary:", JSON.stringify(n.text), "| op field:", n.childForFieldName?.("operator")?.text, "| right:", n.childForFieldName?.("right")?.type, n.childForFieldName?.("right")?.text, "| children:", n.namedChildren.map((c:any)=>c.type).join(",")) } for (let i=0;i<n.namedChildCount;i++) w(n.namedChild(i)) }
w(root)
