// Does the UNRESOLVED ARM surface external-named callees, so the graph is not
// silently dropping the 85-96% of call rows that bind to an external name?
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = process.cwd() + "/validation/tools/_grph3-ml/fx2"
async function main() {
  const pid = getProjectId(DIR)
  for (const sym of ["alpha", "beta"]) {
    const r: any = await graphTraversal(pid, sym, { direction: "callees", maxDepth: 2 })
    const nodes = r.nodes ?? {}
    const out = r.callees.map((e: any) => ({ to: nodes[e.to]?.name ?? e.to, ext: nodes[e.to]?.isExternal === true, basis: e.targetBasis, depth: e.depth }))
    console.log(`${sym} callees:`, JSON.stringify(out))
  }
  process.exit(0)
}
main()
