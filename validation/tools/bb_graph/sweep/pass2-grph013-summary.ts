import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const run = async (sym: string, el: number, big: boolean) => {
  if (big) process.env.BB_PAYLOAD_BUDGET_BYTES = "20000000"
  else delete process.env.BB_PAYLOAD_BUDGET_BYTES
  const r = await h.bb_graph({ symbol: sym, edgeLimit: el, maxEdges: 5000, timeBudgetMs: 0 }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  return { rows: (j.data.callers ?? []).length + (j.data.callees ?? []).length, total: j.summary.totalCallers + j.summary.totalCallees }
}
console.log("symbol  edgeLimit  default-budget(rows/total)   unlimited-budget(rows/total)")
for (const sym of ["Run", "Session"]) {
  for (const el of [50, 200, 500]) {
    const a = await run(sym, el, false), b = await run(sym, el, true)
    console.log(`${sym.padEnd(8)}${String(el).padEnd(11)}${(a.rows+"/"+a.total).padEnd(30)}${b.rows+"/"+b.total}`)
  }
}
