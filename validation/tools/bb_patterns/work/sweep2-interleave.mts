// Is the residual gap between [scan-cost] and the standalone engine call REAL, or an
// artefact of measuring the engine warm-after-handler? Interleave both, same process.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
const load = () => readFileSync("/proc/loadavg","utf8").trim().split(" ").slice(0,3).join(" ")
const projectId = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
console.log("load:", load())
const pub: number[] = [], eng: number[] = []
await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any)
for (let i = 0; i < 6; i++) {
  const r: any = await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any)
  const t = (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  pub.push(Number((t.match(/\[scan-cost: (\d+) ms/) ?? [])[1]))
  const s = performance.now()
  await detectOrphans(projectId as any, { maxResults: 5, timeBudgetMs: 60000 })
  eng.push(performance.now() - s)
}
const med = (a: number[]) => { const x=[...a].sort((p,q)=>p-q); return x[Math.floor(x.length/2)] }
console.log("published array:", pub.join(", "), " median:", med(pub))
console.log("engine    array:", eng.map(v=>v.toFixed(0)).join(", "), " median:", med(eng).toFixed(0))
console.log(`ratio of medians = ${(med(pub)/med(eng)).toFixed(2)}x`)
const diffs = pub.map((p,i)=>p-eng[i])
console.log("paired diffs (ms):", diffs.map(d=>d.toFixed(0)).join(", "), " median:", med(diffs).toFixed(0))
