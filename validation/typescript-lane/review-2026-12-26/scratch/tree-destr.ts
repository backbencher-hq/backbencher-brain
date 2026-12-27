import * as fs from "fs"
import * as path from "path"
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(process.cwd(), "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(process.cwd(), "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
for (const src of ["const [a, b] = arr", "const { a: b } = obj", "const { a } = obj"]) {
  console.log(src, "=>", p.parse(src).rootNode.toString())
}
