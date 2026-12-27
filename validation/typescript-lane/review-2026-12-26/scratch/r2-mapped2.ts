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
  `const K = 1\ninterface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`,
  `type M = { [K in keyof Foo]: Foo[K] }\ninterface Foo { a: number }`,
  `type M = { [K in keyof Foo]: K }\ninterface Foo { a: number }`,
]) {
  const t = p.parse(src)
  console.log("SRC", JSON.stringify(src.replace(/\n/g,"; ")))
  console.log("  refs:", JSON.stringify(refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)))
  console.log("  uses:", JSON.stringify(uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)))
}
