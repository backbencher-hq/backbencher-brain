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
  `const api = { go(){} }\nexport = api`,
  `export = { go(){} }`,
  `export as namespace MyLib`,
  `import x = require("./m")`,
  `declare global { namespace JSX { export interface Element {} } }`,
  `export default class extends Base {}`,
]) {
  const t = p.parse(src)
  const rows = mod.deriveTypeScriptImportsExportsTruth(t.rootNode, "probe.ts")
  console.log("SRC", src.slice(0, 58), "->", JSON.stringify(rows))
}
