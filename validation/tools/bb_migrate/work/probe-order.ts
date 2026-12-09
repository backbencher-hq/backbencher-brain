// TOPOLOGICAL VALIDITY PROBE — the decisive property.
// Runs the real tool in-process and checks that dependencyOrder places no
// component before something it depends on, using the tool's OWN emitted
// dependencyGraph.edges as the ground truth (so the check is about ordering,
// not about whether the edges are right).
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"

const projectId = process.argv[2]
const targetLanguage = process.argv[3] ?? "rust"
const selector = process.argv[4] ?? "paths"
const value = process.argv[5] ?? "session"

const request: any = { symbolNames: [], targetLanguage }
if (selector === "paths") request.paths = [value]
else request.symbolNames = [value]

const result = await generateMigrationPlans(projectId, request)
const order: string[] = result.dependencyOrder
const edges = result.dependencyGraph.edges
const cycles = result.dependencyGraph.cycles
const status = result.dependencyGraph.orderingStatus

const pos = new Map<string, number>()
order.forEach((n, i) => pos.set(n, i))

let violations = 0
const samples: string[] = []
for (const e of edges) {
  const di = pos.get(e.dependency)   // must come FIRST
  const ei = pos.get(e.dependent)    // must come AFTER
  if (di === undefined || ei === undefined) continue // endpoint out of the order: not an ordering violation
  if (di > ei) {
    violations++
    if (samples.length < 10) samples.push(`${e.dependency}(${di}) must precede ${e.dependent}(${ei}) [${e.relationshipType}]`)
  }
}

const orderSet = new Set(order)
const plansNotInOrder = result.plans.map((p: any) => String(p.componentName)).filter((n: string) => !orderSet.has(n))

console.log(JSON.stringify({
  corpus: projectId,
  target: targetLanguage,
  selector: `${selector}=${value}`,
  plans: result.plans.length,
  distinctPlanNames: new Set(result.plans.map((p: any) => String(p.componentName))).size,
  orderLength: order.length,
  edgeCount: edges.length,
  orderingStatus: status,
  cyclesDeclared: cycles.length,
  cycles,
  violations,
  violationSamples: samples,
  plansMissingFromOrder: plansNotInOrder.length,
  plansMissingSamples: plansNotInOrder.slice(0, 10),
  waves: result.waves.length,
}, null, 2))
