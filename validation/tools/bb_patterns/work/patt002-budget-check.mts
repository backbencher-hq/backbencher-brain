process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
for (const budget of [1500, 0]) {
  const t0 = performance.now()
  const res: any = await handler({ scope: "orphaned", limit: 2, timeBudgetMs: budget } as any, { projectId } as any)
  const ms = Math.round(performance.now() - t0)
  const text = typeof res === "string" ? res : JSON.stringify(res)
  const line = (text.match(/\[scan-budget:[^\]]*\]/) ?? ["(none)"])[0]
  const census = (text.match(/\((\d+) found\)/) ?? [])[1]
  console.log(JSON.stringify({ budget, wallMs: ms, census, budgetLine: line.slice(0, 200) }))
}
