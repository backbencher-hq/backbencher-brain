import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const h = (createToolHandlers() as any).bb_impact
const proj = "<corpus-root>/bettercap"
for (const sym of ["IModule","NewSession","NewBoolParameter"]) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: getProjectId(proj) })
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  console.log(sym, JSON.stringify(j.data.rootMatch))
}
