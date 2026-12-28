import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const { extractBridgeFacts } = await import("../../../../src/ast/bridge-extract")
const src = `async function loadB(){ return api.get('/api/b') }\napp.get('/api/a', handler)\nexport function handler(){}\n`
const tree = p.parse(src)
const facts = extractBridgeFacts({ language: "typescript", filePath: "src/loadB.ts", content: src, tree: tree.rootNode })
for (const f of facts as any[]) console.log(f.mechanism, f.role, f.from?.name, "->", f.to?.name, f.contractKey ?? "", f.witness)
