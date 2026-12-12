import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
for (const tb of [0, 1]) {
  const r = await h.bb_graph({ symbol: "Run", timeBudgetMs: tb }, ctx)
  const s = JSON.parse(String(r.content[0].text)).summary
  console.log("tb=" + tb, JSON.stringify({ totalCallers: s.totalCallers, exhausted: s.timeBudgetExhausted, lower: s.totalsAreLowerBounds, truncated: s.truncated }))
}
