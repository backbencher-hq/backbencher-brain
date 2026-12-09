// IMP-001c: on a real HUB, do the two wall ceilings fire and declare themselves,
// and does the node budget bind? SampleApp `copyWith` has 947 stored dependents.
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
for (const sym of ["copyWith", "fromJson", "contains", "map"]) {
  const runs: any[] = []
  for (let i = 0; i < 3; i++) {
    const t0 = Date.now()
    const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
    const ms = Date.now() - t0
    const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
    const s = j.summary
    runs.push({ ms, shown: s.shownCount, total: s.totalCountIfKnown, direct: s.directCount,
      truncated: s.truncated, reason: s.truncationReason,
      walkExhausted: s.traversal.walkTimeExhausted, cv: s.countVerification,
      reproducible: s.reproducible, bytes: s.payloadBytes, dropped: s.droppedRows })
  }
  console.log(sym, JSON.stringify(runs))
}
