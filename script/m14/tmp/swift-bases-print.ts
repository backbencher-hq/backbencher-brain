import { getParser } from "../../../src/ast/engine"
import { readFileSync } from "node:fs"
const p: any = await getParser("swift")
const src = `import SwiftUI
struct CyclingIconView: View {
  var body: some View {
    ZStack { Text("x") }
  }
}
`
const tree = p.parse(src)
function walk(n: any, d=0) {
  if (n.type === "class_declaration" || n.type === "inheritance_specifier") {
    console.log(`${"  ".repeat(d)}${n.type} "${n.text.split("\n")[0]}"`)
  }
  for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c) walk(c,d+1)}
}
walk(tree.rootNode)
