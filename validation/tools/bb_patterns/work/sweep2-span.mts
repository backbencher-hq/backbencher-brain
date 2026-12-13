// SECOND SWEEP item 1: does `scan-cost` measure the SCAN, or does it measure
// something else wearing the scan's name?
//
// Method: time the handler end-to-end, time the engine alone, and time the COUNT(*)
// corpus probes separately. If the published figure matches the engine alone, the
// span is right. If it matches handler-total, it is reporting handler overhead as
// scan cost — a number that looks like evidence and is not.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
const load = () => readFileSync("/proc/loadavg", "utf8").trim().split(" ").slice(0,3).join(" ")
const projectId = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const { DatabaseSync } = await import("node:sqlite")

console.log("load before:", load())
// 1) handler end-to-end, read the published elapsed
const t0 = performance.now()
const res: any = await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any)
const handlerTotal = performance.now() - t0
const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
const m = text.match(/\[scan-cost: (\d+) ms of scan work/)
const published = m ? Number(m[1]) : null
console.log(`handler end-to-end : ${handlerTotal.toFixed(0)} ms`)
console.log(`PUBLISHED scan-cost: ${published} ms`)

// 2) engine alone (warm)
await detectOrphans(projectId as any, { timeBudgetMs: 60000, maxResults: 5 })
const t1 = performance.now()
await detectOrphans(projectId as any, { timeBudgetMs: 60000, maxResults: 5 })
const engineAlone = performance.now() - t1
console.log(`engine alone (warm): ${engineAlone.toFixed(0)} ms`)

// 3) the corpus COUNT(*) probes alone
const db = new DatabaseSync("<corpus-root>/mcp/backbencher-brain/.bbdata-readonly/projects/4c7590f1cba319aac298a50453c0ec440f2dc857/brain.db", { readOnly: true } as any)
const t2 = performance.now()
for (const t of ["brain_relationship","brain_symbol","brain_file"]) db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get()
const corpusProbes = performance.now() - t2
db.close()
console.log(`corpus COUNT(*) x3 : ${corpusProbes.toFixed(0)} ms`)
console.log("load after: ", load())
console.log("\nATTRIBUTION:")
if (published === null) { console.log("  no [scan-cost] line found"); process.exit(1) }
const vsEngine = Math.abs(published - engineAlone) / engineAlone
const vsTotal = Math.abs(published - handlerTotal) / handlerTotal
console.log(`  |published - engine|   = ${(vsEngine*100).toFixed(1)}%`)
console.log(`  |published - handler|  = ${(vsTotal*100).toFixed(1)}%`)
console.log(`  published - engine     = ${(published - engineAlone).toFixed(0)} ms (includes the ${corpusProbes.toFixed(0)} ms corpus probes + handler glue)`)
