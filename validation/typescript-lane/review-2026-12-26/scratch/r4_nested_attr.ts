import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter/tree-sitter.wasm").replace("/tree-sitter.wasm","/tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs = await import("../../../../script/m14/oracles/typescript-references.ts")
const { run } = await import("./probe")
for (const [n, src] of [
  ["method-inst", `interface D { a: number }\nclass A { m(x: any) { if (x instanceof D) return 1 } }`],
  ["method-cast", `interface D { a: number }\nclass A { m(x: any) { const z = x as D; return z } }`],
  ["nested-fn-decl", `interface D { a: number }\nexport function outer() { function inner(x: any) { return x as D }; return inner }`],
  ["arrow-body", `interface D { a: number }\nexport function outer() { const g = (x: any) => x as D; return g }`],
  ["block-inside-method", `interface D { a: number }\nclass A { m(x: any) { { const z = x as D; return z } } }`],
] as Array<[string,string]>) {
  const root = p.parse(src).rootNode
  const or = [...(refs as any).deriveTypeScriptReferencesTruth(root)].map((e:any)=>`${e.from}->${e.target}`)
  const { res } = await run(src, "t.ts")
  const an = (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}`)
  console.log("==", n, "\n   oracle:", or.join(", ")||"-", "\n   analyzer:", an.join(", ")||"-")
}
