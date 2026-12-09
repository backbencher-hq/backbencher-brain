process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const TB = Number(process.argv[2] ?? 20000)
const t0 = performance.now()
const rep: any = await detectOrphans(projectId as any, { maxResults: 2, timeBudgetMs: TB } as any)
const engineMs = Math.round(performance.now()-t0)
console.log("ENGINE:", JSON.stringify({ TB, engineMs, census: rep.summary.candidatesTotal, skipped: rep.summary.budget?.phasesSkipped, ran: rep.summary.budget?.phasesCompleted }))
