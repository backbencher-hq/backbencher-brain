import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
const f = process.env.HOME + "/bb_tests/repositories/element-plus/packages/components/tree/src/model/useKeydown.ts"
const src = fs.readFileSync(f, "utf8")
const t = p.parse(src)
const dn = refs.declaredNames(t.rootNode)
console.log("el$ in declaredNames:", dn.has("el$"), "| treeItems:", dn.has("treeItems"), "| useKeydown:", dn.has("useKeydown"))
console.log("sample names:", [...dn].slice(0, 25).join(","))
