import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const mod: any = await import(path.join(ROOT, "script/m14/oracles/typescript-imports-truth.ts"))
for (const src of [
  `declare global { namespace JSX { export interface Element {} } }`,
  `declare module "x" { export interface Foo {} }`,
  `namespace N { export interface Foo {} }`,
  `declare namespace Ns { export interface Foo {} }`,
  `export namespace M { export interface Foo {} }`,
  `export interface Top {}`,
]) {
  const t = p.parse(src)
  const rows = mod.deriveTypeScriptExportTruth(t.rootNode, "probe.ts")
  console.log("SRC", src.slice(0, 62), "->", JSON.stringify(rows.map((r:any)=>r.target)))
}
