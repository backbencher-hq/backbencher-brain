import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const r = await h.bb_visualize({ scope: "symbol", target: "CookieTracker", maxNodes: 200, maxLinks: 5000, format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const d = j.data
const byId = new Map((d.nodes ?? []).map((n: any) => [n.id, n]))
const nameOf = (id: string) => (byId.get(id) as any)?.name ?? String(id).split(":").slice(-2)[0]
// rowId: <hash>:rel:<hash>:<file>:<Source>:<line>:<Target>:<kind>:<line>
const parseRow = (rowId: string) => {
  const parts = (String(rowId).split(":rel:")[1] ?? "").split(":")
  return { source: parts[parts.length - 5], target: parts[parts.length - 3] }
}
let direct = 0
for (const e of (d.links ?? []).filter((l: any) => l.ownerCascade)) {
  const row = parseRow(e.rowId)
  const drawnS = nameOf(e.source), drawnT = nameOf(e.target)
  const isDirectRow = row.source === drawnS && row.target === drawnT
  if (isDirectRow) direct++
  console.log(`  drawn ${String(drawnS).padEnd(18)}->${String(drawnT).padEnd(20)} row ${String(row.source).padEnd(18)}->${String(row.target).padEnd(20)} directRow=${isDirectRow}`)
}
console.log(`\nfolded edges whose stored row is NOT between the drawn pair (the honest count): ${7 - direct} of 7; direct=${direct}`)
