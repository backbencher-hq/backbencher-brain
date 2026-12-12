// PATT-001 scaling law, PRECISION pass. The small fixtures finish in well under 1 ms,
// so toFixed(0) reported them as "0 ms" and they could not enter a fit. This runs many
// iterations and reports the MEAN in microsecond resolution, which is what a linearity
// claim needs. Load is sampled before and after.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const load = () => readFileSync("/proc/loadavg", "utf8").trim().split(" ")[0]
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const targets: Array<[string,string]> = JSON.parse(process.argv[2])
const args = JSON.parse(process.argv[3] ?? '{"scope":"all","limit":20}')
const runs = Number(process.argv[4] ?? 40)
console.log("load before:", load())
const rows: Array<any> = []
for (const [dbPath, pid] of targets) {
  const db = new DatabaseSync(dbPath, { readOnly: true } as any)
  const rel: any = db.prepare("SELECT COUNT(*) c FROM brain_relationship").get()
  const sym: any = db.prepare("SELECT COUNT(*) c FROM brain_symbol").get()
  db.close()
  // warm once, then N timed
  await handler(args as any, { projectId: pid } as any)
  const times: number[] = []
  const n = Number(rel.c) > 50000 ? Math.min(runs, 5) : runs
  for (let i = 0; i < n; i++) {
    const t = performance.now()
    await handler(args as any, { projectId: pid } as any)
    times.push(performance.now() - t)
  }
  const w = times.slice(1)
  const mean = w.reduce((a,b)=>a+b,0)/w.length
  rows.push({ rel: Number(rel.c), sym: Number(sym.c), mean, n: w.length })
  console.log(`  rel=${String(rel.c).padStart(8)} sym=${String(sym.c).padStart(7)}  mean=${mean.toFixed(2).padStart(10)}ms  (n=${w.length})`)
}
console.log("load after: ", load())
rows.sort((a,b)=>a.rel-b.rel)
const b0 = rows[0]
console.log("\nSCALING (vs smallest point):")
for (const r of rows) {
  const rr = r.rel / b0.rel, mr = r.mean / b0.mean
  const e = rr > 1 ? Math.log(mr)/Math.log(rr) : NaN
  console.log(`  rel=${String(r.rel).padStart(8)}  work=${r.mean.toFixed(2).padStart(10)}ms  rel=${rr.toFixed(1).padStart(8)}x  work=${mr.toFixed(1).padStart(10)}x  exp=${Number.isNaN(e)?"   -":e.toFixed(2)}`)
}
