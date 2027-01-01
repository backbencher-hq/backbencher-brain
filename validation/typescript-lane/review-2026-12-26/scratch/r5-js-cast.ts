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
  ["fnLocalCast", `class Foo {}\nfunction f(){ const b = get() as Foo; return b }`],
  ["moduleCast", `class Foo {}\nconst b = get() as Foo`],
  ["fnLocalAnnot", `class Foo {}\nfunction f(){ const b: Foo = make(); return b }`],
] as Array<[string,string]>) {
  const t = parser.parse(src)
  const analyzer = new (mod.RealJavaScriptAnalyzer ?? Object.values(mod)[0])()
  const res = await analyzer.analyze(t.rootNode, src, "probe.js")
  console.log("== " + n, "syms:", res.symbols.map((s:any)=>s.name).join(","), "| refs:", (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}:${(r.metadata as any)?.relationshipType}`).join(",")||"-")
}
