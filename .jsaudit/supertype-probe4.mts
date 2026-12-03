// WHICH heritage shapes carry the separator in the EDGE target the census harvested?
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const CASES: Array<[string, string]> = [
  ["fn-local-base", `function f(){ class Base { m(){} } class A extends Base { run(){ return this.m() } } }`],
  ["block-local-base", `{ class Base { m(){} } class A extends Base { run(){ return this.m() } } }`],
  ["fn-local-bound", `function f(){ const B = make(); class A extends B { run(){ return this.m() } } }`],
  ["arrow-local", `const f = () => { class B {} ; class A extends B { run(){ return this.m() } } }`],
]
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
for (const [label, src] of CASES) {
  const res: any = a.analyze(parser.parse(src).rootNode, src, `/tmp/p4-${label}.js`, undefined)
  const ext = (res.relationships ?? []).filter((r: any) => r.type === "extends")
  for (const r of ext) console.log(`${label.padEnd(18)} source=${r.source} target=${JSON.stringify(r.target)} sep=${String(r.target).includes("\u0000")} meta=${JSON.stringify(r.metadata??null)}`)
  if (ext.length===0) console.log(`${label.padEnd(18)} (none)`)
}
