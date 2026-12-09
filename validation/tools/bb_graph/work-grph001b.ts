import { graphTraversal } from "../../../src/intelligence/graph/graph-engine"
import { getProjectId } from "../../../src/cli/index"
const DIR = process.argv[2]
const projectId = await getProjectId(DIR)
for (const sym of process.argv.slice(3)) {
  console.log(`\n=== ${sym} callers: does the cap EVER clear? ===`)
  for (const maxDepth of [1, 2, 3, 4, 5, 6, 8, 10]) {
    const g: any = await graphTraversal(projectId, sym, { direction: "callers", maxDepth, timeBudgetMs: 0 })
    const s = g.summary
    console.log(`  maxDepth=${maxDepth} edges=${g.callers.length} truncated=${s.truncated} reasons=${JSON.stringify(s.truncationReasons)} reached=${s.maxDepthReached}`)
  }
}
