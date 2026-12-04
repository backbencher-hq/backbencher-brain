// EXECUTION probe: does the analyzer's `extends` TARGET ever carry the local-binding separator, and
// is the class symbol's heritage payload absent in every shape (bound base, call-shaped base, expression)?
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"

const CASES: Array<[string, string]> = [
  ["bare", `class A extends B { m() { return 1 } }`],
  ["bound-local", `const B = make(); class A extends B { m() { return this.n() } }`],
  ["qualified", `class A extends Lib.Base { m() { return 1 } }`],
  ["call-shaped", `class A extends B.extend(Mix) { m() { return 1 } }`],
  ["expression", `const A = class extends B { m() { return this.n() } }`],
]
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
for (const [label, src] of CASES) {
  const res: any = a.analyze(parser.parse(src).rootNode, src, `/tmp/probe-${label}.js`, undefined)
  const cls = (res.symbols ?? []).find((s: any) => s.kind === "class")
  const ext = (res.relationships ?? []).filter((r: any) => r.type === "extends" || r.type === "mixes_in")
  console.log(`${label.padEnd(12)} class=${JSON.stringify(cls?.name ?? null)} superTypes=${JSON.stringify(cls?.metadata?.superTypes ?? null)} extends=${JSON.stringify(ext.map((r: any) => [r.type, r.target, JSON.stringify(r.target).includes("\\u0000")]))}`)
}
