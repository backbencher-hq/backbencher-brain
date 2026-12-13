import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// Does totalNodesAvailable ever disagree with what is actually RETURNED? A total
// smaller than the delivered page is self-contradictory in one payload.
let bad = 0
for (const excl of [["modules"], ["session"], ["modules", "session"], ["caplets"], ["routing"]]) {
  const r = await h.bb_visualize({ scope: "project", excludePatterns: excl, maxNodes: 50, maxLinks: 5000, format: "json" }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  const s = j.summary, d = j.data
  const delivered = (d.nodes ?? []).length
  const contradiction = s.totalNodesAvailable < delivered
  if (contradiction) bad++
  console.log(`excl=${JSON.stringify(excl).padEnd(24)} total=${String(s.totalNodesAvailable).padStart(6)} delivered=${String(delivered).padStart(4)} declAbsent=${String(s.declaredAbsent).padEnd(5)} CONTRADICTION=${contradiction}`)
}
console.log(`\ncontradictions=${bad}`)
