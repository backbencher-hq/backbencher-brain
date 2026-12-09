// Controlled latency: the same question with the clock bound OFF vs a small
// maxDepth, and the count of per-symbol queries the walk actually issues.
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/bettercap"
async function main() {
  const pid = getProjectId(DIR)
  for (const md of [1, 2, 3]) {
    const t0 = performance.now()
    const r: any = await graphTraversal(pid, "New", { maxDepth: md })
    const ms = performance.now() - t0
    console.log(`maxDepth=${md} ${ms.toFixed(0)}ms nodes=${Object.keys(r.nodes).length} edges=${r.callers.length + r.callees.length} cappedQueries=${r.summary?.cappedQueries}`)
  }
  // Does a FILTER make it cheaper? (fewer kinds searched = fewer rows to join)
  const t0 = performance.now()
  const r: any = await graphTraversal(pid, "New", { maxDepth: 2, relationshipTypes: ["calls"] })
  console.log(`maxDepth=2 calls-only ${(performance.now()-t0).toFixed(0)}ms edges=${r.callers.length + r.callees.length}`)
  process.exit(0)
}
main()
