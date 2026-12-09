import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/SampleApp/website/src"
async function main() {
  const r: any = await graphTraversal(getProjectId(DIR), "Skeleton", { direction: "callers", maxDepth: 1 })
  const kinds: Record<string, number> = {}
  let ext = 0
  for (const e of r.callers) { kinds[e.relationshipType] = (kinds[e.relationshipType] ?? 0) + 1; if (e.targetBasis === "external") ext++ }
  console.log("callers:", r.callers.length, "kinds:", JSON.stringify(kinds))
  console.log("external-basis edges:", ext)
  console.log("unattributed:", JSON.stringify(r.summary?.unattributed))
  // Are the null-target renders visible in the CALLEES direction of their sources?
  console.log("crossCopy:", JSON.stringify(r.summary?.crossCopy))
  process.exit(0)
}
main()
