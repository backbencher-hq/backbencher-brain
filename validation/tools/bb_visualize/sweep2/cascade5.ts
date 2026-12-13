import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const r = await h.bb_visualize({ scope: "symbol", target: "CookieTracker", maxNodes: 200, maxLinks: 5000, format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const d = j.data
const byId = new Map((d.nodes ?? []).map((n: any) => [n.id, n]))
const nameOf = (id: string) => (byId.get(id) as any)?.name ?? String(id).split(":").slice(-2)[0]
const folded = (d.links ?? []).filter((l: any) => l.ownerCascade)
let presentedAsDirect = 0, missingFlag = 0, endpointsUndrawn = 0
for (const e of folded) {
  // rowId shape: <hash>:rel:<hash>:<file>:<Symbol>:<line>:<Target>:<kind>:<line>
  const rest = String(e.rowId ?? "").split(":rel:")[1] ?? ""
  const parts = rest.split(":")
  const rowSource = parts.length >= 4 ? parts[parts.length - 5] : ""
  const drawnSource = nameOf(e.source)
  const drawnTarget = nameOf(e.target)
  if (!e.ownerCascade || !(e.matchedMembers ?? []).length) missingFlag++
  if (!byId.has(e.source) || !byId.has(e.target)) endpointsUndrawn++
  // THE CLAIM: the stored row is NOT between the two drawn nodes.
  if (rowSource === drawnSource) presentedAsDirect++
  console.log(`  drawn ${String(drawnSource).padEnd(14)}->${String(drawnTarget).padEnd(22)} storedSource=${String(rowSource).padEnd(14)} members=${JSON.stringify(e.matchedMembers)}`)
}
console.log(`\nfolded=${folded.length} missingFlag=${missingFlag} endpointsUndrawn=${endpointsUndrawn} presentedAsDirect=${presentedAsDirect}`)
