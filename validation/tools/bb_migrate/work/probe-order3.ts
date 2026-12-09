// WHY are names absent from dependencyOrder? Kahn's algorithm never emits a node
// in a cycle OR downstream of one. The `cycles` field reports cycle MEMBERS only.
// So "absent" should equal cycleMembers U downstreamOf(cycleMembers). This checks
// that difference set directly against the emitted edge list.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"

const [projectId, targetLanguage, value] = [process.argv[2], process.argv[3] ?? "rust", process.argv[4] ?? "session"]
const result = await generateMigrationPlans(projectId, { symbolNames: [], paths: [value], targetLanguage })
const edges = result.dependencyGraph.edges
const order = new Set(result.dependencyOrder)
const cycleMembers = new Set(result.dependencyGraph.cycles.flat())
const planNames = [...new Set(result.plans.map((p: any) => String(p.componentName)))]

// downstream: follow dependent<-dependency... an edge {dependent, dependency} means
// dependent needs dependency. If dependency is stuck (in a cycle), dependent can
// never be emitted either. So propagate from cycle members along "is a dependency of".
const stuck = new Set(cycleMembers)
let changed = true
while (changed) {
  changed = false
  for (const e of edges) {
    if (stuck.has(e.dependency) && !stuck.has(e.dependent)) { stuck.add(e.dependent); changed = true }
  }
}
const absent = planNames.filter((n) => !order.has(n))
const explainedByCycleOrDownstream = absent.filter((n) => stuck.has(n))
const trulyUnexplained = absent.filter((n) => !stuck.has(n))
console.log(JSON.stringify({
  planNames: planNames.length,
  inOrder: planNames.filter((n) => order.has(n)).length,
  absent: absent.length,
  cycleMembersDeclared: cycleMembers.size,
  blockedByCycleIncludingDownstream: stuck.size,
  absentExplainedByCycleOrDownstream: explainedByCycleOrDownstream.length,
  absentUnexplained: trulyUnexplained.length,
  absentUnexplainedSamples: trulyUnexplained.slice(0, 20),
  downstreamOnlyNotDeclaredCyclic: absent.filter((n) => !cycleMembers.has(n) && stuck.has(n)).slice(0, 10),
}, null, 2))
