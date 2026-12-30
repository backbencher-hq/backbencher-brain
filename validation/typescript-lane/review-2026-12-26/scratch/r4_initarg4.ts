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
  ["typearg-in-fn", `interface Baz { a: number }\nconst qux = 1\nexport function f(){ const w = wrap<Baz>(qux); return w }`],
  ["plain-init-no-typearg", `const qux = 1\nconst x = qux`],
  ["init-value-ref", `interface Baz { a: number }\nconst Bazv = 1\nconst w = wrap<Baz>(Bazv)`],
]
for (const [n, src] of cases) {
  const root = p.parse(src).rootNode
  const or = [...(refs as any).deriveTypeScriptReferencesTruth(root)].map((e:any)=>`${e.from}->${e.target}`)
  const { res } = await run(src, "t.ts")
  const an = (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}`)
  console.log("==", n, "\n   oracle:", or.join(", ")||"-", "\n   analyzer:", an.join(", ")||"-")
}
