// Same comparison, but an edge's identity is (rowId,from,to) — NOT its depth,
// because `depth` is documented as "how far the walk went", not the shortest
// distance. An edge re-found at a different walk depth is the SAME edge.
import { graphTraversal } from "../../../src/intelligence/graph/graph-engine"
import { getProjectId } from "../../../src/cli/index"
const projectId = await getProjectId(process.argv[2])
const syms = process.argv.slice(3)
const id = (e: any) => `${e.rowId}|${e.from}|${e.to}`
for (const sym of syms) {
  for (const dir of ["callers", "callees"] as const) {
    const runs: Record<number, any[]> = {}
    for (const md of [1, 2, 3, 4, 5, 6]) {
      const g: any = await graphTraversal(projectId, sym, { direction: dir, maxDepth: md, timeBudgetMs: 0 })
      runs[md] = dir === "callers" ? g.callers : g.callees
    }
    for (const md of [1, 2, 3, 4, 5]) {
      const mine = new Set(runs[md].map(id))
      const deeper = new Set(runs[md + 1].map(id))
      const lost = [...mine].filter((k) => !deeper.has(k)).length
      const gained = [...deeper].filter((k) => !mine.has(k)).length
      console.log(`  ${sym} ${dir} md=${md}: edges=${mine.size} nextDepthEdges=${deeper.size} lostAtNext=${lost} gainedAtNext=${gained}`)
    }
  }
}
