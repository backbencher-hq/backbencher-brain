import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
for (const f of ["type-assertion","type-usage-graph"]) {
  const src = fs.readFileSync(`validation/m14/fixtures/typescript/${f}.ts`, "utf8")
  const t = p.parse(src)
  console.log("==", f, "truth:", refs.deriveTypeScriptReferencesTruth(t.rootNode).filter((e:any)=>/Foo|Baz/.test(e.target)).map((e:any)=>`${e.from}->${e.target}:${e.why}`).join(",")||"-")
}
