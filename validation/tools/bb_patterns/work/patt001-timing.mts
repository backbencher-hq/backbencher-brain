// PATT-001: wall-clock + CPU of the REAL handler, in-process, one lane only.
// Never imports the CLI (which loads every tool and can be broken by another lane's
// in-flight edit); imports this tool's handler and nothing else.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const runs = Number(process.argv[3] ?? 3)
const limit = Number(process.argv[4] ?? 2)
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const out: any[] = []
for (let i = 0; i <= runs; i++) {
  const c0 = process.cpuUsage(); const t0 = performance.now()
  const res: any = await handler({ scope: "orphaned", limit } as any, { projectId } as any)
  const wall = performance.now() - t0; const c = process.cpuUsage(c0)
  const text = typeof res === "string" ? res : JSON.stringify(res)
  const census = (text.match(/scanned (\d+) symbol/) ?? [])[1]
  const cand = (text.match(/(\d+) orphan candidate/) ?? [])[1]
  const row = { phase: i === 0 ? "warmup" : "measured", wallMs: Math.round(wall), cpuMs: Math.round((c.user + c.system)/1000), isError: !!(res as any).isError, outBytes: text.length, scannedSymbols: census ? Number(census) : null, candidatesTotal: cand ? Number(cand) : null }
  if (i > 0) out.push(row)
  console.log(JSON.stringify(row))
}
const hs = out.map(o=>o.wallMs).sort((a,b)=>a-b)
const cs = out.map(o=>o.cpuMs).sort((a,b)=>a-b)
const pct = (a: number[], p: number) => a[Math.min(a.length-1, Math.max(0, Math.ceil(a.length*p)-1))]
console.log(JSON.stringify({ p50WallMs: pct(hs,0.5), p95WallMs: pct(hs,0.95), p50CpuMs: pct(cs,0.5), budgetMs: 5000, withinBudget: pct(hs,0.95) <= 5000, censusStable: new Set(out.map(o=>o.candidatesTotal)).size === 1, candidatesTotal: out[0]?.candidatesTotal }))
