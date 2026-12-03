// SEPARATOR PROBE — constructed from the SPECIFICATION, not harvested from analyzer output.
// SPEC (src/ast/types.ts): a published local-binding spelling joins its scope chain with U+0000.
// The spec's example shape is `function outer(){ const handler = () => 1; handler(); }` — the call
// to `handler` sits inside `outer`, so the SEPARATION-carrying spelling names the scope.
// NEGATIVE CONTROL: the same call at PROGRAM scope must be BARE (no separator) — if program-scope is
// also separated, then the separator is decorative and the defect cannot be about it.
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const CASES: Array<[string,string]> = [
  ["nested-arrow", `function outer(){ const handler = () => 1; handler() }`],
  ["program-scope", `function top(){} top()`],
  ["method-in-class", `class C { m() { return this.q() } q() { return 1 } }`],
  ["nested-fn", `function outer(){ function handler(){return 1} handler() }`],
]
for (const [label, src] of CASES) {
  const res: any = a.analyze(parser.parse(src).rootNode, src, `/tmp/sep-${label}.js`, undefined)
  for (const r of res.relationships ?? []) {
    const t = String(r.target)
    console.log(`${label.padEnd(18)} ${String(r.type).padEnd(9)} target=${JSON.stringify(t).padEnd(34)} hasSep=${t.includes("\u0000")} owner=${JSON.stringify(r.metadata?.owner ?? null)} bindReason=${JSON.stringify(r.metadata?.bindReason ?? null)}`)
  }
}
