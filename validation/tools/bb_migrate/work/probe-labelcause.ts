// WHY does the trailing wave have 111 labels for 63 plans?
// Hypothesis: `waves` contains the NAME once per plan, and renderName() expands
// each occurrence to ALL plans under that name -> N occurrences x N labels.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"
const [projectId, tl, value] = [process.argv[2], process.argv[3] ?? "rust", process.argv[4] ?? "session"]
const r = await generateMigrationPlans(projectId, { symbolNames: [], paths: [value], targetLanguage: tl })
const plansByName = new Map<string, number>()
for (const p of r.plans) plansByName.set(String(p.componentName), (plansByName.get(String(p.componentName)) ?? 0) + 1)
// Reconstruct: for the count of raw wave entries we can infer label formula.
let formula = 0
for (const w of r.cohort.wavePlan) {
  const nameCounts = new Map<string, number>()
  for (const s of w.symbols) nameCounts.set(s.name, (nameCounts.get(s.name) ?? 0) + 1)
  for (const [name, n] of nameCounts) formula += n * (plansByName.get(name) ?? 1)
}
console.log(JSON.stringify({
  plans: r.plans.length,
  totalLabelsEmitted: r.waves.reduce((n, w) => n + w.length, 0),
  predictedByOccurrencesXPlansPerName: formula,
  theoryHolds: formula === r.waves.reduce((n, w) => n + w.length, 0),
  duplicateNamesExample: [...plansByName.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 5),
}, null, 2))
