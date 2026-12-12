// PATT-001/020 scaling law: does the scan cost scale with brain_relationship size?
// Measures the same call shape across corpora of very different size, in-process,
// with /proc/loadavg recorded before and after. Two points and a ratio is enough;
// this does five so the line is not fitted through noise.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const load = () => readFileSync("/proc/loadavg", "utf8").trim().split(" ")[0]
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")

const targets: Array<[string, string]> = JSON.parse(process.argv[2])
const args = JSON.parse(process.argv[3] ?? '{"scope":"all","limit":20}')
const runs = Number(process.argv[4] ?? 5)

const readLoad = () => load()
console.log("load before:", readLoad())
const rows: Array<{db: string; pid: string; rel: number; sym: number; files: number; med: number; arr: number[]}> = []
for (const [dbPath, pid] of targets) {
  const db = new DatabaseSync(dbPath, { readOnly: true } as any)
  const rel: any = db.prepare("SELECT COUNT(*) c FROM brain_relationship").get()
  const sym: any = db.prepare("SELECT COUNT(*) c FROM brain_symbol").get()
  const fl: any = db.prepare("SELECT COUNT(*) c FROM brain_file").get()
  db.close()
  const times: number[] = []
  for (let i = 0; i < runs; i++) {
    const t = performance.now()
    await handler(args as any, { projectId: pid } as any)
    times.push(performance.now() - t)
  }
  const warm = times.slice(1).sort((a, b) => a - b)
  const med = warm[Math.floor(warm.length / 2)]
  rows.push({ db: dbPath, pid, rel: Number(rel.c), sym: Number(sym.c), files: Number(fl.c), med, arr: times })
  console.log(`  rel=${String(rel.c).padStart(8)} sym=${String(sym.c).padStart(7)} files=${String(fl.c).padStart(6)}  warm-median=${med.toFixed(0).padStart(6)}ms  array=[${times.map((t) => t.toFixed(0)).join(", ")}]`)
}
console.log("load after: ", readLoad())
console.log("\nSCALING LAW (work vs brain_relationship rows):")
rows.sort((a, b) => a.rel - b.rel)
const base = rows[0]
for (const r of rows) {
  const relRatio = r.rel / base.rel
  const msRatio = r.med / base.med
  console.log(`  rel=${String(r.rel).padStart(8)}  work=${r.med.toFixed(0).padStart(6)}ms   relRatio=${relRatio.toFixed(2).padStart(6)}x  workRatio=${msRatio.toFixed(2).padStart(6)}x  exponent=${(Math.log(msRatio) / Math.log(relRatio)).toFixed(2)}`)
}
