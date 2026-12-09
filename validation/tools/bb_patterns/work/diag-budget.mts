process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const budget = Number(process.argv[2] ?? 20000)
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const t0 = performance.now()
const res: any = await handler({ scope: "orphaned", limit: 2, timeBudgetMs: budget } as any, { projectId } as any)
const ms = Math.round(performance.now() - t0)
const text = typeof res === "string" ? res : JSON.stringify(res)
console.log("WALL:", ms)
console.log(text.replace(/\\n/g,"\n"))
