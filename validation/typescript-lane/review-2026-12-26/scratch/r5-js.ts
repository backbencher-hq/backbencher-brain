import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-javascript.wasm")))
const parser = new P(); parser.setLanguage(L)
const mod: any = await import(path.join(ROOT, "src/ast/real-javascript-analyzer.ts"))
for (const [n, src] of [
  ["newImportNs", `import * as ns from './lib'\nfunction f(){ new ns.Thing() }`],
  ["instanceofImport", `import * as ns from './lib'\nfunction f(v){ return v instanceof ns.Thing }`],
  ["instanceofNs", `const Ns = { W: class {} }\nfunction f(v){ return v instanceof Ns.W }`],
  ["newLocalClass", `class W {}\nfunction f(){ new W() }`],
] as Array<[string,string]>) {
  const t = parser.parse(src)
  const analyzer = new (mod.RealJavaScriptAnalyzer ?? Object.values(mod)[0])()
  const res = await analyzer.analyze(t.rootNode, src, "probe.js")
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
