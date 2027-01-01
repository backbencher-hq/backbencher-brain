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
const shapes: Array<[string, string]> = [
  ["moduleCast", `const x = get() as TextNode`],
  ["moduleCastClass", `class Foo {}\nconst b = bar as Foo`],
  ["fnLocalCast", `function f(){ const text = get() as TextNode; return text }`],
  ["fnLocalCastClass", `class Foo {}\nfunction f(bar: unknown){ const b = bar as Foo; return b }`],
  ["methodLocalCast", `class Foo {}\nclass C { m(bar: unknown){ const b = bar as Foo; return b } }`],
  ["cbLocalCast", `test("x", () => { const text = get() as TextNode; return text })`],
  ["cbDirectCast", `test("x", () => { return get() as TextNode })`],
  ["fnDirectCast", `class Foo {}\nfunction f(bar: unknown){ return bar as Foo }`],
  ["arrowBoundCast", `const f = () => { const b = get() as Foo; return b }`],
]
for (const [n, src] of shapes) {
  const t = p.parse(src)
  const tr = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  const { res } = await run(src, "t.ts")
  const an = (res.relationships as any[]).filter(x=>x.type==="references" && (x.metadata as any)?.relationshipType==="cast_target").map(x=>`${x.source}->${x.target}`)
  console.log("== " + n, "| truth:", tr.join(",")||"-", "| analyz cast:", an.join(",")||"-")
}
