import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
const uses: any = await import(path.join(ROOT, "script/m14/oracles/typescript-uses.ts"))
for (const src of [
  `class A { get size(): number { return this.compute() } compute(): number { return 1 } }`,
  `class A { set size(v: number) { this.assign(v) } assign(v: number) {} }`,
  `const o = { get size(){ return this.compute() }, compute(){ return 1 } }`,
  `class A { get size(): number { return helper() } }\nfunction helper(){}`,
]) {
  const t = p.parse(src)
  const r = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  const u = uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  console.log("SRC", JSON.stringify(src.slice(0,62)))
  console.log("  refs:", r.join(" | "), "| uses:", u.join(" | "))
}
