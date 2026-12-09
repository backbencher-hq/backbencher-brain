process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
for (const tb of [0, 20000]) {
  const t0 = performance.now()
  const rep: any = await detectOrphans(projectId as any, { maxResults: 2, timeBudgetMs: tb } as any)
  const ms = Math.round(performance.now() - t0)
  console.log(JSON.stringify({ tb, ms, census: rep.summary.candidatesTotal, byRule: rep.summary.candidatesByRule, suppressed: rep.summary.suppressedByReason, scannedFiles: rep.summary.scannedFiles, skipped: rep.summary.budget?.phasesSkipped, ran: rep.summary.budget?.phasesCompleted, truncated: rep.provenance?.truncated, sampled: rep.provenance?.sampled }))
}
