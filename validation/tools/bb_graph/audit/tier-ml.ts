import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = process.cwd() + "/validation/tools/_grph3-ml/fixtures"
async function main() {
  const r: any = await graphTraversal(getProjectId(DIR), "betaC", { direction: "callers", maxDepth: 1 })
  console.log("EDGE KEYS:", Object.keys(r.callers[0] ?? {}).join(", "))
  for (const e of r.callers) console.log(JSON.stringify({ tier: e.tier, claim: e.storedTierClaim, basis: e.bindingBasis, kind: e.relationshipType, conf: e.confidence, meta: e.metadata }))
  process.exit(0)
}
main()
