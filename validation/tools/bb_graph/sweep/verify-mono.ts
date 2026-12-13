import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
process.env.BB_PAYLOAD_BUDGET_BYTES = "8388608"
const out: string[] = []
for (const el of [50, 100, 200, 500]) {
  const r = await h.bb_graph({ symbol: "Run", edgeLimit: el, maxEdges: 5000, timeBudgetMs: 0 }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  out.push(`${el}:${j.summary.totalCallers}`)
}
console.log("Run totalCallers with 8MB payload budget:", out.join(" "))
