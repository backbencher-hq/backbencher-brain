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
for (const [n, src] of [
  ["class-field-ann", `interface D { a: number }\nclass A { x: D = { a: 0 } }`],
  ["class-field-cast", `interface D { a: number }\nclass A { x = (y: any) => y as D }`],
  ["class-field-init-cast", `interface D { a: number }\nclass A { x: any = 1 as D }`],
  ["class-method-body", `interface D { a: number }\nclass A { m(x: any) { return x as D } }`],
] as Array<[string,string]>) {
  const root = p.parse(src).rootNode
  const or = [...(refs as any).deriveTypeScriptReferencesTruth(root)].map((e:any)=>`ref:${e.from}->${e.target}`)
  const ou = [...(uses as any).deriveTypeScriptUsesTruth(root)].map((e:any)=>`use:${e.from}->${e.target}`)
  const { res } = await run(src, "t.ts")
  const an = (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`ref:${r.source}->${r.target}`)
  const au = (res.relationships as any[]).filter(r=>r.type==="uses").map(r=>`use:${r.source}->${r.target}`)
  console.log("==", n, "\n   oracle:", [...or,...ou].join(", ")||"-", "\n   analyzer:", [...an,...au].join(", ")||"-")
}
