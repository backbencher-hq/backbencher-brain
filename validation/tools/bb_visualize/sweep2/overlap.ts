import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// THE HYPOTHESIS: noiseRemoved counts symbols for EACH matching rule, so an
// overlapping exclusion (a path matching two patterns, or a pattern already
// removed by a suffix) inflates noiseRemoved past scopeMatches and the
// subtraction clamps to 0.
for (const excl of [["modules"], ["modules", "modules"], ["routing"], ["routing", "route"]]) {
  const r = await h.bb_visualize({ scope: "project", excludePatterns: excl, maxNodes: 10, maxLinks: 5000, format: "json" }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  const rec = j.summary.page?.totalReconciliation ?? {}
  console.log(`excl=${JSON.stringify(excl).padEnd(28)} scopeMatches=${String(rec.scopeMatches).padStart(6)} noiseRemoved=${String(rec.noiseRemoved).padStart(6)} sum=${rec.scopeMatches - rec.noiseRemoved} total=${j.summary.totalNodesAvailable} byPattern=${JSON.stringify(rec.noiseRemovedByRule)}`)
}
