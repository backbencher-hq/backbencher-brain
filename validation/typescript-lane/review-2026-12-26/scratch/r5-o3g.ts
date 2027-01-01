import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
const { run } = await import("./probe")
for (const [n, src] of [
  ["fnLocalCast", `class Foo {}\nfunction f(){ const b = get() as Foo; return b }`],
  ["fnLocalCastNoUse", `class Foo {}\nfunction f(){ const b = get() as Foo }`],
  ["arrowBoundCast", `class Foo {}\nconst f = () => { const b = get() as Foo; return b }`],
  ["cbInFn", `class Foo {}\nfunction outer(){ test("x", () => { const b = get() as Foo; return b }) }`],
  ["moduleCast", `class Foo {}\nconst b = get() as Foo`],
  ["typeArgDecl", `interface Baz {}\nfunction wrap<T>(x: T): T { return x }\nconst w = wrap<Baz>({})`],
  ["typeArgInFn", `interface Baz {}\nfunction wrap<T>(x: T): T { return x }\nfunction f(){ const w = wrap<Baz>({}); return w }`],
  ["moduleAnnot", `class Foo {}\nconst b: Foo = make()`],
  ["fnAnnot", `class Foo {}\nfunction f(){ const b: Foo = make(); return b }`],
  ["cbAnnot", `class Foo {}\ntest("x", () => { const b: Foo = make(); return b })`],
] as Array<[string,string]>) {
  const t = p.parse(src)
  const tr = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)
  const { res } = await run(src, "t.ts")
  const syms = res.symbols.map((s:any)=>s.name)
  const an = (res.relationships as any[]).filter(x=>x.type==="references" && ["Foo","Baz"].includes(x.target)).map(x=>`${x.source}->${x.target}:${(x.metadata as any)?.relationshipType}`)
  console.log("== " + n, "\n   truth:", tr.join(",")||"-", "\n   analyz:", an.join(",")||"-", "| syms:", syms.join(","))
}
