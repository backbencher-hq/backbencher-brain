process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const t00 = performance.now()
const { BrainDatabase } = await import("<corpus-root>/mcp/backbencher-brain/src/brain/database")
const tImport = performance.now() - t00
const t0 = performance.now()
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const tOrphansImport = performance.now() - t0
console.log(`import BrainDatabase: ${(tImport/1000).toFixed(2)}s  import orphans: ${(tOrphansImport/1000).toFixed(2)}s`)
for (const [label, opts] of [["limit2", { minConfidence: 0, maxResults: 2 }], ["limit20", { minConfidence: 0, maxResults: 20 }]] as const) {
  const t = performance.now()
  const rep = await detectOrphans(projectId as any, opts as any)
  const ms = performance.now() - t
  console.log(`${label}: ${(ms/1000).toFixed(2)}s  census=${rep.summary.candidatesTotal} shown=${rep.findings.length} scannedSyms=${rep.summary.scannedSymbols}`)
}
