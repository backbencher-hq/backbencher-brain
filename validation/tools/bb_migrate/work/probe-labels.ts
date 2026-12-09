// WAVE LABEL INTEGRITY: a label should name one plan. Count duplicate labels.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"
const [projectId, tl, value] = [process.argv[2], process.argv[3] ?? "rust", process.argv[4] ?? "session"]
const r = await generateMigrationPlans(projectId, { symbolNames: [], paths: [value], targetLanguage: tl })
const per: any[] = []
for (let i = 0; i < r.waves.length; i++) {
  const labels = r.waves[i]
  const counts = new Map<string, number>()
  for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1)
  const dups = [...counts.entries()].filter(([, n]) => n > 1)
  per.push({ wave: i, labels: labels.length, distinctLabels: counts.size, duplicatedLabels: dups.length,
    worst: dups.sort((a, b) => b[1] - a[1]).slice(0, 3),
    plansInWave: r.cohort.wavePlan[i].symbols.length })
}
console.log(JSON.stringify({ waves: per, textLineLength: r.waves.reduce((n, w) => n + w.join(", ").length, 0) }, null, 2))
