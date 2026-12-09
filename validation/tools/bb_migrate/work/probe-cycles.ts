// Are the DECLARED cycles real? A declared cycle [a,b] must have edges
// a->b and b->a (transitively) in the emitted edge list. A false cycle claim
// would be as bad as a missing one: it tells a team those components cannot be
// ordered when they can.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"

const [projectId, targetLanguage, value] = [process.argv[2], process.argv[3] ?? "rust", process.argv[4] ?? "session"]
const result = await generateMigrationPlans(projectId, { symbolNames: [], paths: [value], targetLanguage })
const adjacency = new Map<string, Set<string>>()
for (const e of result.dependencyGraph.edges) {
  const s = adjacency.get(e.dependent) ?? new Set<string>()
  s.add(e.dependency) // dependent -> dependency
  adjacency.set(e.dependent, s)
}
const reaches = (from: string, to: string): boolean => {
  const seen = new Set<string>(); const stack = [from]
  while (stack.length) {
    const cur = stack.pop()!
    if (cur === to) return true
    if (seen.has(cur)) continue
    seen.add(cur)
    for (const n of adjacency.get(cur) ?? []) stack.push(n)
  }
  return false
}
let genuine = 0, falseClaims = 0
const falseSamples: any[] = []
for (const cycle of result.dependencyGraph.cycles) {
  // Every member must reach every other member AND itself through a non-empty path.
  let ok = true
  for (const a of cycle) {
    let back = false
    for (const n of adjacency.get(a) ?? []) { if (reaches(n, a)) { back = true; break } }
    if (!back) { ok = false; break }
  }
  if (ok) genuine++
  else { falseClaims++; if (falseSamples.length < 5) falseSamples.push(cycle) }
}
console.log(JSON.stringify({
  cyclesDeclared: result.dependencyGraph.cycles.length,
  genuineCycles: genuine,
  falseCycleClaims: falseClaims,
  falseSamples,
  orderingStatus: result.dependencyGraph.orderingStatus,
}, null, 2))
