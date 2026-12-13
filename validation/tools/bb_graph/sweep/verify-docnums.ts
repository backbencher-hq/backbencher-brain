import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
for (const sym of ["Run", "Session"]) {
  for (const el of [50, 200, 500]) {
    const r = await h.bb_graph({ symbol: sym, edgeLimit: el, maxEdges: 5000, timeBudgetMs: 0 }, ctx)
    const j = JSON.parse(String(r.content[0].text))
    console.log(`${sym.padEnd(8)} el=${String(el).padEnd(4)} rows=${(j.data.callers ?? []).length + (j.data.callees ?? []).length} total=${j.summary.totalCallers + j.summary.totalCallees}`)
  }
}
