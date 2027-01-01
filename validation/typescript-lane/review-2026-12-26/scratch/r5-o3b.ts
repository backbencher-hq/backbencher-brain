import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
for (const [n, src] of [
  ["cbCastDirect", `test("x", () => { return get() as TextNode })`],
  ["cbCast", `test("x", () => {\n  const text = get() as TextNode\n  return text\n})`],
  ["fnCastDirect", `function f(){ return get() as TextNode }`],
  ["moduleCastDirect", `const x = get() as TextNode`],
] as Array<[string,string]>) {
  const t = p.parse(src)
  console.log("== " + n, "| truth R:", refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`).join(",")||"-")
}
