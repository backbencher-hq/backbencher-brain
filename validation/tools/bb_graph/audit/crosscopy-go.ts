import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/bettercap"
async function main() {
  const r: any = await graphTraversal(getProjectId(DIR), "createMockSession", { direction: "callers", maxDepth: 1, relationshipTypes: ["calls"] })
  console.log("totalCallers:", r.summary?.totalCallers, "edges:", r.callers.length)
  console.log("rootResolution:", JSON.stringify(r.rootResolution))
  console.log("scope:", JSON.stringify(r.summary?.scope))
  console.log("crossCopy:", JSON.stringify(r.summary?.crossCopy))
  process.exit(0)
}
main()
