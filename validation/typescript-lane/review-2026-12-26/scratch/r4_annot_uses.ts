import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const uses = await import("../../../../script/m14/oracles/typescript-uses.ts")
const { run } = await import("./probe")
for (const [n, src] of [
  ["module-var", `interface D { a: number }\nconst x: D = { a: 0 }`],
  ["fn-local-var", `interface D { a: number }\nexport function f() { const x: D = { a: 0 }; return x }`],
  ["class-field", `interface D { a: number }\nclass H { x: D = { a: 0 } }`],
  ["param", `interface D { a: number }\nexport function f(x: D) { return x }`],
] as Array<[string,string]>) {
  const root = p.parse(src).rootNode
  const or = [...(uses as any).deriveTypeScriptUsesTruth(root)].map((e:any)=>`${e.from}->${e.target}`)
  const { res } = await run(src, "t.ts")
  const an = (res.relationships as any[]).filter(r=>r.type==="uses"&&String(r.target)==="D").map(r=>`${r.source}(${r.metadata?.isTypeReference?"isRef":"declRole"})`)
  console.log("==", n, "\n   oracle:", or.join(", ")||"-", "\n   analyzer uses->D:", an.join(", ")||"-")
}
