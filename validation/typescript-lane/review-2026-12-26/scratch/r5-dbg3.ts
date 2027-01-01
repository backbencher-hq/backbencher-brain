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
const { run } = await import("./probe")
for (const [n, src] of [
  ["fnLocal", `class Foo {}\nfunction f(){ const b = get() as Foo }`],
  ["moduleCast", `class Foo {}\nconst b = get() as Foo`],
  ["fnAnnot", `class Foo {}\nfunction f(){ const b: Foo = make() }`],
  ["cbCast", `class Foo {}\ntest("x", () => { const b = get() as Foo })`],
  ["fnInstanceof", `class Foo {}\nfunction f(x: unknown){ const b = x instanceof Foo }`],
] as Array<[string,string]>) {
  const t = p.parse(src)
  const tr = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)
  const tu = uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)
  const { res } = await run(src, "t.ts")
  const an = (res.relationships as any[]).filter(x=>x.type==="references").map(x=>`${x.source}->${x.target}:${(x.metadata as any)?.relationshipType}`)
  const au = (res.relationships as any[]).filter(x=>x.type==="uses").map(x=>`${x.source}->${x.target}`)
  console.log("== " + n, "\n   truth R:", tr.join(",")||"-", "| truth U:", tu.join(",")||"-", "\n   analyz R:", an.join(",")||"-", "| analyz U:", au.join(",")||"-")
}
