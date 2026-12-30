import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const src = fs.readFileSync("/home/ishaq2321/bb_tests/repositories/element-plus/packages/components/config-provider/src/config-provider-props.ts", "utf8")
const root = p.parse(src).rootNode
const refs = await import("../../../../script/m14/oracles/typescript-references.ts")
const truth = [...(refs as any).deriveTypeScriptReferencesTruth(root)] as any[]
console.log("oracle refs from configProviderProps:", truth.filter((e:any)=>e.from==="configProviderProps").map((e:any)=>e.target).join(", "))
const { run } = await import("./probe")
const { res } = await run(src, "t.ts")
console.log("analyzer refs:", (res.relationships as any[]).filter(r=>r.type==="references"&&r.source==="configProviderProps").map(r=>`${r.target}(${r.metadata?.relationshipType})`).join(", "))
console.log("analyzer uses:", (res.relationships as any[]).filter(r=>r.type==="uses"&&r.source==="configProviderProps").map(r=>`${r.target}(${r.metadata?.declaredTypeRole})`).join(", "))
