import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
for (const src of [
  `export = api`,
  `export = { a: 1 }`,
  `import x = require("./m")`,
  `import x = MyNamespace.Inner`,
  `declare global { namespace JSX { export interface Element {} } }`,
  `declare module "x" { export interface Foo {} }`,
  `declare namespace N { export interface Foo {} }`,
  `namespace N { export interface Foo {} }`,
  `export namespace M { export interface Foo {} }`,
  `const x = 1\nexport = x`,
]) {
  console.log("SRC", src.replace(/\n/g, " "))
  console.log("  ", p.parse(src).rootNode.toString().slice(0, 360))
}
