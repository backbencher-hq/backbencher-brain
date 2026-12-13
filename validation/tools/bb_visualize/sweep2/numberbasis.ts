import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// The descriptor claims numberBasis reports null when the offset is NOT a whole
// multiple of the limit. Test exact multiples, non-multiples, and offset 0.
for (const [off, lim] of [[0, 7], [7, 7], [14, 7], [10, 7], [3, 7], [500, 7]] as any) {
  const r = await h.bb_visualize({ scope: "module", target: "session", maxNodes: lim, offset: off, maxLinks: 5000, format: "json" }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  const p = j.summary.page
  console.log(`offset=${String(off).padEnd(4)} limit=${lim} number=${JSON.stringify(p?.number)} pagesAtLimit=${p?.pagesAtThisLimit} basis=${String(p?.numberBasis).slice(0,70)}`)
}
