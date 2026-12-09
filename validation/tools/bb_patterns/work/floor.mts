// What is the measured FLOOR of the current scan, phase by phase, and what remains
// expensive? Warm, 3 runs, reporting the engine's own phaseMs plus the wall clock.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
for (let i = 0; i < 3; i++) {
  const t = performance.now()
  const r = await detectOrphans(projectId as any, { minConfidence: 0, maxResults: 2, timeBudgetMs: 0 } as any)
  const wall = performance.now() - t
  const b: any = (r.summary as any).budget
  const phaseTotal = Object.values(b.phaseMs as Record<string, number>).reduce((a: number, x: any) => a + Number(x), 0)
  console.log(`run${i}: wall=${(wall/1000).toFixed(2)}s phaseTotal=${(phaseTotal/1000).toFixed(2)}s census=${r.summary.candidatesTotal}`)
  console.log(`   phases: ${JSON.stringify(b.phaseMs)}`)
  console.log(`   unaccounted: ${((wall - phaseTotal)/1000).toFixed(2)}s`)
}
