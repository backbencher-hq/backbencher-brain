import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const src = `enum A { SETUP = 1, DATA = 2 }
function get(n: number) { switch (n) { case A.SETUP: return 1 } }
const x = A.DATA
`
const root = p.parse(src).rootNode
const refs = await import("../../../../script/m14/oracles/typescript-references.ts")
const uses = await import("../../../../script/m14/oracles/typescript-uses.ts")
const { run } = await import("./probe")
console.log("oracle uses:", [...(uses as any).deriveTypeScriptUsesTruth(root)].map((e:any)=>`${e.from}->${e.target}`).join(", ") || "-")
console.log("oracle refs:", [...(refs as any).deriveTypeScriptReferencesTruth(root)].map((e:any)=>`${e.from}->${e.target}`).join(", ") || "-")
const { res } = await run(src, "t.ts")
console.log("analyzer:", (res.relationships as any[]).filter(r=>r.type==="uses"||r.type==="references").map(r=>`${r.type}:${r.source}->${r.target}`).join(", "))
