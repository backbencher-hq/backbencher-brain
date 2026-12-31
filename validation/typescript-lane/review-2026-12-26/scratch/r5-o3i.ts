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
  ["fnCastAs", `class Foo {}\nfunction f(){ const b = get() as Foo }`],
  ["fnCastAngle", `class Foo {}\nfunction f(){ const b = <Foo>get() }`],
  ["fnSatisfies", `class Foo {}\nfunction f(){ const b = {} satisfies Foo }`],
  ["fnInstanceof", `class Foo {}\nfunction f(x: unknown){ const b = x instanceof Foo }`],
  ["fnTypeArg", `class Foo {}\nfunction f(){ const w = wrap<Foo>() }`],
  ["fnAnnot", `class Foo {}\nfunction f(){ const b: Foo = get() }`],
  ["fnAnnotCast", `class Foo {}\nfunction f(){ const b: Foo = get() as Foo }`],
  ["cbCastAs", `class Foo {}\ntest("x", () => { const b = get() as Foo })`],
  ["cbInstanceof", `class Foo {}\ntest("x", () => { const b = x instanceof Foo })`],
  ["moduleCastAs", `class Foo {}\nconst b = get() as Foo`],
  ["moduleCastAngle", `class Foo {}\nconst b = <Foo>get()`],
] as Array<[string,string]>) {
  const t = p.parse(src)
  console.log("== " + n, "| truth:", refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`).join(",")||"-")
}
