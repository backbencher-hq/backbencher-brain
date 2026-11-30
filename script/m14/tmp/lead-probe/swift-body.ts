import { getParser } from "../src/ast/engine"
const src = `import SwiftUI

struct ContentView: View {
    var body: some View {
        VStack {
            Text("hi")
            Button("tap") { }
        }
    }
}

struct Simple: View {
    var body: some View { Text("x") }
}
`
const parser = await getParser("swift")
const tree = parser.parse(src)
console.log("hasError:", tree.rootNode.hasError)
function walk(n: any, d = 0) {
  if (["property_declaration","pattern","type_annotation","computed_property","statements","call_expression"].includes(n.type)) {
    console.log(`${"  ".repeat(d)}${n.type} ${JSON.stringify(n.text.slice(0,40))}`)
    for (let i = 0; i < Math.min(n.namedChildCount,4); i++) walk(n.namedChild(i), d+1)
  } else {
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d)
  }
}
walk(tree.rootNode)
