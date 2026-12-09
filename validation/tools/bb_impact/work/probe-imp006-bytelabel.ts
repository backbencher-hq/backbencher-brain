// IMP-006: `byteBudgetRule` names an exhaustion rule on answers where
// `byteBudgetExhausted:false`. A field that always names a failure state is not a declaration.
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
let flagged = 0, n = 0
for (const sym of ["build","initialize","joinSession","formatAmount","copyWith","WalletResult"]) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
  if (r.isError) continue
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const s = j.summary
  n++
  const bad = s.byteBudgetExhausted === false && typeof s.byteBudgetRule === "string" && s.byteBudgetRule.length > 0
  if (bad) flagged++
  console.log(JSON.stringify({ sym, exhausted: s.byteBudgetExhausted, rule: s.byteBudgetRule, dropped: s.droppedRows, MISLEADING: bad }))
}
console.log(`IMP-006: ${flagged}/${n} answers name an exhaustion rule while NOT exhausted`)
