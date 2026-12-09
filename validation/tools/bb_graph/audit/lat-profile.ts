// Where does the time go? Separate the RESOLVE step from the WALK, and depth 1
// from depth 2, so a latency number names the layer that costs.
import { getProjectId } from "../../../../src/cli/index"
import { resolveGraphRootDetailed, graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/bettercap"
async function main() {
  const pid = getProjectId(DIR)
  for (const sym of ["Error", "New"]) {
    let t = performance.now()
    for (let i = 0; i < 5; i++) await resolveGraphRootDetailed(pid, sym)
    console.log(`${sym} resolve      ${((performance.now()-t)/5).toFixed(0)}ms`)
    for (const md of [1, 2]) {
      t = performance.now()
      for (let i = 0; i < 3; i++) await graphTraversal(pid, sym, { maxDepth: md })
      console.log(`${sym} walk depth=${md} ${((performance.now()-t)/3).toFixed(0)}ms`)
    }
  }
  process.exit(0)
}
main()
