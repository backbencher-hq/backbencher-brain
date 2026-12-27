import * as fs from "fs"
import * as path from "path"
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(process.cwd(), "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(process.cwd(), "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const src = `const o = { get size() { return compute() }, set size(v: number) {} }\nfunction compute(){ return 1 }`
const root = p.parse(src).rootNode
const uses = await import("../../../../script/m14/oracles/typescript-uses")
const refs = await import("../../../../script/m14/oracles/typescript-references")
console.log("USES:", (uses as any).deriveTypeScriptUsesTruth?.(root))
console.log("REFS:", (refs as any).deriveTypeScriptReferencesTruth?.(root))
