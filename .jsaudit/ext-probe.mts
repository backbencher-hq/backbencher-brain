import { readFileSync } from "node:fs"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const cases = {
 "bootstrap modal (dist)": readFileSync("/home/ishaq2321/bb_tests/repositories/bootstrap/js/dist/modal.js","utf8"),
 "minimal clean": `class Base {}\nclass Derived extends Base {}\n`,
 "indented": `const x = 1;\n  class Modal extends BaseComponent {\n  }\n`,
}
for (const [n,src] of Object.entries(cases)) {
  const res:any = a.analyze(parser.parse(src).rootNode, src, n+".js", undefined)
  console.log("### "+n)
  for (const r of (res.relationships??[]).filter((r:any)=>r.type==="extends"))
    console.log("   ", JSON.stringify({source:r.source, target:r.target}))
}
