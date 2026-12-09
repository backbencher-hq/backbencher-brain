// IMP-001: are the DECLARED byte budget and the two wall ceilings evaluated, and does
// each fire a DECLARED flag when it does? Also: is the byte budget's own rule name sound?
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
for (const sym of ["initialize", "formatAmount", "getRawInstance", "build"]) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
  if (r.isError) { console.log(sym, "REFUSED:", r.content[0].text.slice(0, 100)); continue }
  const txt = r.content.map((i: any) => i.text).join("\n")
  const j = JSON.parse(txt)
  const s = j.summary
  console.log(JSON.stringify({
    sym, actualBytes: txt.length,
    declaredPayloadBytes: s.payloadBytes, declaredBudgetBytes: s.payloadBudgetBytes,
    // An over/understated declaration is the defect to look for.
    bytesDeclaredAtLeastActual: s.payloadBytes >= txt.length,
    byteBudgetExhausted: s.byteBudgetExhausted, byteBudgetRule: s.byteBudgetRule,
    droppedRows: s.droppedRows, droppedByArray: s.droppedByArray,
    walkTimeCeilingMs: s.budget.walkTimeCeilingMs, walkTimeExhausted: s.traversal.walkTimeExhausted,
    totalTimeCeilingMs: s.budget.totalTimeCeilingMs, countVerification: s.countVerification,
    callDeadlineMs: s.budget.callDeadlineMs, reproducible: s.reproducible,
  }))
}
