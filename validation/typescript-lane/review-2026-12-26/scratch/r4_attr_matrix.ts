import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs = await import("../../../../script/m14/oracles/typescript-references.ts")
const { run } = await import("./probe")
const cases: Array<[string,string]> = [
  ["class-method-body", `interface D { a: number }\nclass A { m(x: any) { return x as D } }`],
  ["nested-fn-decl", `interface D { a: number }\nexport function outer() { function inner(x: any) { return x as D }; return inner }`],
  ["arrow-callback", `interface D { a: number }\nexport function f(arr: any[]) { return arr.map((x: any) => x as D) }`],
  ["obj-literal-method", `interface D { a: number }\nexport const o = { m(x: any) { return x as D } }`],
  ["class-field-arrow", `interface D { a: number }\nclass A { f = (x: any) => x as D }`],
  ["anon-fn-expr", `interface D { a: number }\nexport const g = function (x: any) { return x as D }`],
]
for (const [n, src] of cases) {
  const root = p.parse(src).rootNode
  const or = [...(refs as any).deriveTypeScriptReferencesTruth(root)].map((e:any)=>`${e.from}->${e.target}`)
  const { res } = await run(src, "t.ts")
  const an = (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}`)
  console.log("==", n, "\n   oracle:", or.join(", ")||"-", "\n   analyzer:", an.join(", ")||"-")
}
