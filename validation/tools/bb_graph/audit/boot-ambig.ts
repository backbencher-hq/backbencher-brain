import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = process.cwd() + "/validation/tools/_grph3-ml/fixtures"
async function main() {
  const pid = getProjectId(DIR)
  const bare: any = await graphTraversal(pid, "boot", { direction: "callees", maxDepth: 2 })
  console.log("BARE boot -> root:", bare.root?.relativePath, "| nameMatches:", bare.rootResolution?.nameMatches, "| via:", bare.rootResolution?.via, "| disambig:", bare.rootResolution?.disambiguatedBy)
  console.log("  crossCopy:", JSON.stringify(bare.summary?.crossCopy))
  const pinned: any = await graphTraversal(pid, "boot", { direction: "callees", maxDepth: 2, rootFile: "rust/main.rs" })
  const nodes = pinned.nodes ?? {}
  const names = pinned.callees.map((e: any) => nodes[e.to]?.name ?? e.to)
  console.log("FILE main.rs -> root:", pinned.root?.relativePath, "| disambig:", pinned.rootResolution?.disambiguatedBy, "| callees:", JSON.stringify(names))
  process.exit(0)
}
main()
