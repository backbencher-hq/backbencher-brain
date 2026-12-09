import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/bettercap"
const h = (createToolHandlers() as any).bb_impact
for (const sym of ["NewSession","IModule"]) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: getProjectId(proj) })
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  console.log(`${sym}: via=${j.data.rootMatch?.via} requested=${j.data.rootMatch?.requested} rootName=${j.data.root.name} rootFile=${j.data.root.file} resolution=${JSON.stringify(j.data.resolution)}`)
}
