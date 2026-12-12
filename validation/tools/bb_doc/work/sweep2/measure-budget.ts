// Measure the budget contract on the EXACT payload the handler returns.
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"

const corpus = "<corpus-root>/bettercap"
const projectId = getProjectId(corpus)
const ctx: any = { projectId, projectPath: corpus }

for (const mt of [300, 800, 2000, 8000, 16000]) {
  const r: any = await handler({ mode: "feature", target: "session", format: "json", maxTokens: mt }, ctx)
  const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
  const d = JSON.parse(text)
  const bytes = Buffer.byteLength(text, "utf8")
  const est = d.quality.budget.estimatedTokens
  console.log(`mt=${mt} handlerBytes=${bytes} est=${est} est*4=${est * 4} contract=${est * 4 >= bytes} passed=${d.quality.budget.passed}`)
}
process.exit(0)
