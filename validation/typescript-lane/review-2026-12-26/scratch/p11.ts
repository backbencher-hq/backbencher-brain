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
  `/// <reference path="./a.ts" />\nconst x = 1`,
  `class A { static { init() } }`,
  `class A { static { const y = 1 } }`,
  `export namespace N { export function f(){} }`,
  `export type { A } from "./m"`,
  `const a: T = 1`,
  `const x = { m(){} } satisfies C`,
  `enum E { A, B }`,
]) {
  console.log("SRC:", JSON.stringify(src))
  console.log("  ", parser.parse(src).rootNode.toString())
}
