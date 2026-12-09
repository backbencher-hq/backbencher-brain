import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const h = (createToolHandlers() as any).bb_impact
for (const [proj, sym] of [["<corpus-root>/bettercap","IModule"],["<corpus-root>/bettercap","NewSession"]] as const) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: getProjectId(proj) })
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const rm = j.data.rootMatch
  console.log(JSON.stringify({ asked: sym, via: rm.via, requested: rm.requested, answeredAbout: j.data.root.name,
    SUBSTITUTED: rm.requested !== j.data.root.name, nameMatches: rm.nameMatches,
    shown: j.summary.shownCount }))
}
