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
  `interface T { x: number }\nfunction f<T>(v: T): T { return v }`,
  `interface K { z: string }\ninterface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`,
  `function parse(a: string): number;\nfunction parse(a: number): string;\nfunction parse(a: any): any { return a }\nparse("x")`,
  `class A { #step() { target() } }\nfunction target(){}`,
  `class A { get size(): number { return this.compute() } compute(): number { return 1 } }`,
]) {
  const t = p.parse(src)
  const r = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  const u = uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  console.log("SRC", JSON.stringify(src.slice(0,60)))
  console.log("  refs:", r.join(" | "), "| uses:", u.join(" | "))
}
