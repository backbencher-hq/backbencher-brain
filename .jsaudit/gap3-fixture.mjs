// THE 3 EDGES' MECHANISM, DECIDED BY EXECUTION ON A FIXTURE BUILT FROM THE SPEC.
//
// THE GATE'S OWN COUNTERS, from the two clean whole-population runs over the SAME 12,394 files:
//
//   arm the declaration measured (16:04, mainline blob 2c14eec40)
//     owner channel: 47455 row(s) · resolved 27426 · declined 20029
//       (direct 27020 · ownerAbsent 11832 · noMember 6604 · ownerAmbiguous 1579 · inherited 222 ·
//        sameKindDuplicate 184 · chainAmbiguous 14)
//   HEAD (19:29, blob 0bf7feccd)
//     owner channel: 47455 row(s) · resolved 27423 · declined 20032
//       (… inherited 219 · chainAmbiguous 17)
//
// Every other reason is IDENTICAL. So the 3 edges are exactly: THREE rows that were
// `resolved/inherited` and are now `declined/chainAmbiguous`. TABLE 1 agrees independently —
// `calls` resolved 109723 -> 109720 and unresolved 278327 -> 278330, and NOT ONE OTHER CELL MOVED
// on any of the 14 types. So all 3 are `calls` rows.
//
// THE HYPOTHESIS THIS FIXTURE TESTS. The merge added the CALL-SHAPED heritage arm: a class written
// `X = Base.extend(Mixin)` now publishes BOTH the base AND each mixin in `metadata.superTypes`,
// where the branch-parent arm published only the NAMED base. `ownerChannelVerdict` walks
// `superTypesByKey` into an ancestor chain and resolves a member found on exactly ONE ancestor;
// TWO ancestors declaring the same member name make `inherited.size === 2` -> `chainAmbiguous`.
//
// THE ARMS (each is a separate project, so no pool is shared):
//   A  named heritage only: `class A extends B {}` , B declares `foo`            -> 1 ancestor
//   B  call-shaped, base and mixin declare DIFFERENT members                       -> 1 ancestor
//   C  call-shaped, base and mixin declare the SAME member, called on `this`       -> 2 ancestors
//   D  NEGATIVE CONTROL: A's verdict must NOT move when C's fixture is the one changed, and the
//      probe must report the planted flip — if the probe cannot see C's flip, its silence on the
//      unplanted rows is not evidence.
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
const toEdge = (r, file) => ({
  type: String(r.type),
  target: String(r.target),
  owner: String(r.metadata?.owner ?? ""),
  srcFile: file,
  line: r.metadata?.line ?? null,
})

/** run one project (one file) through BOTH blobs and report each blob's verdict for the edge. */
function arm(label, file, src, wantTarget) {
  const out = { label, file }
  const tree = parser.parse(src)
  for (const [name, analyzer] of [["mainline", MAINLINE], ["head", HEAD]]) {
    const res = analyzer.analyze(tree.rootNode, src, file, undefined)
    const recs = (res.symbols ?? []).map((s) => toRec(s, file))
    const pools = buildOwnerProjectPools(recs)
    const edges = (res.relationships ?? [])
      .filter((r) => (r.type === "calls" || r.type === "uses") && r.metadata?.owner)
      .map((r) => toEdge(r, file))
    const hit = edges.filter((e) => e.target === wantTarget || e.target.endsWith("\u0000" + wantTarget))
    const verdicts = hit.map((e) => {
      const v = ownerChannelVerdict(pools, e)
      return `${v.outcome}/${v.reason}`
    })
    const classSym = recs.filter((r) => r.kind === "class").map((r) => `${r.name}:[${r.superTypes.join("|")}]`)
    out[name] = { verdicts: [...new Set(verdicts)], superTypesOfClasses: classSym }
  }
  tree.delete?.()
  return out
}

// ── ARM A: a NAMED heritage, one ancestor declares the member. Both blobs must agree.
const A = arm("A named heritage, B declares foo", "/fixture/a.js", `
class B { foo() { return 1 } }
class A extends B { run() { this.foo() } }
module.exports = { A, B }
`, "foo")

// ── ARM B: CALL-SHAPED heritage where base and mixin declare DIFFERENT members.
//    The mixin adds an ancestor, but only ONE of them declares `foo`, so `inherited.size` is 1.
const B = arm("B call-shaped, base/mixin declare DIFFERENT members", "/fixture/b.js", `
function extend(Base, Mix) { return Mix(Base) }
class Base { foo() { return 1 } }
const Mix = (S) => class extends S { bar() { return 2 } }
class C extends extend(Base, Mix) { run() { this.foo() } }
module.exports = { C }
`, "foo")

// ── ARM C: CALL-SHAPED heritage where base and mixin declare the SAME member name `foo`.
//    Under the named arm only `Base` is an ancestor; under the call-shaped arm BOTH are, so the
//    member is inherited from two ancestors and the verdict must flip to chainAmbiguous.
const C = arm("C call-shaped, base/mixin declare the SAME member", "/fixture/c.js", `
function extend(Base, Mix) { return Mix(Base) }
class Base { foo() { return 1 } }
const Mix = (S) => class extends S { foo() { return 2 } }
class D extends extend(Base, Mix) { run() { this.foo() } }
module.exports = { D }
`, "foo")

const arms = [A, B, C]
console.log(JSON.stringify(arms, null, 1))

// ── THE ASSERTIONS, and each one can fail.
const fails = []
const v = (x, blob) => (x[blob].verdicts[0] ?? "ABSENT")
if (v(A, "head") !== v(A, "mainline")) fails.push(`A moved between blobs (${v(A,"mainline")} -> ${v(A,"head")}) — the fixture is not isolating the call-shaped arm`)
if (v(B, "head") !== v(B, "mainline")) fails.push(`B moved between blobs (${v(B,"mainline")} -> ${v(B,"head")}) — a mixin with a DIFFERENT member must not change the verdict`)
if (v(C, "mainline") !== "resolved/inherited") fails.push(`C's mainline arm is ${v(C,"mainline")}, expected resolved/inherited`)
if (v(C, "head") !== "declined/chainAmbiguous") fails.push(`C's HEAD arm is ${v(C,"head")}, expected declined/chainAmbiguous — the flip is NOT reproduced`)
// THE NEGATIVE CONTROL: the probe must be able to FAIL. If C did not flip, the whole attribution is
// unsupported and this check says so rather than reporting a green.
const controlFired = v(C, "mainline") !== v(C, "head")
if (!controlFired) fails.push("NEGATIVE CONTROL DID NOT FIRE — the probe saw no flip at all, so it cannot be trusted to report one")

console.log("\n--- assertions ---")
console.log("A (named)          :", v(A, "mainline"), "->", v(A, "head"), "| superTypes", A.head.superTypesOfClasses)
console.log("B (diff members)   :", v(B, "mainline"), "->", v(B, "head"), "| superTypes", B.head.superTypesOfClasses)
console.log("C (SAME member)    :", v(C, "mainline"), "->", v(C, "head"), "| superTypes", C.head.superTypesOfClasses)
console.log("NEGATIVE CONTROL   :", controlFired ? "FIRED (C's verdict moved)" : "DID NOT FIRE")
if (fails.length) { console.log("FAIL:"); for (const f of fails) console.log("  -", f); process.exit(1) }
console.log("PASS — the call-shaped heritage arm is the mechanism, and the control fired.")
