// VIZ-006: does `totalNodesAvailable` move when a filter the projection applies is set?
// The defect: it did not — 261,795 in every call — so the declared denominator was a set
// no page could reach.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); return JSON.parse(r.content.map((c: any) => c.text).join("\n")) }
const base = await ask({ maxNodes: 10 })
const excl = await ask({ maxNodes: 10, excludePatterns: ["lib"] })
const tests = await ask({ maxNodes: 10, includeTests: false })
const cases = [
  { label: "excludePatterns lib", total: excl.summary.totalNodesAvailable, baseTotal: base.summary.totalNodesAvailable, excludedSymbols: excl.data.excluded.symbols, recon: excl.summary.page.totalReconciliation },
  { label: "includeTests false", total: tests.summary.totalNodesAvailable, baseTotal: base.summary.totalNodesAvailable, excludedSymbols: tests.data.excluded.symbols, recon: tests.summary.page.totalReconciliation },
]
console.log(JSON.stringify({
  baseTotal: base.summary.totalNodesAvailable,
  cases,
  movesWithExclude: cases[0].total < cases[0].baseTotal,
  movesWithTests: cases[1].total < cases[1].baseTotal,
  // The reconciliation must ADD UP, not merely be present.
  reconAddsUp: cases.every((c) => c.recon.scopeMatches - c.recon.noiseRemoved === c.total),
  verdict: cases[0].total < cases[0].baseTotal && cases[1].total < cases[1].baseTotal && cases.every((c) => c.recon.scopeMatches - c.recon.noiseRemoved === c.total) ? "GREEN" : "RED",
}, null, 1))
process.exit(0)
