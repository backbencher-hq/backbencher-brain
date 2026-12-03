// DOES THE ANALYZER EVER PUBLISH A SEPARATED `extends` TARGET? SPEC (src/ast/types.ts): a
// local-binding spelling joins its scope chain with U+0000. So `function outer(){ class Base{}; class
// Derived extends Base {} }` — the base is a LOCAL binding, and the spec's join would separate it.
// NEGATIVE CONTROL: a program-scope base must stay BARE, so a separator at program scope would mean
// the spelling is decorative and the find is about nothing.
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const CASES: Array<[string,string]> = [
  ["program-base", `class Base { m(){return 1} } class Derived extends Base { n(){return this.m()} }`],
  ["nested-local-base", `function outer(){ class Base { m(){return 1} } class Derived extends Base { n(){return this.m()} } }`],
  ["module-const-base", `const Base = make(); class Derived extends Base { n(){return this.m()} }`],
  ["qualified-base", `class Derived extends Lib.Base { n(){return this.m()} }`],
]
for (const [label, src] of CASES) {
  const res: any = a.analyze(parser.parse(src).rootNode, src, `/tmp/sepj-${label}.js`, undefined)
  for (const r of res.relationships ?? []) {
    if (r.type !== "extends") continue
    const t = String(r.target)
    console.log(`${label.padEnd(20)} extends target=${JSON.stringify(t).padEnd(30)} hasSep=${t.includes("\u0000")} meta=${JSON.stringify(r.metadata ?? null)}`)
  }
  const cls = (res.symbols ?? []).filter((s:any)=>s.kind==="class").map((s:any)=>`${s.name}:superTypes=${JSON.stringify(s.metadata?.superTypes??null)}`)
  console.log(`${"".padEnd(20)} classes: ${cls.join("  ")}`)
}
