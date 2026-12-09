// IMP-001b: does `countVerification.complete === null` ("complete by construction")
// always coincide with a total that really IS the whole set? A numeric
// `totalCountIfKnown` published beside `ran:false` is only sound if total == shown.
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
const names = process.argv[3] ? process.argv[3].split(",") : ["build","initialize","formatAmount","joinSession","createSession","markRead","toMap","navigate"]
let bad = 0
for (const sym of names) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
  if (r.isError) { console.log(sym, "REFUSED"); continue }
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const s = j.summary
  const notMeasured = s.countVerification.complete === null
  const consistent = !notMeasured || (s.totalCountIfKnown !== null && s.totalCountIfKnown === s.shownCount)
  if (!consistent) bad++
  console.log(JSON.stringify({
    sym, truncated: s.truncated, reason: s.truncationReason,
    shown: s.shownCount, direct: s.directCount, total: s.totalCountIfKnown,
    cvComplete: s.countVerification.complete, cvRan: s.countVerification.ran,
    declaredCompleteByConstruction: notMeasured, CONSISTENT: consistent,
  }))
}
console.log(bad === 0 ? "IMP-001b: GREEN (no contradiction)" : `IMP-001b: RED (${bad} contradictions)`)
