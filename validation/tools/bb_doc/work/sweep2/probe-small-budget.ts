import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const ctx: any = { projectId: getProjectId("<corpus-root>/bettercap"), projectPath: "<corpus-root>/bettercap" }
// A budget far below the minimum honest rendering: the answer must SAY it cannot fit.
for (const mt of [1, 50, 300, 1500]) {
  const r: any = await handler({ mode: "project", format: "json", maxTokens: mt }, ctx)
  const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
  const d = JSON.parse(text)
  const shortfall = (d.unknowns ?? []).filter((u: any) => u.reason === "output-budget")
  const bytes = Buffer.byteLength(text, "utf8")
  console.log(`mt=${mt}: passed=${d.quality.budget.passed} est=${d.quality.budget.estimatedTokens} bytes=${bytes} est*4>=bytes=${d.quality.budget.estimatedTokens * 4 >= bytes}`)
  console.log(`   shortfall unknown: ${shortfall.length ? shortfall[0].statement.slice(0, 150) : "NONE"}`)
}
process.exit(0)
