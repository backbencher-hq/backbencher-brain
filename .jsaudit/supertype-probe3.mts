// WHERE DOES THE SEPARATOR COME FROM? The heritage-population census says a bound base is spelled
// `Modal\0BaseComponent`. Probe every shape that might produce it.
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const CASES: Array<[string, string]> = [
  ["fn-local-class", `function f(){ class Inner {} class A extends B {} }`],
  ["module-import", `import { Base } from "./b.js"\nclass A extends Base { m() { return 1 } }`],
  ["module-import-alias", `import { Base as B } from "./b.js"\nclass A extends B { m() { return 1 } }`],
  ["require-cjs", `const Base = require("./b")\nclass A extends Base { m() { return 1 } }`],
  ["mixin-call-2", `class A extends mixin(Base, Other) { m() { return 1 } }`],
  ["const-class-expr", `const A = class extends B { m() { return 1 } }`],
  ["this-field", `class A { b = new B(); m() { return this.b.run() } }`],
  ["super-call", `class A extends B { m() { super.m() } }`],
]
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
for (const [label, src] of CASES) {
  const res: any = a.analyze(parser.parse(src).rootNode, src, `/tmp/p3-${label}.js`, undefined)
  const ext = (res.relationships ?? []).filter((r: any) => r.type === "extends" || r.type === "mixes_in")
  for (const r of ext) {
    const sep = String(r.target).includes("\u0000")
    console.log(`${label.padEnd(20)} ${r.type.padEnd(9)} target=${JSON.stringify(String(r.target))} sep=${sep} meta=${JSON.stringify(r.metadata ?? null)}`)
  }
  if (ext.length === 0) console.log(`${label.padEnd(20)} (no extends/mixes_in)`)
}
