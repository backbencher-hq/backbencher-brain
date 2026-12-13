// The engine already publishes its own per-phase timings. Their SUM is the scan's
// real self-reported cost. If the handler's [scan-cost] is much larger than that sum,
// the difference is handler work mislabeled as scan work.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
const load = () => readFileSync("/proc/loadavg","utf8").trim().split(" ").slice(0,3).join(" ")
const projectId = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
console.log("load:", load())
// warm
await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any)
const res: any = await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any)
const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
const published = Number((text.match(/\[scan-cost: (\d+) ms of scan work/) ?? [])[1])
// engine alone, same call shape
const t = performance.now()
const rep: any = await detectOrphans(projectId as any, { maxResults: 5, timeBudgetMs: 60000 })
const engineWall = performance.now() - t
const phaseSum = Object.values(rep.summary.budget.phaseMs ?? {}).reduce((a: any, b: any) => a + Number(b), 0)
console.log(`PUBLISHED [scan-cost] : ${published} ms`)
console.log(`engine wall (same call): ${engineWall.toFixed(0)} ms`)
console.log(`engine phaseMs SUM     : ${phaseSum} ms`)
console.log(`\npublished - engine wall  = ${(published - engineWall).toFixed(0)} ms  <-- non-scan work in the figure`)
console.log(`published / engine wall  = ${(published / engineWall).toFixed(2)}x`)
