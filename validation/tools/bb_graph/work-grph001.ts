// GRPH-001 probe: what does the depth cap actually declare, and does the edge
// set change between adjacent depths? Read-only against the reference index.
import { graphTraversal } from "../../../src/intelligence/graph/graph-engine"
import { getProjectId } from "../../../src/cli/index"

const DIR = process.argv[2] || "<corpus-root>/SampleApp"
const SYMS = process.argv.slice(3).length ? process.argv.slice(3) : ["_processPayment", "_onSubmit"]

function key(dir: "callers" | "callees", edges: any[]): string[] {
  return edges.map((e) => `${e.relationshipType}|${e.from}|${e.to}|${e.callSite?.line ?? ""}|${e.depth}`).sort()
}

const projectId = await getProjectId(DIR)
for (const sym of SYMS) {
  console.log(`\n=== ${sym} ===`)
  for (const dir of ["callers", "callees"] as const) {
    let prev: { depth: number; edges: string[]; total: number } | null = null
    for (const maxDepth of [1, 2, 3, 5]) {
      const g: any = await graphTraversal(projectId, sym, { direction: dir, maxDepth })
      const edges = dir === "callers" ? g.callers : g.callees
      const ks = key(dir, edges)
      const s = g.summary
      const sameAsPrev = prev ? JSON.stringify(prev.edges) === JSON.stringify(ks) : null
      console.log(
        `  ${dir} maxDepth=${maxDepth} edges=${edges.length} truncated=${s.truncated} reasons=${JSON.stringify(s.truncationReasons)} maxDepthReached=${s.maxDepthReached} sameEdgesAsPrevDepth=${sameAsPrev}`,
      )
      prev = { depth: maxDepth, edges: ks, total: edges.length }
    }
  }
}
