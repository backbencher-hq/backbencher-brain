import { run } from "./probe"
import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const uses = await import("../../../../script/m14/oracles/typescript-uses.ts")
const refs = await import("../../../../script/m14/oracles/typescript-references.ts")
for (const [n, src] of [
  ["alias-typeof", `export const p = { a: 1 }\nexport type P = typeof p`],
  ["param-typeof", `export const p = { a: 1 }\nexport function f(x: typeof p) { return x }`],
  ["module-typeof", `export const p = { a: 1 }\nexport const q: typeof p = p`],
] as Array<[string,string]>) {
  const root = p.parse(src).rootNode
  const or = [...(refs as any).deriveTypeScriptReferencesTruth(root)].map((e:any)=>`ref:${e.from}->${e.target}`)
  const ou = [...(uses as any).deriveTypeScriptUsesTruth(root)].map((e:any)=>`use:${e.from}->${e.target}`)
  const { res } = await run(src, "t.ts")
  const an = (res.relationships as any[]).filter(r=>r.type==="references"||r.type==="uses").map(r=>`${r.type==="references"?"ref":"use"}:${r.source}->${r.target}`)
  console.log("==", n, "\n   oracle:", [...or,...ou].join(", ")||"-", "\n   analyzer:", an.join(", ")||"-")
}
