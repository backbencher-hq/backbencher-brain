import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const contains: any = await import(path.join(ROOT, "script/m14/oracles/typescript-contains.ts"))
const { run } = await import("./probe")
for (const [n, src] of [
  ["cbObj", `it("x", () => { const App = { setup(){ return 1 } } })`],
  ["cbNested", `describe("d", () => { it("x", () => { const App = { setup(){} } }) })`],
  ["fnObj", `function f(){ const App = { setup(){ return 1 } } }`],
  ["arrowBound", `const g = () => { const o = { m(){} } }`],
  ["moduleObj", `const App = { setup(){ return 1 } }`],
  ["cbFnExpr", `run(function(){ const o = { m(){} } })`],
  ["cbVarObj", `it("x", () => { var App = { setup(){} } })`],
] as Array<[string,string]>) {
  const t = p.parse(src)
  const c = (contains.deriveTypeScriptContainsTruth ?? (()=>[]))(t.rootNode).filter((e:any)=>e.target==="setup"||e.target==="m").map((e:any)=>`${e.from}->${e.target}`)
  const { res } = await run(src, "t.ts")
  const a = (res.relationships as any[]).filter((r:any)=>r.type==="contains" && (r.target==="setup"||r.target==="m")).map((r:any)=>`${r.source}->${r.target}`)
  console.log((c.join(",")===a.join(",")?"OK ":"DIFF") + " " + n, "| oracle:", c.join(",")||"-", "| analyzer:", a.join(",")||"-")
}
