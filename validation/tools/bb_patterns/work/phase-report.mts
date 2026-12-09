process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const budget = Number(process.argv[3] ?? 0)
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const t = performance.now()
const r = await detectOrphans(projectId as any, { minConfidence: 0, maxResults: 2, timeBudgetMs: budget } as any)
const ms = performance.now() - t
console.log(`total ${(ms/1000).toFixed(2)}s candidates=${r.summary.candidatesTotal} budget=${JSON.stringify((r.summary as any).budget)}`)
