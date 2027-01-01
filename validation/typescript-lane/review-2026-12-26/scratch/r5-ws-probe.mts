import * as fs from "fs"
import * as path from "path"
const ROOT = "/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/typescript-round5"
const CORPUS = "/home/ishaq2321/bb_tests/repositories/element-plus"
const wts: any = await import("/home/ishaq2321/mcp/backbencher-brain/node_modules/web-tree-sitter/tree-sitter.js")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => "/home/ishaq2321/mcp/backbencher-brain/node_modules/web-tree-sitter/tree-sitter.wasm" })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const mod: any = await import(path.join(ROOT, "src/ast/real-typescript-analyzer.ts"))
const file = path.join(CORPUS, "packages/hooks/use-empty-values/index.ts")
const src = fs.readFileSync(file, "utf8")
const tree = p.parse(src)
for (const [label, ctx] of [["no-projectRoot", undefined], ["repo-root", { projectRoot: CORPUS }]] as Array<[string, any]>) {
  const a = new mod.RealTypeScriptAnalyzer()
  const res = await a.analyze(tree.rootNode, src, file, ctx)
  const rows = (res.relationships ?? []).filter((r: any) => r.target === "isFunction" || r.target === "isArray")
  console.log("==", label, "->", rows.map((r: any) => `${r.type}:${r.target}(ext=${r.metadata?.isExternalTarget},pol=${r.metadata?.bindingPolicy})`).join(", "))
}
