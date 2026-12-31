import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
const { run } = await import("./probe")
const src = fs.readFileSync("validation/m14/fixtures/typescript/type-usage-graph.ts", "utf8")
const t = p.parse(src)
console.log("truth:", refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`).join(" | "))
const { res } = await run(src, "t.ts")
console.log("analyz:", (res.relationships as any[]).filter(x=>x.type==="references").map(x=>`${x.source}->${x.target}:${(x.metadata as any)?.relationshipType}`).join(" | "))
