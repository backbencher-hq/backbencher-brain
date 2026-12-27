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
  `test("x", () => { const local = 1; return local })`,
  `describe("s", () => { let value = 1; it("w", () => { value = 2 }) })`,
  `run(() => { const hidden = 1 })`,
  `run(function(){ const hidden = 1 })`,
  `;(function(){ const hidden = 1 })()`,
]) {
  const t = parser.parse(src)
  const analyzer = new (mod.RealJavaScriptAnalyzer ?? Object.values(mod)[0])()
  const res = await analyzer.analyze(t.rootNode, src, "probe.js")
  console.log(JSON.stringify(src.slice(0,50)), "SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(","))
}
