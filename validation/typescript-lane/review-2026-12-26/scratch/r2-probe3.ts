import * as fs from "fs"
import * as path from "path"
import { run } from "./probe"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const parser = new P(); parser.setLanguage(L)
for (const src of [
  `export = api`,
  `export = { a: 1 }`,
  `export as namespace Foo`,
  `type M = { [K in keyof Foo]: Foo[K] }`,
  `function parse(a: string): number;\nfunction parse(a: number): string;\nfunction parse(a: any): any { return a }`,
  `class A { [Symbol.iterator]() { return this } }`,
  `const f = () => 1\nf?.()`,
  `class A { abstract m(): void; abstract x: number }`,
  `abstract class A { abstract m(): void; }`,
  `class A { [key: string]: number }`,
]) {
  const t = parser.parse(src)
  console.log("SRC", JSON.stringify(src.slice(0,50)), "\n  ", t.rootNode.toString().slice(0, 320))
}
