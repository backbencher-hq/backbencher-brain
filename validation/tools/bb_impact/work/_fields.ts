import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const p = "<corpus-root>/SampleApp"
const h = (createToolHandlers() as any).bb_impact
const r = await h({ symbol: "initialize" }, { projectPath: p, projectId: getProjectId(p) })
const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
console.log("SUMMARY KEYS:", Object.keys(j.summary).join(", "))
console.log("nameMatches:", j.data.rootMatch?.nameMatches, "direct:", j.summary.directCount, "total:", j.summary.totalCountIfKnown)
console.log("rule:", JSON.stringify(j.data.rule))
