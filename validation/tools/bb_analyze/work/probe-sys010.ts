// probe-sys010.ts — SYS-010: do the three doors agree on ONE fact?
import { callAnalyze } from "./harness"
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const NAME = process.argv[3] ?? "dispose"
const pid = getProjectId(DIR) as any

const a = await callAnalyze(DIR, { mode: "callers", target: NAME })
const g = await graphTraversal(pid, NAME, { direction: "callers", maxDepth: 5, timeBudgetMs: 2000 })
const impactHandler = (createToolHandlers() as any)["bb_impact"]
const impactRes = await impactHandler({ symbol: NAME }, { projectId: pid, projectPath: DIR })
const impact = JSON.parse(impactRes.content[0].text)

const show = (tool: string, rm: any, extra: any) => {
  console.log(`\n${tool}:`)
  console.log("  rootMatch:", JSON.stringify(rm))
  console.log("  " + extra)
}
show("bb_analyze", a.json?.rootResolution, `rootCandidates=${a.json?.rootCandidates} totalCallers=${a.json?.summary?.totalCallers} crossCopy=${JSON.stringify(a.json?.summary?.crossCopy)}`)
show("bb_graph", g.rootResolution, `rootCandidates=${g.rootCandidates} totalCallers=${g.summary?.totalCallers}`)
show("bb_impact", impact.rootMatch, `crossCopy=${JSON.stringify(impact.crossCopy)}`)
