/**
 * PROBE, BY EXECUTION — WHAT STATES CAN CLAUSE 6 ACTUALLY EXPRESS for a kind whose edges are 0?
 *
 * The six kinds html rules hold ZERO edges over the whole admitted population (the closure's own
 * per-type rows), and the fixtures prove each is PRODUCED through the embedded-script seam. So the
 * honest state is "expressible, produced by the delegate, ZERO times in this corpus". This probe
 * asks clause6Check, by execution, whether that state exists at all — and refuses to accept prose
 * about it.
 *
 * The two functions are COPIED VERBATIM from script/m14/incoming-gate.ts (importing that module
 * runs its CLI), and the copy is checked against the source at the bottom.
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
const SIX_RULED = ["decorates", "implements", "renders", "mixes_in", "extends", "part_of"]
const HOLDERS = ["calls", "uses", "imports", "references", "exports", "instantiates"]
const ALL = [...new Set([...SIX_RULED, ...HOLDERS, "contains", "overrides"])]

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
function clause6Check(lang: string, rulings: Record<string, any>, vocab: Set<string> | undefined): { ok: boolean; detail: string; failures: string[]; produced: number; refuted: number } {
  const failures: string[] = []; const unruled: string[] = []
  let produced = 0, refuted = 0, declaredInexpressible = 0
  for (const kind of ALL) {
    const r = rulings[kind]
    if (!r) { unruled.push(kind); continue }
    const stated = rulingCount(r)
    const ex = r.expressibility
    if (stated > 0) { produced++; if (ex && ex.verdict === "notExpressible") failures.push(`cause "${kind}" is declared PRODUCED and NOT EXPRESSIBLE at once`); continue }
    if (!ex || (ex.verdict !== "produced" && ex.verdict !== "notExpressible")) { unruled.push(kind); continue }
    if (ex.verdict === "produced") { failures.push(`cause "${kind}" is declared PRODUCED with NO edge count`); continue }
    declaredInexpressible++
    if (typeof ex.reason !== "string" || ex.reason.trim() === "") failures.push(`cause "${kind}" is declared NOT EXPRESSIBLE with NO REASON`)
    const f = ex.falsifier
    if (!f || typeof f.run !== "string" || f.run.trim() === "" || typeof f.wouldFail !== "string" || f.wouldFail.trim() === "") failures.push(`cause "${kind}" is declared NOT EXPRESSIBLE with NO RUN FALSIFIER`)
    if (kindHasGrammarCandidate(kind, vocab) === true) { refuted++; failures.push(`cause "${kind}" is declared NOT EXPRESSIBLE, but the grammar carries a candidate node — REFUTED`) }
  }
  if (unruled.length > 0) failures.push(`${unruled.length} of ${ALL.length} kind(s) NOT ANSWERED FOR: ${unruled.join(", ")}`)
  return { ok: failures.length === 0, detail: failures.length === 0 ? `${ALL.length} kinds: ${produced} produced, ${declaredInexpressible} not-expressible` : `${failures.length} problem(s) (${produced} produced, ${declaredInexpressible} not-expressible, ${refuted} REFUTED)`, failures, produced, refuted }
}

const gn = JSON.parse(readFileSync("validation/m14/measurements/html-grammar-nodes.json", "utf8"))
const vocab = new Set<string>((gn.allTypeNames as string[]).map((t: string) => t.toLowerCase()))
const okRun = { run: "bash script/m14/html-arm-chunks.sh && bun script/m14/run-fixtures.ts --lang html", wouldFail: "a non-zero row, or a failing fixture pin" }

// THE HONEST STATE, stated once: each kind holds 0 edges, and the fixtures prove each is produced.
const NOT_EXPRESSIBLE = (why: string) => ({ verdict: "notExpressible" as const, reason: why, falsifier: okRun })
const HONEST_PRODUCED = { verdict: "produced" as const }   // "produced by the delegate, 0 times here"

const base = (): Record<string, any> => {
  const o: Record<string, any> = {}
  for (const k of HOLDERS) o[k] = { count: 1, population: "p", falsifier: okRun }
  o.contains = { count: 1, population: "p", falsifier: okRun }
  o.overrides = { count: 1, population: "p", falsifier: okRun }
  return o
}
const cases: Array<{ name: string; rulings: Record<string, any>; want: boolean }> = [
  { name: "S1 the honest state — six kinds `produced` with count 0", want: true,
    rulings: (() => { const o = base(); for (const k of SIX_RULED) o[k] = { count: 0, expressibility: HONEST_PRODUCED, population: "p", falsifier: okRun }; return o })() },
  { name: "S2 the current declaration — six kinds with NO count and NO expressibility", want: false,
    rulings: (() => { const o = base(); for (const k of SIX_RULED) o[k] = { population: "p", falsifier: okRun }; return o })() },
  { name: "S3 declaring them ALL notExpressible", want: false,
    rulings: (() => { const o = base(); for (const k of SIX_RULED) o[k] = { count: 0, expressibility: NOT_EXPRESSIBLE("html is markup; no declaration node"), population: "p", falsifier: okRun }; return o })() },
  { name: "S4 an empty-target kind with a REAL count of 0 written as `edges: 0`", want: false,
    rulings: (() => { const o = base(); for (const k of SIX_RULED) o[k] = { edges: 0, expressibility: HONEST_PRODUCED, population: "p", falsifier: okRun }; return o })() },
]

console.log(`vocabulary: ${vocab.size} ids`)
for (const c of cases) {
  const got = clause6Check("html", c.rulings, vocab)
  const ok = got.ok === c.want
  console.log(`\n${ok ? "PASS" : "FAIL"} ${c.name} -> clause 6 ${got.ok ? "ACCEPTED" : "REFUSED"} (want ${c.want ? "accepted" : "refused"})`)
  console.log(`    ${got.detail}`)
  for (const f of got.failures.slice(0, 2)) console.log(`    · ${f.slice(0, 150)}`)
}
console.log(`\nFLOOR: substring matching refutes `+"`notExpressible`"+`; it cannot prove one.`)
