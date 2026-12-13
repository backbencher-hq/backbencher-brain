import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// If total is 0 but nodes return, what does the CURSOR say? A walk that believes
// the total is 0 may stop early and lose the rest of the set.
const r = await h.bb_visualize({ scope: "project", excludePatterns: ["modules"], maxNodes: 50, maxLinks: 5000, format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const s = j.summary
console.log("total:", s.totalNodesAvailable, "returned:", s.returnedNodes, "nextOffset:", s.nextOffset)
console.log("page.pagesAtThisLimit:", s.page?.pagesAtThisLimit, "page.total:", s.page?.total)
// Now walk it and see how much is reachable.
const seen = new Set<string>()
let off: number | null = 0, pages = 0
while (off !== null && pages < 60) {
  const rr = await h.bb_visualize({ scope: "project", excludePatterns: ["modules"], maxNodes: 50, offset: off, maxLinks: 5000, format: "json" }, ctx)
  const jj = JSON.parse(String(rr.content[0].text))
  for (const n of jj.data.nodes ?? []) seen.add(n.id)
  off = jj.summary.nextOffset
  pages++
}
console.log(`walked pages=${pages} uniqueNodes=${seen.size} (declared total=0)`)
// What SHOULD be available: drawable symbols NOT under modules/
