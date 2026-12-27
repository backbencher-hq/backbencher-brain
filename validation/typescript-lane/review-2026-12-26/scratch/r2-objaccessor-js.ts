import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-javascript.wasm")))
const parser = new P(); parser.setLanguage(L)
const mod: any = await import("../../../../src/ast/real-javascript-analyzer")
const src = `const o = { get size(){ return compute() }, compute(){ return 1 } }\nfunction compute(){ return 1 }`
const t = parser.parse(src)
const a = new (mod.RealJavaScriptAnalyzer ?? Object.values(mod)[0])()
const res = a.analyze(t.rootNode, src, "probe.js")
console.log("JS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
