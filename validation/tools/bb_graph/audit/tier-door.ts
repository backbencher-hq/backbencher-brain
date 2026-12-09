import { getProjectId } from "../../../../src/cli/index"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
const DIR = process.cwd() + "/validation/tools/_grph3-ml/fixtures"
async function main() {
  const h = createToolHandlers()
  const res: any = await h["bb_graph"]!({ symbol: "gammaC", direction: "callers" } as any, { projectId: getProjectId(DIR), projectPath: DIR })
  const txt = String(res?.content?.[0]?.text ?? "")
  if (res?.isError) { console.log("ERR", txt.slice(0,200)); process.exit(1) }
  const j = JSON.parse(txt)
  const edges = [...(j.data?.callers ?? []), ...(j.data?.callees ?? [])]
  for (const e of edges) console.log(JSON.stringify({ tier: e.tier, claim: e.storedTierClaim, basis: e.bindingBasis, kind: e.relationshipType }))
  process.exit(0)
}
main()
