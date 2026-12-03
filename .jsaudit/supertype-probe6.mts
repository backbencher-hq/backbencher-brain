// Does a class EXPRESSION (no symbol) publish superTypes anywhere, and does a JSDoc @implements class?
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const CASES: Array<[string, string]> = [
  ["classexpr-member", `const A = class extends B { m() { return this.n() } }`],
  ["jsdoc-implements", `/** @implements {Iface} */\nclass A extends Base { m() { return this.n() } }`],
  ["nested-heritage", `class Outer extends A { }\nclass Inner extends Outer { run() { return this.x() } }`],
]
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
for (const [label, src] of CASES) {
  const res: any = a.analyze(parser.parse(src).rootNode, src, `/tmp/p6-${label}.js`, undefined)
  for (const s of res.symbols ?? []) console.log(`${label.padEnd(18)} SYM ${s.kind.padEnd(9)} ${s.name.padEnd(8)} owner=${JSON.stringify(s.ownerName??null)} superTypes=${JSON.stringify(s.metadata?.superTypes??null)} doc=${(s.comments??"").slice(0,30)}`)
  for (const r of res.relationships ?? []) if (["extends","implements","mixes_in"].includes(r.type)) console.log(`${label.padEnd(18)} REL ${r.type.padEnd(10)} ${r.source} -> ${JSON.stringify(r.target)}`)
}
