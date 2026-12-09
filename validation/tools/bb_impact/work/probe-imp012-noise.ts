// IMP-012: the answer states a noise POLICY but no noise COUNT. A reader cannot
// tell "3 dependents exist" from "3 dependents survived hiding 45".
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const h = (createToolHandlers() as any).bb_impact
const proj = "<corpus-root>/SampleApp"
let fail = 0
for (const sym of ["markRead", "joinSession", "createSession"]) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: getProjectId(proj) })
  if (r.isError) { console.log(sym, "REFUSED"); continue }
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const keys = Object.keys(j.summary)
  const hasCount = keys.some((k) => k.toLowerCase().includes("noise"))
  const policyNamed = typeof j.data.rule?.noisePolicy === "string"
  if (!hasCount) fail++
  console.log(JSON.stringify({ sym, policyNamed, noiseCountPublished: hasCount,
    shown: j.summary.shownCount, direct: j.summary.directCount, keys: keys.length }))
}
console.log(fail === 0 ? "IMP-012: GREEN" : `IMP-012: RED (${fail}/3 answers state a policy but no count)`)
process.exitCode = fail === 0 ? 0 : 1
