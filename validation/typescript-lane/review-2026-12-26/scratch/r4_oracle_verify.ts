import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs = await import("../../../../script/m14/oracles/typescript-references.ts")
const uses = await import("../../../../script/m14/oracles/typescript-uses.ts")
const { run } = await import("./probe")
const cases: Array<[string,string]> = [
  ["interp-local", undefined as any],
]
for (const f of ["interp-local-binding.ts", "type-reference-uses-surfaces.ts", "enum-receiver-owner.ts"]) {
  const src = fs.readFileSync(`validation/m14/fixtures/typescript/${f}`, "utf8")
  const root = p.parse(src).rootNode
  const or = [...(refs as any).deriveTypeScriptReferencesTruth(root)].map((e:any)=>`ref:${e.from}->${e.target}`)
  const ou = [...(uses as any).deriveTypeScriptUsesTruth(root)].map((e:any)=>`use:${e.from}->${e.target}`)
  const { res } = await run(src, f.replace(".ts", "x.ts"))
  const ar = (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`ref:${r.source}->${r.target}`)
  const au = (res.relationships as any[]).filter(r=>r.type==="uses").map(r=>`use:${r.source}->${r.target}`)
  console.log("==", f)
  console.log("   ORACLE:", [...new Set([...or, ...ou])].sort().join(", "))
  console.log("   ANALYZ:", [...new Set([...ar, ...au])].sort().join(", "))
}
