// Is walk latency a function of NODE COUNT (per-symbol query fan-out)? Measure
// the same root with an explicit edge budget that forces fewer nodes, and record
// ms-per-node. A flat ms/query with growing node count = N+1 fan-out.
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/bettercap"
async function main() {
  const pid = getProjectId(DIR)
  console.log("budget  ms      nodes  edges  ms/node  ms/edge")
  for (const maxEdges of [5, 20, 50, 200, 1000]) {
    const t0 = performance.now()
    const r: any = await graphTraversal(pid, "New", { maxDepth: 2, maxEdges })
    const ms = performance.now() - t0
    const n = Object.keys(r.nodes).length
    const e = r.callers.length + r.callees.length
    console.log(`${String(maxEdges).padEnd(6)}  ${ms.toFixed(0).padStart(6)}  ${String(n).padStart(5)}  ${String(e).padStart(5)}  ${(ms/Math.max(1,n)).toFixed(1).padStart(7)}  ${(ms/Math.max(1,e)).toFixed(1).padStart(7)}`)
  }
  process.exit(0)
}
main()
