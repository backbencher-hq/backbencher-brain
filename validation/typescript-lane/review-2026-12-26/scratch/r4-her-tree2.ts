import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
for (const src of [
  `interface A extends Ns.B { m(): void }`,
  `class C implements Ns.I { m(){} }`,
  `interface A extends B<Widget> { m(): void }`,
  `class C implements I<Widget> { m(){} }`,
  `interface A extends B, C2 { m(): void }`,
  `class C implements I, J { m(){} }`,
]) {
  console.log("SRC", src)
  console.log("  ", p.parse(src).rootNode.toString().slice(0, 300))
}
