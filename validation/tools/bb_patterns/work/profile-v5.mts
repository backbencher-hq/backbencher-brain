process.env.BB_NO_AUTO_REFRESH = "1"
// Re-run detectOrphans with phase timings by wrapping the module's map population.
// Simplest accurate approach: time the whole engine twice, once with the candidate
// loops' expensive dependencies stubbed by an empty index-shaped probe.
const projectId = process.argv[2]
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
for (const [label, opts] of [
  ["maxResults=1", { minConfidence: 0, maxResults: 1 }],
  ["maxResults=100000", { minConfidence: 0, maxResults: 100000 }],
] as const) {
  const t = performance.now()
  const r = await detectOrphans(projectId as any, opts as any)
  console.log(`${label}: ${((performance.now()-t)/1000).toFixed(2)}s shown=${r.findings.length} census=${r.summary.candidatesTotal}`)
}
