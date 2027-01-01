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
  `function f(x: any){ return x as Ns.W }`,
  `function f(x: any){ return x as W }`,
  `function f(x: any){ return {} satisfies Ns.C }`,
  `function f(x: any){ const v = new Ns.W() }`,
]) {
  const t = p.parse(src)
  const stmt = t.rootNode.namedChild(0).childForFieldName("body").namedChild(0)
  console.log("SRC", src.replace("function f(v: any){ ","").replace("function f(x: any){ ",""))
  console.log("  ", t.rootNode.toString().slice(0, 330))
}
