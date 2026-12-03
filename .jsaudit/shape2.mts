import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const cases: Record<string,string> = {
 "F14 same-file inherit": `class Base { queueTask() { return 1 } }
class Derived extends Base { run() { return this.queueTask() } }`,
 "F12 this own method": `class Widget { render() { return this.paint() } paint() { return 1 } }`,
}
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
for (const [n,src] of Object.entries(cases)) {
  const res:any = a.analyze(parser.parse(src).rootNode, src, "src/x.js", undefined)
  console.log("### "+n)
  for (const s of res.symbols ?? []) console.log("   SYM", s.kind, JSON.stringify(s.name), "owner=", JSON.stringify(s.owner??null))
  for (const r of res.relationships ?? []) if(r.type==="calls"||r.type==="extends")
    console.log("   REL", r.type, "->", JSON.stringify(r.target), "meta=", JSON.stringify(r.metadata??{}))
}
