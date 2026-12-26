import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const parser = new P(); parser.setLanguage(L)
for (const src of [
  `class A { static { init() } }`,
  `class A { #step() { helper() } }`,
  `class A { static { const y = 1; init() } }`,
]) {
  const t = parser.parse(src)
  console.log(JSON.stringify(src), "\n ", t.rootNode.toString())
}
