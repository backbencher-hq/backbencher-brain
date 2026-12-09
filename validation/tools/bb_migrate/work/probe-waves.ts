// WAVE INTEGRITY: does each wave contain each PLAN exactly once?
// `waves` is label text; `cohort.wavePlan` is the machine view claiming "every
// plan appears exactly once". Both are checked.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"

const [projectId, targetLanguage, value] = [process.argv[2], process.argv[3] ?? "rust", process.argv[4] ?? "session"]
const result = await generateMigrationPlans(projectId, { symbolNames: [], paths: [value], targetLanguage })

const report: any[] = []
let duplicateSymbolIds = 0, duplicateNamesWithinWave = 0, labelCount = 0, planCount = result.plans.length
for (let i = 0; i < result.cohort.wavePlan.length; i++) {
  const w = result.cohort.wavePlan[i]
  const ids = w.symbols.map((s: any) => s.symbolId)
  const idSet = new Set(ids)
  const nameSet = new Set(w.symbols.map((s: any) => s.name))
  const labels = result.waves[i] ?? []
  labelCount += labels.length
  const dupIds = ids.length - idSet.size
  const dupNames = w.symbols.length - nameSet.size
  duplicateSymbolIds += dupIds
  duplicateNamesWithinWave += dupNames
  report.push({ wave: w.wave, plans: w.symbols.length, distinctSymbolIds: idSet.size, duplicateSymbolIds: dupIds, distinctNames: nameSet.size, labels: labels.length })
}
// Every plan should appear in exactly one wavePlan entry.
const allIds = result.cohort.wavePlan.flatMap((w: any) => w.symbols.map((s: any) => s.symbolId))
const planIds = result.plans.map((p: any) => p.symbolId)
const missing = planIds.filter((id: string) => !allIds.includes(id))
console.log(JSON.stringify({
  plans: planCount,
  waves: result.cohort.wavePlan.length,
  totalWavePlanEntries: allIds.length,
  duplicateSymbolIds,
  duplicateNamesWithinWave,
  totalWaveLabels: labelCount,
  plansMissingFromWavePlan: missing.length,
  perWave: report,
}, null, 2))
