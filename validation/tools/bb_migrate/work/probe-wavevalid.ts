// A WAVE SCHEDULE must put every dependency in an EARLIER wave than its dependent.
// If it does not, the plan tells two teams to work in parallel on dependent code.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"
const [projectId, tl, value] = [process.argv[2], process.argv[3] ?? "rust", process.argv[4] ?? "session"]
const r = await generateMigrationPlans(projectId, { symbolNames: [], paths: [value], targetLanguage: tl })
const waveOf = new Map<string, number>()
for (const w of r.cohort.wavePlan) for (const s of w.symbols) waveOf.set(s.name, w.wave)
let violations = 0; const samples: string[] = []
for (const e of r.dependencyGraph.edges) {
  const dw = waveOf.get(e.dependency), ew = waveOf.get(e.dependent)
  if (dw === undefined || ew === undefined) continue
  if (dw >= ew) { violations++; if (samples.length < 8) samples.push(`${e.dependency}(w${dw}) !< ${e.dependent}(w${ew})`) }
}
console.log(JSON.stringify({ waves: r.cohort.wavePlan.length, edges: r.dependencyGraph.edges.length,
  waveOrderViolations: violations, samples, orderingStatus: r.dependencyGraph.orderingStatus }, null, 2))
