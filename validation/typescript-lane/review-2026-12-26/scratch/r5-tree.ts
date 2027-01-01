import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
for (const src of [
  `function f(v: any){ return v instanceof Ns.W }`,
  `function f(v: any){ return v instanceof ns.Thing }`,
  `function f(v: any){ return v instanceof W }`,
  `function f(){ return new Ns.W() }`,
  `function f(){ return new ns.Thing() }`,
]) {
  console.log("SRC", src)
  console.log("  ", p.parse(src).rootNode.toString().slice(0, 380))
}
