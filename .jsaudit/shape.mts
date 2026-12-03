import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"

const src = `
class Widget { render() { return 1 } paint() { return 2 } }
class Gauge  { render() { return 3 } }
function go() {
  const w = new Widget()
  w.render()
  w.paint()
  helper()
  const g = new Gauge()
  g.render()
}
`
const parser = await getParser("javascript")
const analyzer = new RealJavaScriptAnalyzer()
const tree = parser.parse(src)
const res: any = analyzer.analyze(tree.rootNode, src, "src/app.js", undefined)
console.log("SYMBOLS:")
for (const s of res.symbols ?? []) console.log(" ", s.kind, JSON.stringify(s.name), "q=", JSON.stringify(s.qualifiedName), "owner=", JSON.stringify(s.owner ?? null))
console.log("RELATIONSHIPS:")
for (const r of res.relationships ?? []) console.log(" ", r.type, "->", JSON.stringify(r.target), "meta=", JSON.stringify(r.metadata ?? {}))
