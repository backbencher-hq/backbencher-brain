// Before/after wall-clock + CPU for the whole engine on a real index (PATT-001).
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const runs = Number(process.argv[3] ?? 2)
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const out: any[] = []
for (let i = 0; i < runs; i++) {
  const c0 = process.cpuUsage(); const t0 = performance.now()
  const rep = await detectOrphans(projectId as any, { minConfidence: 0, maxResults: 2 } as any)
  const wall = performance.now() - t0; const c = process.cpuUsage(c0)
  out.push({ run: i, wallS: +(wall/1000).toFixed(2), cpuS: +((c.user+c.system)/1000).toFixed(2), census: rep.summary.candidatesTotal, shown: rep.findings.length, scannedSymbols: rep.summary.scannedSymbols })
  console.log(JSON.stringify(out[out.length-1]))
}
console.log(JSON.stringify({ medWall: out.map(o=>o.wallS).sort((a,b)=>a-b)[Math.floor(runs/2)], medCpu: out.map(o=>o.cpuS).sort((a,b)=>a-b)[Math.floor(runs/2)] }))
