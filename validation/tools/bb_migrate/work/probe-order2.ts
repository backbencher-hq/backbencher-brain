// Does the order account for every plan, or only the acyclic part?
// The claim to test: a plan absent from dependencyOrder is either (a) declared
// cyclic, or (b) silently dropped.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"

const [projectId, targetLanguage, value] = [process.argv[2], process.argv[3] ?? "rust", process.argv[4] ?? "session"]
const result = await generateMigrationPlans(projectId, { symbolNames: [], paths: [value], targetLanguage })
const order = new Set(result.dependencyOrder)
const cycleMembers = new Set(result.dependencyGraph.cycles.flat())
const planNames = [...new Set(result.plans.map((p: any) => String(p.componentName)))]
const absent = planNames.filter((n) => !order.has(n))
const absentDeclared = absent.filter((n) => cycleMembers.has(n))
const absentUndeclared = absent.filter((n) => !cycleMembers.has(n))
const waveLabels = result.waves.flat()
const waveCovered = planNames.filter((n) => waveLabels.some((l) => l === n || l.startsWith(`${n} (`)))
console.log(JSON.stringify({
  plans: result.plans.length, distinctPlanNames: planNames.length,
  orderLength: result.dependencyOrder.length,
  orderingStatus: result.dependencyGraph.orderingStatus,
  cyclesDeclared: result.dependencyGraph.cycles.length,
  cycleMemberNames: cycleMembers.size,
  absentFromOrder: absent.length,
  absentAndDeclaredCyclic: absentDeclared.length,
  absentUndeclared: absentUndeclared.length,
  absentUndeclaredSamples: absentUndeclared.slice(0, 15),
  waveLabels: waveLabels.length,
  planNamesCoveredByWaves: waveCovered.length,
  plansNotCoveredByWaves: planNames.length - waveCovered.length,
  planNamesNotCoveredSamples: planNames.filter((n) => !waveCovered.includes(n)).slice(0, 15),
}, null, 2))
