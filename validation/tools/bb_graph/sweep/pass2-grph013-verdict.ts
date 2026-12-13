import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const ask = async (sym: string, el: number) => {
  const r = await h.bb_graph({ symbol: sym, edgeLimit: el, maxEdges: 5000, timeBudgetMs: 0 }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  return { rows: (j.data.callers ?? []).length + (j.data.callees ?? []).length,
           total: j.summary.totalCallers + j.summary.totalCallees,
           lower: j.summary.totalsAreLowerBounds, dropped: j.summary.droppedRows }
}
console.log("RAISING edgeLimit: what moves, and in which direction?")
for (const sym of ["Run", "Session"]) {
  console.log(`\n${sym}:`)
  for (const el of [50, 200, 500, 1000]) {
    const a = await ask(sym, el)
    console.log(`  edgeLimit=${String(el).padEnd(5)} returnedRows=${String(a.rows).padStart(4)} engineTotal=${String(a.total).padStart(5)} dropped=${String(a.dropped).padStart(4)} lower=${a.lower}`)
  }
}
