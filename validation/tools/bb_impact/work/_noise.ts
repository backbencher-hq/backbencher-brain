import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const h = (createToolHandlers() as any).bb_impact
const proj = "<corpus-root>/SampleApp"
const r = await h({ symbol: "markRead" }, { projectPath: proj, projectId: getProjectId(proj) })
const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
const noiseKeys = Object.keys(j.summary).filter(k => k.toLowerCase().includes("noise"))
console.log("noise keys in summary:", noiseKeys.length ? noiseKeys : "NONE")
console.log("absenceDeclaration:", JSON.stringify(j.summary.absenceDeclaration))
console.log("rule.noisePolicy:", j.data.rule.noisePolicy)
