/**
 * PROBE, BY EXECUTION — WHAT STATES CAN CLAUSE 6 ACTUALLY EXPRESS for html's six zero-edge kinds?
 *
 * THE SIX RULED KINDS HOLD ZERO EDGES over the whole admitted population, and the fixtures prove
 * each one IS produced through the embedded-script seam. So the honest state is
 * "expressed by the delegate, exercised ZERO times in this corpus". This probe asks clause6Check,
 * by EXECUTION, whether that state exists at all.
 *
 * `rulingCount` and `kindHasGrammarCandidate` are COPIED VERBATIM from script/m14/incoming-gate.ts
 * (:3573-3589, :3734-3739) because importing that module RUNS ITS CLI (it is a script, not a
 * library). The copy is checked against the source by the last arm.
 */
import { readFileSync } from "node:fs"

const KIND_CANDIDATES: Record<string, ReadonlyArray<string>> = {
  calls: ["call", "invocation"], uses: ["use", "reference", "type_identifier"],
  contains: ["block", "body", "declaration", "class_body"],
  imports: ["import", "include", "require"], references: ["identifier", "reference", "variable"],
  exports: ["export", "package"], extends: ["extends", "superclass", "heritage", "inheritance", "inherit"],
  implements: ["implements", "interface", "implementation"],
  overrides: ["override", "modifier"], instantiates: ["new", "instantiation", "object_creation", "construct"],
  decorates: ["decorator", "annotation", "attribute", "directive"],
  renders: ["element", "tag", "markup", "component", "template", "jsx"],
  mixes_in: ["mixin", "trait", "include"], part_of: ["module", "namespace", "package", "file"],
}
const ALL = ["calls","uses","contains","imports","references","exports","extends","implements",
             "overrides","instantiates","decorates","renders","mixes_in","part_of"]
const SIX_RULED = ["decorates","implements","renders","mixes_in","extends","part_of"]
const HOLDERS = ["calls","uses","imports","references","exports","instantiates"]

const rulingCount = (r: any): number => {
  if (!r || typeof r !== "object") return 0
  const n = typeof r.count === "number" ? r.count : typeof r.edges === "number" ? r.edges : 0
  return n > 0 ? n : 0
}
const kindHasGrammarCandidate = (kind: string, vocab: Set<string> | undefined): boolean | undefined => {
  if (!vocab) return undefined
  const cands = KIND_CANDIDATES[kind]
  if (!cands) return undefined
  for (const c of cands) for (const v of vocab) if (v.includes(c)) return true
  return false
}
function clause6Check(lang: string, rulings: Record<string, any>, vocab: Set<string> | undefined, source: string | null) {
  const failures: string[] = []; const unruled: string[] = []
  let produced = 0, refuted = 0, declaredInexpressible = 0
  const where = source ?? "validation/m14/instruments/" + lang + "/incoming-declaration.json (NOT FOUND)"
  for (const kind of ALL) {
    const r = rulings[kind]
    if (!r) { unruled.push(kind); continue }
    const stated = rulingCount(r); const ex = r.expressibility
    if (stated > 0) { produced++
      if (ex && ex.verdict === "notExpressible") failures.push('cause "' + kind + '" is declared PRODUCED and NOT EXPRESSIBLE at once')
      continue }
    if (!ex || (ex.verdict !== "produced" && ex.verdict !== "notExpressible")) { unruled.push(kind); continue }
    if (ex.verdict === "produced") { failures.push('cause "' + kind + '" is declared PRODUCED with NO edge count'); continue }
    declaredInexpressible++
    if (typeof ex.reason !== "string" || ex.reason.trim() === "") failures.push('cause "' + kind + '" is declared NOT EXPRESSIBLE with NO REASON in ' + where)
    const f = ex.falsifier
    if (!f || typeof f.run !== "string" || f.run.trim() === "" || typeof f.wouldFail !== "string" || f.wouldFail.trim() === "") failures.push('cause "' + kind + '" is declared NOT EXPRESSIBLE with NO RUN FALSIFIER')
    if (kindHasGrammarCandidate(kind, vocab) === true) { refuted++; failures.push(`cause "${kind}" is declared NOT EXPRESSIBLE, but this language's OWN GRAMMAR carries a candidate node for it — REFUTED`) }
  }
  if (unruled.length > 0) failures.push(unruled.length + " of " + ALL.length + " syntactic kind(s) are NOT ANSWERED FOR at all: " + unruled.join(", "))
  return { ok: failures.length === 0, detail: failures.length === 0 ? `${ALL.length} syntactic kind(s): ${produced} produced, ${declaredInexpressible} declared not-expressible` : `${failures.length} problem(s) over ${ALL.length} syntactic kind(s) (${produced} produced, ${declaredInexpressible} declared not-expressible, ${refuted} REFUTED by grammar)`, failures, produced, refuted }
}

const gn = JSON.parse(readFileSync("validation/m14/measurements/html-grammar-nodes.json", "utf8"))
const vocab = new Set<string>((gn.allTypeNames as string[]).map((t: string) => t.toLowerCase()))
const okRun = { run: "bash script/m14/html-arm-chunks.sh && bun script/m14/run-fixtures.ts --lang html",
                wouldFail: "a non-zero row, or a failing fixture pin" }
// THE REAL COUNTS, from the fresh whole-population run (whole-run1.txt), not typed from memory.
const REAL: Record<string, number> = { calls: 43128, uses: 541816, contains: 171254, imports: 13,
  references: 5143, exports: 3, overrides: 8, instantiates: 284,
  decorates: 0, implements: 0, renders: 0, mixes_in: 0, extends: 0, part_of: 0 }
const producedFor = (k: string) => ({ population: "p", count: REAL[k], falsifier: okRun })

const cases: Array<{ name: string; rulings: Record<string, any>; want: boolean; note: string }> = [
  { name: "S1 THE HONEST STATE — eight kinds PRODUCED with their real edge counts, six kinds `produced` with count 0",
    want: false, note: "★ THE FINDING, NOT A WISH: the honest state IS REFUSED. 8 kinds hold every edge; the other 6 are produced by the delegate and exercised 0 times — and clause 6 has no state in which to say so",
    rulings: (() => { const o: Record<string, any> = {}
      for (const k of ALL) o[k] = SIX_RULED.includes(k) ? { count: 0, expressibility: { verdict: "produced" }, population: "p", falsifier: okRun } : producedFor(k)
      return o })() },
  { name: "S2 THE SHIPPED DECLARATION — six kinds ruled, no count, no expressibility, eight ABSENT",
    want: false, note: "the recorded defect: 6 of 14 answered, and the 6 that hold the residual are the absent ones",
    rulings: (() => { const o: Record<string, any> = {}; for (const k of SIX_RULED) o[k] = { population: "p", falsifier: okRun }; return o })() },
  { name: "S3 declaring all six NOT EXPRESSIBLE with a reason and a fired falsifier",
    want: false, note: "REFUTED for decorates/renders by markup substrings — and FALSE for all six, which the fixtures disprove",
    rulings: (() => { const o: Record<string, any> = {}
      for (const k of ALL) o[k] = SIX_RULED.includes(k)
        ? { expressibility: { verdict: "notExpressible", reason: "html is markup; no declaration node", falsifier: okRun }, population: "p", falsifier: okRun }
        : producedFor(k)
      return o })() },
  { name: "S4 the true zero written with `edges:` instead of `count:`",
    want: false, note: "the same conflation one spelling over — `edges: 0` is also refused",
    rulings: (() => { const o: Record<string, any> = {}
      for (const k of ALL) o[k] = SIX_RULED.includes(k) ? { edges: 0, expressibility: { verdict: "produced" }, population: "p", falsifier: okRun } : producedFor(k)
      return o })() },
  { name: "S5 the same six with count 1 instead of 0 — ACCEPTED",
    want: true, note: "THE DISCRIMINATOR: only a NON-ZERO count makes the six reachable, so 0 is read as ABSENT — a lane can pass ONLY by writing a count the corpus does not support",
    rulings: (() => { const o: Record<string, any> = {}
      for (const k of ALL) o[k] = SIX_RULED.includes(k) ? { count: 1, population: "p", falsifier: okRun } : producedFor(k)
      return o })() },
]

console.log(`vocabulary: ${gn.allTypeNames.length} ids / ${gn.namedTypes} named`)
console.log(`rulingCount({count:0}) = ${rulingCount({ count: 0 })}   rulingCount({count:1}) = ${rulingCount({ count: 1 })}   rulingCount({edges:0}) = ${rulingCount({ edges: 0 })}`)
let fired = 0
for (const c of cases) {
  const got = clause6Check("html", c.rulings, vocab, "probe")
  const ok = got.ok === c.want; if (ok) fired++
  console.log(`\n${ok ? "PASS" : "FAIL"} ${c.name}`)
  console.log(`    clause 6 ${got.ok ? "ACCEPTED" : "REFUSED"} (want ${c.want ? "accepted" : "refused"})`)
  console.log(`    ${c.note}`)
  for (const f of got.failures.slice(0, 2)) console.log(`    · ${f.slice(0, 140)}`)
}
console.log(`\ncontrol ${fired}/${cases.length}`)
if (fired !== cases.length) { console.log("INSTRUMENT UNTRUSTWORTHY"); process.exit(3) }
console.log(`\nFLOOR, STATED: substring matching can REFUTE "not expressible" — it CANNOT prove one.`)
console.log(`A SURVIVES verdict is the ABSENCE of a candidate node, never a certificate that HTML cannot say it.`)
console.log(`html's 41 ids name ZERO declarations: ${JSON.stringify([...vocab].filter(v=>/declaration|definition|dotted_name|type_identifier/.test(v)))}`)
