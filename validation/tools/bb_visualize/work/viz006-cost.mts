// VIZ-006 cost check — the bb_health lesson: a per-symbol probe that is invisible on a
// fixture can be a 600x regression on the 262,997-symbol corpus. The noise count is a
// per-PATH aggregate, so its cost is measured at BOTH ends of the corpus.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const time = async (label: string, args: any) => {
  const t = Date.now()
  const r = await h({ format: "json", ...args }, ctx)
  const j = JSON.parse(r.content.map((c: any) => c.text).join("\n"))
  return { label, ms: Date.now() - t, total: j.summary?.totalNodesAvailable, recon: j.summary?.page?.totalReconciliation }
}
const rows = []
rows.push(await time("project default", { maxNodes: 10 }))
rows.push(await time("project excludePatterns", { maxNodes: 10, excludePatterns: ["lib"] }))
rows.push(await time("project includeTests=false", { maxNodes: 10, includeTests: false }))
rows.push(await time("module wallet (small scope)", { maxNodes: 10, scope: "module", target: "lib/features/wallet" }))
rows.push(await time("symbol scope", { maxNodes: 10, scope: "symbol", target: "build" }))
console.log(JSON.stringify(rows, null, 1))
process.exit(0)
