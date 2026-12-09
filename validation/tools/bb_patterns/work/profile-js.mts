// Where does the JS half go? Instrument the engine's own phases by timing the
// whole call with a CPU profile and reporting self time per function.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
// warm
await handler({ scope: "orphaned", limit: 2, timeBudgetMs: 0 } as any, { projectId } as any)
const { Session } = await import("node:inspector/promises")
const session = new Session(); session.connect()
await session.post("Profiler.enable"); await session.post("Profiler.setSamplingInterval", { interval: 200 })
await session.post("Profiler.start")
const t0 = performance.now()
await handler({ scope: "orphaned", limit: 2, timeBudgetMs: 0 } as any, { projectId } as any)
const wall = performance.now()-t0
const { profile } = await session.post("Profiler.stop") as any
await session.post("Profiler.disable"); session.disconnect()
// self time per function
const byId = new Map<number, any>(); for (const n of profile.nodes) byId.set(n.id, n)
const self: Record<string, number> = {}
const dt = profile.timeDeltas; const samples = profile.samples
for (let i=0;i<samples.length;i++) { const n = byId.get(samples[i]); if(!n) continue
  const cf = n.callFrame; const key = `${cf.functionName||"(anonymous)"} @ ${String(cf.url).replace(/.*\/(src|node_modules)\//,"$1/")}:${cf.lineNumber+1}`
  self[key] = (self[key]??0) + (dt[i]??0) }
const top = Object.entries(self).sort((a,b)=>b[1]-a[1]).slice(0,18)
console.log("WALL:", Math.round(wall), "ms  samples:", samples.length)
for (const [k,v] of top) console.log(`${(v/1000).toFixed(0).padStart(6)} ms  ${k}`)
