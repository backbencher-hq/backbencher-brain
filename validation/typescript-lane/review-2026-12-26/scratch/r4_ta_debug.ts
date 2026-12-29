import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs = await import("../../../../script/m14/oracles/typescript-references.ts")
const src = `interface Lang { a: number }
const o = { locale: { type: definePropType<Lang>(Object) } }
export const props = o
`
const root = p.parse(src).rootNode
// walk type_identifier nodes and print parent chain
const w = (n: any) => {
  if (n.type === "type_identifier") {
    const chain: string[] = []
    let c = n.parent
    while (c) { chain.push(c.type); c = c.parent }
    console.log("type_identifier", n.text, "parents:", chain.slice(0,8).join(" < "))
  }
  for (let i=0;i<n.namedChildCount;i++) w(n.namedChild(i))
}
w(root)
console.log("declaredNames:", [...(refs as any).declaredNames(root)])
