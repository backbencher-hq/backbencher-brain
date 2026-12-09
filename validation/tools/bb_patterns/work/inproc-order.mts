process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
// Order reversed vs the previous run: if maxResults drove the cost, limit20 first is
// fast and limit2 second is slow. If the page cache drove it, the FIRST call is slow.
for (const [label, opts] of [["limit20", { minConfidence: 0, maxResults: 20 }], ["limit2", { minConfidence: 0, maxResults: 2 }], ["limit2-again", { minConfidence: 0, maxResults: 2 }]] as const) {
  const t = performance.now()
  const rep = await detectOrphans(projectId as any, opts as any)
  console.log(`${label}: ${((performance.now()-t)/1000).toFixed(2)}s census=${rep.summary.candidatesTotal} shown=${rep.findings.length}`)
}
