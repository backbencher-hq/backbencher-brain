// PATT-001 scaling law, INTERLEAVED. Block-sequential measurement confounds corpus size
// with drift in load and page cache: the subset always runs first and pays the cold cost.
// This alternates A,B,A,B... in ONE process and reports per-corpus medians of the paired
// rounds, so a load change hits both corpora equally.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const load = () => readFileSync("/proc/loadavg", "utf8").trim().split(" ")[0]
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
type T = { label: string; db: string; pid: string }
const targets: T[] = JSON.parse(process.argv[2])
const args = JSON.parse(process.argv[3] ?? '{"scope":"all","limit":20}')
const rounds = Number(process.argv[4] ?? 8)
for (const t of targets) {
  const db = new DatabaseSync(t.db, { readOnly: true } as any)
  t.rows = Number((db.prepare("SELECT COUNT(*) c FROM brain_relationship").get() as any).c)
  t.sym = Number((db.prepare("SELECT COUNT(*) c FROM brain_symbol").get() as any).c)
  db.close()
}
console.log("load before:", load())
const acc: Record<string, number[]> = {}
for (const t of targets) acc[t.label] = []
// warm every corpus once, discarded
for (const t of targets) await handler(args as any, { projectId: t.pid } as any)
for (let r = 0; r < rounds; r++) {
  for (const t of targets) {
    const s = performance.now()
    await handler(args as any, { projectId: t.pid } as any)
    acc[t.label].push(performance.now() - s)
  }
}
console.log("load after: ", load())
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
const sorted = [...targets].sort((a, b) => a.rows - b.rows)
const base = sorted[0]
const baseMed = med(acc[base.label])
console.log("\npaired round arrays (ms):")
for (const t of sorted) console.log(`  ${t.label.padEnd(22)} rel=${String(t.rows).padStart(7)}  median=${med(acc[t.label]).toFixed(0).padStart(6)}  [${acc[t.label].map(v => v.toFixed(0)).join(", ")}]`)
console.log("\nSCALING LAW (interleaved, vs smallest):")
for (const t of sorted) {
  const rr = t.rows / base.rows, mr = med(acc[t.label]) / baseMed
  const e = rr > 1 ? Math.log(mr) / Math.log(rr) : NaN
  console.log(`  rel=${String(t.rows).padStart(7)}  work=${med(acc[t.label]).toFixed(0).padStart(6)}ms  relRatio=${rr.toFixed(2).padStart(6)}x  workRatio=${mr.toFixed(2).padStart(6)}x  exponent=${Number.isNaN(e) ? "   -" : e.toFixed(2)}`)
}
