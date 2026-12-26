import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
for (const src of [
  `const createComponent = (props = {}, items = 0) => mount(ElFocusTrap, { props })`,
  `function f(a = helper(), b = 2) {}`,
  `const v = 1; export default v`,
  `export const ElTag = 1`,
]) {
  console.log("SRC", src)
  console.log("  ", p.parse(src).rootNode.toString().slice(0, 500))
}
