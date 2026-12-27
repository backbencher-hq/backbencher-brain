import { run, dump } from "./probe"
const fs = await import("fs")
const src = fs.readFileSync(process.argv[2]!, "utf8")
const { res } = await run(src, "super.ts")
const { syms, rels } = dump(res)
console.log(JSON.stringify({ syms, rels: rels.filter((r:any)=>r.type==="calls"||r.type==="uses") }, null, 1))
// dump raw super call node shape
import * as path from "path"
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(process.cwd(), "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(fs.readFileSync(path.join(process.cwd(), "wasm", "tree-sitter-typescript.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)
const tree = parser.parse(src)
const walk = (n: any) => {
  if (n.type === "call_expression") {
    const c = n.namedChild(0)
    const obj = c?.childForFieldName?.("object")
    console.log("CALL:", JSON.stringify({calleeType:c?.type, objType:obj?.type, objText:obj?.text, calleeText:c?.text}))
  }
  for (let i=0;i<n.childCount;i++) walk(n.child(i))
}
walk(tree.rootNode)
