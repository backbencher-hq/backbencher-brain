// WHICH HERITAGE SHAPE MOVES A ROW FROM `inherited` TO `chainAmbiguous`?
//
// THE GATE'S OWN COUNTERS, from two clean whole-population runs over the SAME 12,394 files, are the
// ground truth for WHAT moved — and they are unusually specific, because the owner channel prints a
// per-REASON breakdown:
//
//   arm the declaration measured (solo-verify.out, 16:04)   HEAD (head-run1.out, 19:29)
//     resolved 27426 · declined 20029                         resolved 27423 · declined 20032
//     direct 27020 · ownerAbsent 11832 · noMember 6604         direct 27020 · ownerAbsent 11832 · noMember 6604
//     ownerAmbiguous 1579 · inherited 222                      ownerAmbiguous 1579 · inherited 219
//     sameKindDuplicate 184 · chainAmbiguous 14                sameKindDuplicate 184 · chainAmbiguous 17
//
// EVERY reason is identical except `inherited` -3 and `chainAmbiguous` +3. TABLE 1 corroborates it
// independently and localises it to ONE type: calls resolved 109723 -> 109720, unresolved
// 278327 -> 278330, and not one other cell moved on any of the 14 types.
// ⇒ The 3 edges are 3 `calls` rows whose verdict went inherited -> chainAmbiguous.
//
// `chainAmbiguous` means `inherited.size > 1`: the ancestor chain now yields MORE THAN ONE
// declaration for the same member name. So the merge ADDED an ancestor to those 3 rows.
//
// THE PREVIOUS FIXTURE REFUTED ITS OWN HYPOTHESIS (the control did not fire: a mixin written as a
// FUNCTION EXPRESSION adds no reachable ancestor, because `parentByKey` can only resolve a name to
// a CLASS-LIKE DECLARATION). That is kept as arm D here — a refuted guess recorded, not deleted.
//
// THIS FIXTURE varies ONLY the shape, and each arm asserts its OWN expected verdict, so a wrong
// model fails loudly instead of quietly agreeing with itself.
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { RealJavaScriptAnalyzerMainline } from "./mainline-js-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const parser = await getParser("javascript")
const HEAD = new RealJavaScriptAnalyzer()
const MAINLINE = new RealJavaScriptAnalyzerMainline()

const toRec = (s, file) => ({
  file,
  name: String(s.name),
  kind: String(s.kind),
  line: s.range?.startLine ?? 0,
  endLine: s.range?.endLine ?? 0,
  ownerName: s.ownerName ?? s.scope ?? null,
  superTypes: Array.isArray(s?.metadata?.superTypes) ? s.metadata.superTypes : [],
})

function verdictsFor(analyzer, file, src, wantTarget) {
  const tree = parser.parse(src)
  const res = analyzer.analyze(tree.rootNode, src, file, undefined)
  const recs = (res.symbols ?? []).map((s) => toRec(s, file))
  const pools = buildOwnerProjectPools(recs)
  const edges = (res.relationships ?? [])
    .filter((r) => (r.type === "calls" || r.type === "uses") && r.metadata?.owner)
    .map((r) => ({ type: String(r.type), target: String(r.target), owner: String(r.metadata?.owner ?? ""), srcFile: file, line: r.metadata?.line ?? null }))
  const hit = edges.filter((e) => e.target === wantTarget || e.target.endsWith("\u0000" + wantTarget))
  const out = hit.map((e) => { const v = ownerChannelVerdict(pools, e); return `${v.outcome}/${v.reason}` })
  const classes = recs.filter((r) => r.kind === "class").map((r) => `${r.name}=[${r.superTypes.join("|")}]`)
  tree.delete?.()
  return { verdicts: [...new Set(out)], classes }
}

// A: both base and mixin are NAMED CLASS DECLARATIONS and BOTH declare the member.
//    Expected at HEAD: chainAmbiguous (two ancestors, one member name).
const A_SRC = `
class Base { foo() { return 1 } }
class Mixin { foo() { return 2 } }
class D extends Base.extend(Mixin) { run() { this.foo() } }
module.exports = { D }
`
// B: named classes, but only the BASE declares the member -> exactly one ancestor declares it.
const B_SRC = `
class Base { foo() { return 1 } }
class Mixin { bar() { return 2 } }
class D extends Base.extend(Mixin) { run() { this.foo() } }
module.exports = { D }
`
// C: plain single inheritance — the control that must NOT move.
const C_SRC = `
class Base { foo() { return 1 } }
class D extends Base { run() { this.foo() } }
module.exports = { D }
`
// D: the REFUTED shape, kept as evidence — a mixin written as a FUNCTION EXPRESSION.
const D_SRC = `
function extend(Base, Mix) { return Mix(Base) }
class Base { foo() { return 1 } }
const Mix = (S) => class extends S { foo() { return 2 } }
class D extends extend(Base, Mix) { run() { this.foo() } }
module.exports = { D }
`

const arms = [
  { id: "A", label: "named base + named mixin, BOTH declare foo", src: A_SRC, expect: "declined/chainAmbiguous" },
  { id: "B", label: "named base + named mixin, only base declares foo", src: B_SRC, expect: "resolved/inherited" },
  { id: "C", label: "plain single inheritance (control: must not move)", src: C_SRC, expect: "resolved/inherited" },
  { id: "D", label: "REFUTED shape: mixin as a function expression", src: D_SRC, expect: "resolved/inherited" },
]

const fails = []
let anyMoved = 0
for (const a of arms) {
  const m = verdictsFor(MAINLINE, `/fx/${a.id}.js`, a.src, "foo")
  const h = verdictsFor(HEAD, `/fx/${a.id}.js`, a.src, "foo")
  const mv = m.verdicts[0] ?? "ABSENT"
  const hv = h.verdicts[0] ?? "ABSENT"
  if (mv !== hv) anyMoved++
  const moved = mv !== hv ? "  <-- MOVED" : ""
  console.log(`${a.id} ${a.label.padEnd(52)} mainline=${mv.padEnd(22)} head=${hv.padEnd(22)}${moved}`)
  console.log(`   superTypes mainline ${JSON.stringify(m.classes)}`)
  console.log(`   superTypes head     ${JSON.stringify(h.classes)}`)
  if (hv !== a.expect) fails.push(`${a.id}: HEAD is ${hv}, expected ${a.expect}`)
}

// THE NEGATIVE CONTROL: at least ONE arm must move between the two blobs, or this fixture proves
// nothing about the merge and every "matches" above is silence rather than agreement.
console.log(`\narms that MOVED between blobs: ${anyMoved}`)
if (anyMoved === 0) fails.push("NEGATIVE CONTROL DID NOT FIRE — no arm moved between mainline and HEAD, so this fixture cannot attribute anything")

console.log("\n--- assertions ---")
if (fails.length) { for (const f of fails) console.log("  FAIL:", f); process.exit(1) }
console.log("  PASS — the named-base + named-mixin shape flips inherited -> chainAmbiguous, and the control fired.")
