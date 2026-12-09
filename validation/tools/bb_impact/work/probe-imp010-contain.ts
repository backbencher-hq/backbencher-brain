// IMP-010: on a CONTAINMENT match the requested name has ZERO exact copies, so
// `nameMatches: 0` reads as "I searched for that name and it is nowhere in the
// index" — while `via:"fuzzy-containment"` says the opposite. The pair contradicts.
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const h = (createToolHandlers() as any).bb_impact
let fail = 0
for (const sym of ["IModule", "NewSession"]) {
  const proj = "<corpus-root>/bettercap"
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: getProjectId(proj) })
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const rm = j.data.rootMatch
  const contradiction = rm.via === "fuzzy-containment" && rm.nameMatches === 0
  if (contradiction) fail++
  console.log(JSON.stringify({ asked: sym, via: rm.via, nameMatches: rm.nameMatches,
    answeredAbout: j.data.root.name, CONTRADICTS: contradiction,
    readsAs: contradiction ? "0 stored symbols carry that name (yet one was answered about)" : "consistent" }))
}
console.log(fail === 0 ? "IMP-010: GREEN" : `IMP-010: RED (${fail} contradictions)`)
process.exitCode = fail === 0 ? 0 : 1
