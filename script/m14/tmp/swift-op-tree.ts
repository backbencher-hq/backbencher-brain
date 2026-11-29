import { getParser } from "../../../src/ast/engine"
import { readFileSync, writeFileSync } from "node:fs"
import * as path from "node:path"
const p: any = await getParser("swift")
const tree = p.parse(readFileSync(path.join(process.cwd(),".swtmp/op.swift"),"utf8"))
function dump(n: any, d: number) {
  if (n.type === "function_declaration") {
    console.log(`function_declaration:`)
    for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c) console.log(`   namedChild: ${c.type} "${c.text}"`)}
    return
  }
  for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c) dump(c,d+1)}
}
dump(tree.rootNode,0)
