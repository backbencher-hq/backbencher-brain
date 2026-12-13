// Instrument the REAL handler by timing the engine call from outside, and compare
// against what the handler publishes as "scan work". Any gap is handler work the
// cost line is wrongly claiming as scan cost.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const orphans = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
// Wrap detectOrphans so we can measure exactly the engine span the handler pays for.
const real = orphans.detectOrphans
let engineMs = 0, calls = 0
;(orphans as any).detectOrphans = async (...a: any[]) => {
  const t = performance.now(); const r = await (real as any)(...a)
  engineMs += performance.now() - t; calls++
  return r
}
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const t0 = performance.now()
const res: any = await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any)
const total = performance.now() - t0
const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
const m = text.match(/\[scan-cost: (\d+) ms of scan work/)
const published = m ? Number(m[1]) : null
console.log(`handler total    : ${total.toFixed(0)} ms`)
console.log(`engine span (${calls} call): ${engineMs.toFixed(0)} ms`)
console.log(`PUBLISHED        : ${published} ms`)
console.log(`published - engine = ${((published ?? 0) - engineMs).toFixed(0)} ms of NON-SCAN work reported as scan work`)
