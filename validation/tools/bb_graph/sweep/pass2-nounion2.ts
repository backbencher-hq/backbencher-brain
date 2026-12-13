import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// A UNION would show depth-0 caller edges pointing at a DIFFERENT copy of the
// name. The picked copy's id is the only legal depth-0 `to`.
for (const sym of ["New", "String", "get"]) {
  const r = await h.bb_graph({ symbol: sym, direction: "callers", edgeLimit: 5000, maxEdges: 5000, timeBudgetMs: 0 }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  const picked = j.summary.rootMatch.picked.id
  const d0 = (j.data.callers ?? []).filter((e: any) => e.depth === 0)
  const targets = new Set(d0.map((e: any) => e.to))
  const clean = targets.size <= 1 && [...targets].every((t: any) => t === picked)
  console.log(`${sym.padEnd(7)} depth0edges=${String(d0.length).padStart(3)} distinctTargets=${targets.size} allPicked=${clean} rootMatch.nameMatches=${j.summary.rootMatch.nameMatches} across=${j.summary.crossCopy.callersAcrossCopies} picked=${j.summary.crossCopy.pickedCallers}`)
}
