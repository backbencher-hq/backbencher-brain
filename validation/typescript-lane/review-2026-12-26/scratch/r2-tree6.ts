import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
for (const src of [
  `export function parse(a: string): number;\nexport function parse(a: any): any { return a }`,
  `namespace N { export function f(a: string): void;\nexport function f(a: any) {} }`,
  `function outer(){ function inner(a: string): void;\nfunction inner(a: any) {} }`,
]) {
  console.log("SRC", src.replace(/\n/g, " "))
  console.log("  ", p.parse(src).rootNode.toString().slice(0, 700))
}
