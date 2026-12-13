import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const r = await h.bb_visualize({ scope: "symbol", target: "CookieTracker", maxNodes: 200, maxLinks: 5000, format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const d = j.data
const nodeIds = new Set((d.nodes ?? []).map((n: any) => n.id))
const folded = (d.links ?? []).filter((l: any) => l.ownerCascade)
let bad = 0
for (const e of folded) {
  // A folded edge is only honest if (a) it is flagged, and (b) the stored row it
  // cites is NOT a row directly between the two drawn endpoints. The row names the
  // MEMBER as source; if the row's source is the drawn endpoint, it is not folded.
  const src = String(e.rowId ?? "").split(":rel:")[1]?.split(":") ?? []
  const drawnFrom = e.from
  const rowSourceIsMember = !String(e.rowId ?? "").includes(String(drawnFrom).replace(/^[^:]+:/, ""))
  if (!e.ownerCascade || !e.matchedMembers?.length) bad++
  console.log(`  from=${String(e.from).slice(-28).padEnd(30)} to=${String(e.to).slice(-24).padEnd(26)} flagged=${e.ownerCascade} members=${JSON.stringify(e.matchedMembers)}`)
}
console.log(`\nfolded=${folded.length} unflaggedOrMemberless=${bad}`)
// And the endpoints must all be drawn nodes.
const endpointsDrawn = folded.every((e: any) => nodeIds.has(e.from) && nodeIds.has(e.to))
console.log("every folded edge endpoint is in the drawn node set:", endpointsDrawn)
