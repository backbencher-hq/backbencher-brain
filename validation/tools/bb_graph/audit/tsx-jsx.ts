// TSX/JSX: a React component is RENDERED, not CALLED. Does bb_graph surface it
// under the default kind set (which includes renders/instantiates/references)?
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/SampleApp/website/src"
async function main() {
  const pid = getProjectId(DIR)
  for (const sym of ["FmsPricingInner"]) {
    const def: any = await graphTraversal(pid, sym, { direction: "callers", maxDepth: 1 })
    const kinds: Record<string, number> = {}
    for (const e of def.callers) kinds[e.relationshipType] = (kinds[e.relationshipType] ?? 0) + 1
    console.log(`DEFAULT kinds  ${sym}: ${def.callers.length} callers, kinds=${JSON.stringify(kinds)}`)
    const callsOnly: any = await graphTraversal(pid, sym, { direction: "callers", maxDepth: 1, relationshipTypes: ["calls"] })
    console.log(`calls ONLY     ${sym}: ${callsOnly.callers.length} callers  <-- this is why a calls-only census misses JSX`)
    const rend: any = await graphTraversal(pid, sym, { direction: "callers", maxDepth: 1, relationshipTypes: ["renders"] })
    console.log(`renders ONLY   ${sym}: ${rend.callers.length} callers`)
  }
  process.exit(0)
}
main()
