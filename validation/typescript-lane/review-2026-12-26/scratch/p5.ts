import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
async function main(){
  const wts: any = await import("web-tree-sitter")
  const P = wts.Parser ?? wts
  await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
  const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
  const p = new P(); p.setLanguage(L)
  const src = `namespace N { export function f() {} }\nN.f()`
  const t = p.parse(src)
  console.log(t.rootNode.toString())
}
main()
