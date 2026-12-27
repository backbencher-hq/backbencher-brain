import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-javascript.wasm")))
const parser = new P(); parser.setLanguage(L)
const mod: any = await import(path.join(ROOT, "src/ast/real-javascript-analyzer.ts"))
for (const src of [
  `class A { get size(){ return this.compute() } compute(){ return 1 } }`,
  `class A { set size(v){ this.assign(v) } assign(v){} }`,
  `const o = { get size(){ return this.compute() }, compute(){ return 1 } }`,
]) {
  const t = parser.parse(src)
  const analyzer = new (mod.RealJavaScriptAnalyzer ?? Object.values(mod)[0])()
  const res = await analyzer.analyze(t.rootNode, src, "probe.js")
  console.log(JSON.stringify(src.slice(0,60)))
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}@${s.ownerName}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
