// Does the depth cap withhold IN-SCOPE evidence? An edge has `depth` = the depth
// of the node it was found from; a walk of maxDepth M may emit edges of depth
// M-1 and shallower. So compare the depth<=M-1 subset of the maxDepth M+1 answer
// with the whole maxDepth M answer. Identical => the cap cut only out-of-scope
// edges => `truncated` was false on every such answer.
import { graphTraversal } from "../../../src/intelligence/graph/graph-engine"
import { getProjectId } from "../../../src/cli/index"
const DIR = process.argv[2]
const projectId = await getProjectId(DIR)
const syms = process.argv.slice(3)
const key = (e: any) => `${e.rowId}|${e.from}|${e.to}|${e.depth}`
for (const sym of syms) {
  for (const dir of ["callers", "callees"] as const) {
    const runs: Record<number, any[]> = {}
    for (const md of [2, 3, 4, 5, 6]) {
      const g: any = await graphTraversal(projectId, sym, { direction: dir, maxDepth: md, timeBudgetMs: 0 })
      runs[md] = dir === "callers" ? g.callers : g.callees
    }
    for (const md of [2, 3, 4, 5]) {
      const inScopeAtM = runs[md].map(key).sort()
      const subsetOfM1 = runs[md + 1].filter((e: any) => e.depth <= md - 1).map(key).sort()
      const missing = inScopeAtM.filter((k: string) => !subsetOfM1.includes(k))
      const extra = subsetOfM1.filter((k: string) => !inScopeAtM.includes(k))
      console.log(`  ${dir} maxDepth=${md}: inScopeLoss(edges at depth<=${md - 1} present at md=${md + 1} but missing at md=${md}) missing=${missing.length} extra=${extra.length}`)
      if (missing.length) console.log(`      e.g. missing: ${JSON.stringify(missing.slice(0, 3))}`)
    }
  }
}
