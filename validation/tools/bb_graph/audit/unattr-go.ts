import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/bettercap"
async function main() {
  for (const sym of ["NewModuleHandler", "NewStringParameter", "Error"]) {
    const r: any = await graphTraversal(getProjectId(DIR), sym, { direction: "callers", maxDepth: 1, relationshipTypes: ["calls"] })
    console.log(sym, "-> totalCallers:", r.summary?.totalCallers, "unattributed:", JSON.stringify(r.summary?.unattributed))
  }
  process.exit(0)
}
main()
