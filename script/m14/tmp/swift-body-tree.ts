import { getParser } from "../../../src/ast/engine"
import { readFileSync } from "node:fs"
import * as path from "node:path"
const p: any = await getParser("swift")
const tree = p.parse(readFileSync(path.join(process.cwd(), ".swtmp/body.swift"), "utf8"))
function find(n: any, out: any[]) { if (n.type === "property_declaration" && n.text.includes("body")) out.push(n); for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c) find(c,out)} return out }
for (const pd of find(tree.rootNode, [])) {
  console.log("PROPERTY:", pd.text.split("\n")[0])
  function dump(n: any, d: number) {
    if (d > 4) return
    console.log(`${"  ".repeat(d)}${n.type}${n.childCount===0?` "${n.text}"`:""}`)
    for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c) dump(c,d+1)}
  }
  dump(pd, 1)
  console.log("---")
}
