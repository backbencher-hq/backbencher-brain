import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
for (const [n, src] of [
  ["moduleAnnot", `class Foo {}\nconst b: Foo = make()`],
  ["fnAnnot", `class Foo {}\nfunction f(){ const b: Foo = make(); return b }`],
  ["cbAnnot", `class Foo {}\ntest("x", () => { const b: Foo = make(); return b })`],
  ["moduleCast", `class Foo {}\nconst b = get() as Foo`],
  ["fnCast", `class Foo {}\nfunction f(){ const b = get() as Foo; return b }`],
  ["cbCast", `class Foo {}\ntest("x", () => { const b = get() as Foo; return b })`],
  ["cbCastInFn", `class Foo {}\nfunction outer(){ test("x", () => { const b = get() as Foo; return b }) }`],
  ["methodCast", `class Foo {}\nclass C { m(){ const b = get() as Foo; return b } }`],
] as Array<[string,string]>) {
  const t = p.parse(src)
  console.log("== " + n, "| truth:", refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`).join(",")||"-")
}
