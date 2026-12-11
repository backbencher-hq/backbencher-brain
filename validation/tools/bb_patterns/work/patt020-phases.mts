// PATT-020: per-phase cost inside the orphan engine, read from the engine's own
// summary.budget.phaseMs rather than re-instrumented (no new measurement code in
// the engine, so what is reported is what ships).
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2] ?? "7baab08fedaf7aa67a927f3908243a282e890c15"
const { detectOrphans } = await import("../../../../src/intelligence/patterns/orphans")
const runs = Number(process.argv[3] ?? 3)
let last: any = null
const totals: number[] = []
for (let i = 0; i < runs; i++) {
  const t = performance.now()
  last = await detectOrphans(projectId as any, { timeBudgetMs: 0, maxResults: 20 })
  totals.push(performance.now() - t)
}
const b = last.summary.budget
console.log("wall runs(ms):", totals.map((t) => t.toFixed(0)).join(", "))
console.log("phaseMs (last run):")
const entries = Object.entries(b.phaseMs ?? {}).sort((a: any, b2: any) => b2[1] - a[1])
let sum = 0
for (const [k, v] of entries) { sum += Number(v); console.log("   ", String(k).padEnd(20), v) }
console.log("   ", "PHASE TOTAL".padEnd(20), sum)
console.log("   ", "WALL(last)".padEnd(20), totals[totals.length - 1].toFixed(0))
console.log("   ", "UNACCOUNTED".padEnd(20), (totals[totals.length - 1] - sum).toFixed(0))
console.log("census:", last.summary.candidatesTotal, "symbols:", last.summary.scannedSymbols, "files:", last.summary.scannedFiles)
