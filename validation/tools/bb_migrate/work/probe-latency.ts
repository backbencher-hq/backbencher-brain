// Latency + answer quality on a real corpus, printed with the corpus counts.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"
const cases = [
  { id: "4c7590f1cba319aac298a50453c0ec440f2dc857", p: "session", t: "rust", label: "bettercap session" },
  { id: "7baab08fedaf7aa67a927f3908243a282e890c15", p: "lib/services/currency", t: "typescript", label: "SampleApp currency" },
  { id: "7baab08fedaf7aa67a927f3908243a282e890c15", p: "lib/services/api", t: "kotlin", label: "SampleApp api (100-cap)" },
]
const out: any[] = []
for (const c of cases) {
  const runs: number[] = []
  let r: any
  for (let i = 0; i < 3; i++) { const t0 = performance.now(); r = await generateMigrationPlans(c.id, { symbolNames: [], paths: [c.p], targetLanguage: c.t }); runs.push(performance.now() - t0) }
  runs.sort((a, b) => a - b)
  out.push({ label: c.label, ms: { min: +runs[0].toFixed(0), p50: +runs[1].toFixed(0), max: +runs[2].toFixed(0) },
    corpus: r.cohort.work, plans: r.plans.length, order: r.dependencyOrder.length,
    orderPlan: r.dependencyOrderPlan.length, waves: r.waves.length,
    namesInOrder: new Set(r.dependencyOrderPlan.map((e: any) => e.name)).size,
    plansActionable: r.dependencyOrderPlan.every((e: any) => e.symbolId && e.file !== "unknown") })
}
console.log(JSON.stringify(out, null, 2))
