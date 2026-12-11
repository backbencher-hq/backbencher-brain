import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const p = "<corpus-root>/SampleApp"
const h = (createToolHandlers() as any).bb_impact
const t0 = Date.now()
const r = await h({ symbol: "formatAmount" }, { projectPath: p, projectId: getProjectId(p) })
console.log("ms", Date.now() - t0, "isError", r.isError)
const txt = r.content.map((i: any) => i.text).join("\n")
console.log("bytes", txt.length)
const j = JSON.parse(txt)
console.log(JSON.stringify(j.summary, null, 1))
console.log("impact n", j.data.impact.length)
