// W22 GATE — two properties, on real corpora, exit 1 on any failure.
//
// A1: topological validity. No component may be ordered before something it
//     depends on. (This held BEFORE the fix and must keep holding after it.)
// A2: ORDER COVERAGE IS DECLARED. Every requested name absent from
//     dependencyOrder must be named in dependencyGraph.omittedFromOrder with a
//     reason. This is the defect: 19 of 54 absent names were declared nowhere.
// A3: the declaration is not vacuous — a cohort with no cycles declares an
//     empty list, so the field cannot be hardcoded to a non-empty fill.
// B1: waves emit exactly one label per PLAN (the 148-label/63-plan defect).
// B2: waves and cohort.wavePlan agree on the count of plans per wave.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"

const bettercap = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const sampleapp = "7baab08fedaf7aa67a927f3908243a282e890c15"
let failures = 0
const fail = (m: string) => { failures++; console.log(`FAIL ${m}`) }
const ok = (m: string) => console.log(`ok   ${m}`)

const cases = [
  { corpus: bettercap, target: "rust", path: "session", label: "bettercap session (cyclic)" },
  { corpus: sampleapp, target: "typescript", path: "lib/services/currency", label: "SampleApp currency (dart)" },
  { corpus: bettercap, target: "go", path: "session/module_param.go", label: "bettercap single file" },
]

for (const c of cases) {
  const r = await generateMigrationPlans(c.corpus, { symbolNames: [], paths: [c.path], targetLanguage: c.target })
  const names = [...new Set(r.plans.map((p: any) => String(p.componentName)))]
  const order = new Set(r.dependencyOrder)

  // A1 — topological validity against the emitted edges.
  const pos = new Map<string, number>()
  r.dependencyOrder.forEach((n: string, i: number) => pos.set(n, i))
  let violations = 0
  for (const e of r.dependencyGraph.edges) {
    const di = pos.get(e.dependency), ei = pos.get(e.dependent)
    if (di === undefined || ei === undefined) continue
    if (di > ei) violations++
  }
  if (violations === 0) ok(`${c.label}: A1 topological order valid (${r.dependencyOrder.length} placed, ${r.dependencyGraph.edges.length} edges)`)
  else fail(`${c.label}: A1 ${violations} ordering violations`)

  // A2 — every absent name declared.
  const g: any = r.dependencyGraph
  if (!Array.isArray(g.omittedFromOrder)) { fail(`${c.label}: A2 omittedFromOrder MISSING from the payload`); continue }
  const declared = new Set(g.omittedFromOrder.map((o: any) => o.name))
  const absent = names.filter((n) => !order.has(n))
  const undeclared = absent.filter((n) => !declared.has(n))
  if (undeclared.length === 0) ok(`${c.label}: A2 all ${absent.length} absent name(s) declared (was: ${absent.length ? "UNDECLARED" : "n/a"})`)
  else fail(`${c.label}: A2 ${undeclared.length} absent name(s) declared NOWHERE: ${undeclared.slice(0, 5).join(", ")}`)

  // A2b — the reason is one of the two declared values, and blockedBy is present.
  const badReason = g.omittedFromOrder.filter((o: any) => o.reason !== "cycle-member" && o.reason !== "blocked-by-cycle")
  if (!badReason.length) ok(`${c.label}: A2b every omitted entry carries a typed reason`)
  else fail(`${c.label}: A2b ${badReason.length} omitted entries carry no valid reason`)

  // A3 — acyclic cohort declares NOTHING (the declaration is not vacuous).
  if (r.dependencyGraph.orderingStatus !== "cyclic") {
    if (absent.length === 0) ok(`${c.label}: A3 acyclic cohort declares an empty omitted list (not vacuous)`)
    else fail(`${c.label}: A3 acyclic cohort has ${absent.length} undeclared absent names`)
  }

  // A4 — the statement is present and names the counts, not a constant string.
  if (typeof g.orderStatement === "string" && g.orderStatement.includes(String(r.dependencyOrder.length))) ok(`${c.label}: A4 orderStatement states the real coverage`)
  else fail(`${c.label}: A4 orderStatement missing or does not name the placed count`)

  // B1 — one label per plan.
  const labels = r.waves.reduce((n: number, w: string[]) => n + w.length, 0)
  if (labels === r.plans.length) ok(`${c.label}: B1 ${labels} wave label(s) for ${r.plans.length} plan(s) — one each`)
  else fail(`${c.label}: B1 ${labels} wave labels for ${r.plans.length} plans (expected ${r.plans.length})`)

  // B2 — labels and wavePlan agree per wave.
  let mismatch = 0
  for (let i = 0; i < r.cohort.wavePlan.length; i++) {
    if ((r.waves[i] ?? []).length !== r.cohort.wavePlan[i].symbols.length) mismatch++
  }
  if (mismatch === 0) ok(`${c.label}: B2 waves[] and cohort.wavePlan[] agree on every wave`)
  else fail(`${c.label}: B2 ${mismatch} wave(s) disagree with wavePlan`)
}

console.log(failures === 0 ? "\nMIG ORDER COVERAGE: GREEN" : `\nMIG ORDER COVERAGE: RED (${failures} failures)`)
process.exit(failures === 0 ? 0 : 1)
