// probe-depth-cost.ts — what does each depth cost in time and payload?
// Decides whether bb_analyze can converge on bb_graph's depth 5 default.
import { callAnalyze } from "./harness"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
import { getProjectId } from "../../../../src/cli/index"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(DIR)
for (const target of ["dispose", "build", "title"]) {
  for (const depth of [3, 5]) {
    const t0 = performance.now()
    let r: any
    try { r = await graphTraversal(pid as any, target, { direction: "callers", maxDepth: depth, timeBudgetMs: 2000 }) }
    catch { console.log(`${target} depth=${depth}: not found`); continue }
    const ms = Math.round(performance.now() - t0)
    console.log(`${target} depth=${depth}: callers=${r.callers.length} totalCallers=${r.summary?.totalCallers} truncated=${r.summary?.truncated} reason=${r.summary?.truncationReason} nodes=${Object.keys(r.nodes).length} walk=${ms}ms`)
  }
}
