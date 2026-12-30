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
const src = fs.readFileSync("validation/m14/fixtures/typescript/type-usage-graph.ts", "utf8")
const root = p.parse(src).rootNode
console.log("oracle:", [...(refs as any).deriveTypeScriptReferencesTruth(root)].map((e:any)=>`${e.from}->${e.target}`).join(", "))
const { res } = await run(src, "t.ts")
console.log("analyzer:", (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}(${r.metadata?.relationshipType})`).join(", "))
