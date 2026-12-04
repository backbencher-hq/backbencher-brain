/**
 * CLAUSE 6 — EVERY ONE OF THE 14 SYNTACTIC KINDS IS ANSWERED FOR, probed against the SHIPPED
 * declaration rather than read.
 *
 * ## What it answers
 *
 * `incoming-gate.ts`'s `clause6Check` reads the declaration and asks, per kind: PRODUCED with a
 * numeric count, or NOT EXPRESSIBLE with a reason and a run falsifier that survives the grammar
 * refuter. This probe asks the SAME question of the shipped file, and adds the two checks the gate
 * cannot state as one line:
 *
 *   · A ZERO-RESIDUAL KIND MUST CARRY `expressibility.verdict = "produced"` — "produced, measured
 *     zero" is a measurement, and a bare `count: 0` with no reason is the html defect (its six
 *     rulings carried `count: None`).
 *   · THE 14 COUNTS MUST SUM TO THE DECLARATION'S TOTAL RESIDUAL (amb(decl) + unresolved over all
 *     every type) — a declaration whose own parts do not add to its total is a count that does not
 *     close, which is what clause 3 is FOR.
 *
 * ## The controls (a probe that cannot fail is not evidence)
 *
 *   C1 a kind REMOVED from the shipped declaration FAILS the probe — the silence arm.
 *   C2 a zero-residual kind whose `expressibility.verdict` is not "produced" FAILS it.
 *   C3 a zero-residual kind with no `reason` FAILS it.
 *   C4 a zero-residual kind with no run falsifier FAILS it.
 *   C5 a count shifted by one edge FAILS the partition arm (the sum no longer equals the total).
 *   C6 the UNMODIFIED shipped declaration PASSES — a control that refuses everything also
 *      "catches" every defect and is the same failure wearing the opposite mask.
 *
 * READ-ONLY. Writes nothing.
 *
 * Run: bun validation/m14/fixtures/rust/clause6-kind-census.mts
 * Exit: 0 every kind answered and the partition exact · 1 otherwise.
 */
import { readFileSync } from "node:fs"

const KINDS = "calls imports extends implements uses references contains instantiates overrides exports decorates renders mixes_in part_of".split(" ")
const DECL = new URL("../../instruments/rust/incoming-declaration.json", import.meta.url).pathname
const base = JSON.parse(readFileSync(DECL, "utf8"))

/** The probe. Returns the failures it found, so a control arm can be judged by them. */
function probe(d: any): { failures: string[]; answered: number; withCount: number; sum: number; total: number } {
  const failures: string[] = []
  const cr = d.causeRulings ?? {}
  const answered = KINDS.filter((k) => Object.prototype.hasOwnProperty.call(cr, k))
  const missing = KINDS.filter((k) => !answered.includes(k))
  if (missing.length) failures.push(`${missing.length} of 14 kind(s) are NOT ANSWERED FOR at all: ${missing.join(", ")}`)
  let sum = 0
  let withCount = 0
  for (const k of answered) {
    const r = cr[k]
    const n = typeof r?.count === "number" ? r.count : typeof r?.edges === "number" ? r.edges : undefined
    if (n === undefined) { failures.push(`cause "${k}" is declared PRODUCED with NO edge count`); continue }
    withCount++
    sum += n
    if (n === 0) {
      const ex = r?.expressibility
      if (!ex || ex.verdict !== "produced") {
        failures.push(`cause "${k}" has residual 0 but carries NO expressibility ruling with verdict "produced" — a bare zero is silence`)
        continue
      }
      if (typeof ex.reason !== "string" || ex.reason.trim() === "") failures.push(`cause "${k}" is declared produced-zero with NO REASON`)
      const f = ex.falsifier
      if (!f || typeof f.run !== "string" || f.run.trim() === "" || typeof f.wouldFail !== "string" || f.wouldFail.trim() === "") {
        failures.push(`cause "${k}" is declared produced-zero with NO RUN FALSIFIER`)
      }
    }
  }
  // THE DECLARATION'S OWN TOTAL RESIDUAL, from its per-type closure rows (NOT from the rulings being
  // checked). ★ THE FORMULA WAS `ambiguous + otherUnresolved` AND IT READ 150,388 — 9,899 TOO HIGH —
  // because `otherUnresolved` is NOT the arm's `unresolved` column: it FOLDS bindOK (9,899) in beside
  // it, so the bucket is a COARSENING and not a term of the eleven-term closure. The residual clause 3
  // prices is `amb(decl) + unresolved`, and the declaration already carries both under `closure` —
  // reading them there is reading the arm's own number instead of re-deriving a coarsening and
  // calling the difference a defect. A probe that computes its own denominator measures itself.
  const total = Object.values(d.types ?? {}).reduce((n: number, v: any) => n + (v.closure?.ambDecl ?? 0) + (v.closure?.unresolved ?? 0), 0)
  if (sum !== total) failures.push(`the 14 kind rulings sum to ${sum} but the declaration's own per-type residual is ${total} — the partition does not close`)
  return { failures, answered: answered.length, withCount, sum, total }
}

const clone = (): any => JSON.parse(JSON.stringify(base))

const arms: Array<{ name: string; want: boolean; d: any }> = [
  { name: "R1 the SHIPPED declaration — all 14 answered, partition exact", want: true, d: clone() },
  { name: "C1 a kind REMOVED (the silence arm)", want: false, d: (() => { const x = clone(); delete x.causeRulings.calls; return x })() },
  { name: "C2 a zero-residual kind whose verdict is NOT produced", want: false, d: (() => { const x = clone(); x.causeRulings.contains.expressibility.verdict = "notExpressible"; return x })() },
  { name: "C3 a zero-residual kind with NO reason", want: false, d: (() => { const x = clone(); delete x.causeRulings.contains.expressibility.reason; return x })() },
  { name: "C4 a zero-residual kind with NO run falsifier", want: false, d: (() => { const x = clone(); delete x.causeRulings.contains.expressibility.falsifier; return x })() },
  { name: "C5 one kind's count shifted by ONE edge (the partition arm)", want: false, d: (() => { const x = clone(); x.causeRulings.calls.count += 1; return x })() },
  { name: "C6 a kind declared PRODUCED with NO count", want: false, d: (() => { const x = clone(); delete x.causeRulings.uses.count; return x })() },
]

let bad = 0
const shipped = probe(base)
console.log(`clause 6 kind census — ${shipped.answered} of 14 kind(s) answered, ${shipped.withCount} with a numeric count`)
console.log(`  rulings sum ${shipped.sum} · the declaration's own per-type residual ${shipped.total} · EXACT ${shipped.sum === shipped.total}`)
console.log(`  zero-residual kinds carrying expressibility: ` +
  KINDS.filter((k) => (base.causeRulings?.[k]?.count ?? -1) === 0).map((k) => `${k}[${base.causeRulings[k].expressibility?.verdict ?? "-"}]`).join(" · "))
console.log()
for (const a of arms) {
  const got = probe(a.d)
  const ok = (got.failures.length === 0) === a.want
  if (!ok) bad++
  console.log(`${ok ? "ok  " : "FAIL"}  ${a.name}`)
  if (got.failures.length) for (const f of got.failures.slice(0, 2)) console.log(`        - ${f}`)
}
console.log()
if (bad > 0) { console.log(`FAIL — ${bad} control arm(s) behaved contrary to the bar; the probe is broken before the declaration is judged`); process.exit(1) }
console.log(`PASS — all 14 syntactic kinds ANSWERED FOR over this population: each is PRODUCED with a numeric count (${shipped.withCount}/14), the partition closes exactly (${shipped.sum} = ${shipped.total}), and every zero-residual kind carries a reason, a run falsifier and verdict "produced".`)
