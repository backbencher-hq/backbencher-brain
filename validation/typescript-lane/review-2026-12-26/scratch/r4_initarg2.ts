import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const { run } = await import("./probe")
const src = `interface Baz { a: number }
const qux = 1
const w = wrap<Baz>(qux)`
const { res } = await run(src, "t.ts")
console.log("analyzer refs:", (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}`).join(", ")||"-")
const refs = await import("../../../../script/m14/oracles/typescript-references.ts")
console.log("oracle refs:", [...(refs as any).deriveTypeScriptReferencesTruth(p.parse(src).rootNode)].map((e:any)=>`${e.from}->${e.target}`).join(", ")||"-")
