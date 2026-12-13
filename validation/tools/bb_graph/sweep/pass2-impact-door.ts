import path from "node:path"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
const mod: any = await import(path.join(ROOT, "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// The public bb_impact door — what an agent actually receives.
for (const sym of ["Exec", "Session", "Run"]) {
  const r = await h.bb_impact({ symbol: sym }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  const s = j.summary ?? {}
  const t = s.traversal ?? {}
  console.log(`${sym.padEnd(8)} engineTruncated=${String(t.engineTruncated).padEnd(5)} reason=${String(t.engineTruncationReason).slice(0,34).padEnd(34)} lower=${String(t.totalsAreLowerBounds).padEnd(5)} shown=${s.shownCount} total=${s.totalCountIfKnown}`)
}
