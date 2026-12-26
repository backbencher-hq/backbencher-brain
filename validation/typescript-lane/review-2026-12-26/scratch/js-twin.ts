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
  `function f(){}\nconst x = f`,
  `namespace N { export function f(){} }\nN.f()`,
  `const o = { m(){} }\no.m()`,
  `const x = 1\nexport { x as default }`,
  `export default class { m() { helper() } }\nfunction helper(){}`,
  `const props = { a: 1 }\nconst b = props.a`,
]) {
  const t = parser.parse(src)
  const analyzer = new (mod.RealJavaScriptAnalyzer ?? mod.default?.RealJavaScriptAnalyzer ?? Object.values(mod)[0])()
  const res = await analyzer.analyze(t.rootNode, src, "probe.js")
  console.log("SRC", JSON.stringify(src))
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(","))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.fileLevel?"[FL]":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}${r.metadata?.owner?"{o="+r.metadata.owner+"}":""}`).join(" | "))
  console.log("  EXP:", JSON.stringify(res.exports.map((e:any)=>({name:e.name,isDefault:e.isDefault}))))
}
