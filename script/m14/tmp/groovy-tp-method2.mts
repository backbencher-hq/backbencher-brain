import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)
// FULL S-EXPRESSION so nothing is hidden.
for (const [label, src] of [
  ["generic method in class", "class A { def <T> T id(T x) { x } }"],
  ["generic method in class 2", "class A { <T> T id(T x) { x } }"],
  ["generic method script", "def <T> T id(T x) { x }"],
] as Array<[string, string]>) {
  const t = parser.parse(src)
  console.log(`\n=== ${label}`)
  console.log(t.rootNode.toString().slice(0, 700))
  console.log("ERROR nodes:", (() => { let c=0; const w=(n:any)=>{if(n.type==="ERROR"||n.isMissing)c++;for(let i=0;i<n.namedChildCount;i++)w(n.namedChild(i))};w(t.rootNode);return c })())
}
