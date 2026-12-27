import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(fs.readFileSync(path.join(ROOT, "wasm", "tree-sitter-javascript.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)
const mod: any = await import("../../../../src/ast/real-javascript-analyzer")
const a = new mod.RealJavaScriptAnalyzer()
const ctor: any = a.constructor
if (typeof ctor?.setGrammar === "function") { try { ctor.setGrammar((parser as any).language, (parser as any).constructor) } catch {} }
const src = `function f(){}\nconst x = f\nenum E { A }\nconst e = E.A`
const tree = parser.parse(src)
const res = a.analyze(tree.rootNode, src, "probe.js")
console.log(JSON.stringify(res.relationships.map((r:any)=>({t:r.type,from:r.source,to:r.target})), null, 1))
