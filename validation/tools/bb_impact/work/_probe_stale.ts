import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const p = "<corpus-root>/SampleApp"
const h = (createToolHandlers() as any).bb_impact
const r = await h({ symbol: "formatAmount" }, { projectPath: p, projectId: getProjectId(p) })
const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
console.log("freshness:", JSON.stringify(j.summary.freshness))
const stale = j.data.impact.filter((d: any) => d.stale !== false)
console.log("rows with stale!==false:", JSON.stringify(stale.map((d: any) => [d.file, d.callSite?.line, d.stale])))
console.log("rootStale:", j.data.rootStale)
