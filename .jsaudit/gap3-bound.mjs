// THE 3 EDGES: headed at the BOUND-SPELLING arm. Every arm asserts its own expectation.
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { RealJavaScriptAnalyzerMainline } from "./mainline-js-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const parser = await getParser("javascript")
const HEAD = new RealJavaScriptAnalyzer(), MAINLINE = new RealJavaScriptAnalyzerMainline()
const toRec = (s, file) => ({ file, name: String(s.name), kind: String(s.kind),
  line: s.range?.startLine ?? 0, endLine: s.range?.endLine ?? 0,
  ownerName: s.ownerName ?? s.scope ?? null,
  superTypes: Array.isArray(s?.metadata?.superTypes) ? s.metadata.superTypes : [] })

function run(an, file, src, want) {
  const tree = parser.parse(src)
  const res = an.analyze(tree.rootNode, src, file, undefined)
  const recs = (res.symbols ?? []).map((s) => toRec(s, file))
  const pools = buildOwnerProjectPools(recs)
  const edges = (res.relationships ?? []).filter((r) => (r.type === "calls" || r.type === "uses") && r.metadata?.owner)
    .map((r) => ({ type: String(r.type), target: String(r.target), owner: String(r.metadata?.owner ?? ""), srcFile: file, line: r.metadata?.line ?? null }))
  const hit = edges.filter((e) => e.target === want || e.target.endsWith("\u0000" + want))
  const v = hit.map((e) => { const x = ownerChannelVerdict(pools, e); return `${x.outcome}/${x.reason}` })
  const cls = recs.filter((r) => r.kind === "class").map((r) => `${r.name}=[${r.superTypes.map(s=>JSON.stringify(s)).join(",")}]`)
  tree.delete?.()
  return { v: [...new Set(v)], cls }
}

// A FUNCTION-SCOPED base is a lexical binding -> published with BINDING_SEP at HEAD.
const SRC = `
function make() {
  class Base { foo() { return 1 } }
  class Child extends Base { run() { this.foo() } }
  return Child
}
module.exports = { make }
`
const m = run(MAINLINE, "/fx/bound.js", SRC, "foo")
const h = run(HEAD, "/fx/bound.js", SRC, "foo")
console.log("mainline:", JSON.stringify(m))
console.log("head    :", JSON.stringify(h))
const moved = m.v[0] !== h.v[0]
console.log("\nMOVED:", moved, "| control fired:", moved ? "YES" : "NO")
if (!moved) { console.log("REFUTED — this shape does not move; no attribution claimed."); process.exit(1) }
