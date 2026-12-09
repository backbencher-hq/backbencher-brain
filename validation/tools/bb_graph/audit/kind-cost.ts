// Is the 14-kind default walk's cost a property of the KIND SET? Measure per-kind
// fan-out on the same root, one kind at a time, so the cliff is attributable.
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/bettercap"
const KINDS = ["calls","uses","references","contains","imports","exports","instantiates","extends","implements","overrides","decorates","renders","mixes_in","part_of"]
async function main() {
  const pid = getProjectId(DIR)
  console.log("kind           ms     nodes  edges")
  for (const k of KINDS) {
    const t0 = performance.now()
    const r: any = await graphTraversal(pid, "New", { maxDepth: 2, relationshipTypes: [k] })
    console.log(`${k.padEnd(14)} ${(performance.now()-t0).toFixed(0).padStart(5)}  ${String(Object.keys(r.nodes).length).padStart(5)}  ${String(r.callers.length + r.callees.length).padStart(5)}`)
  }
  const t0 = performance.now()
  const all: any = await graphTraversal(pid, "New", { maxDepth: 2 })
  console.log(`ALL-14         ${(performance.now()-t0).toFixed(0).padStart(5)}  ${String(Object.keys(all.nodes).length).padStart(5)}  ${String(all.callers.length + all.callees.length).padStart(5)}`)
  process.exit(0)
}
main()
