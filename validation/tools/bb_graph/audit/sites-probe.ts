import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/bettercap"
async function main() {
  const pid = getProjectId(DIR)
  const raw = await BrainDatabase.getRawInstance(pid, { readonly: true })
  // How many stored rows does NewDiscovery contribute?
  const n = (raw.prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND relationship_type='calls' AND target_symbol_id LIKE '%NewModuleHandler%' AND source_symbol_id LIKE '%net_recon.go%'`).get(pid) as any).c
  console.log("stored rows from net_recon.go -> NewModuleHandler:", n)
  const r: any = await graphTraversal(pid, "NewModuleHandler", { direction: "callers", maxDepth: 1, relationshipTypes: ["calls"] })
  const e = r.callers.find((x: any) => String(x.from).includes("net_recon.go"))
  console.log("edge callSite:", JSON.stringify(e?.callSite), "rowId:", e?.rowId)
  console.log("totalCallers:", r.summary?.totalCallers, "edges:", r.callers.length)
  console.log("unattributed:", JSON.stringify(r.summary?.unattributed))
  process.exit(0)
}
main()
