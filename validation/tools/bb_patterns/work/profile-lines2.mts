process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
await handler({ scope: "orphaned", limit: 2, timeBudgetMs: 0 } as any, { projectId } as any)
const { Session } = await import("node:inspector/promises")
const s = new Session(); s.connect()
await s.post("Profiler.enable"); await s.post("Profiler.setSamplingInterval", { interval: 100 }); await s.post("Profiler.start")
const t0=performance.now()
await handler({ scope: "orphaned", limit: 2, timeBudgetMs: 0 } as any, { projectId } as any)
const wall=performance.now()-t0
const { profile } = await s.post("Profiler.stop") as any
await s.post("Profiler.disable"); s.disconnect()
const byId=new Map<number,any>(); for(const n of profile.nodes) byId.set(n.id,n)
const lineSelf: Record<string,number> = {}
for(let i=0;i<profile.samples.length;i++){
  const n=byId.get(profile.samples[i]); if(!n) continue
  const cf=n.callFrame; const u=String(cf.url??"")
  if(!u.includes("intelligence/patterns/orphans.ts")) continue
  const key=`L${cf.lineNumber+1}:${cf.functionName||"(anon)"}`
  lineSelf[key]=(lineSelf[key]??0)+(profile.timeDeltas[i]??0)
}
console.log("WALL:",Math.round(wall),"nodes:",profile.nodes.length)
for(const [k,v] of Object.entries(lineSelf).sort((a,b)=>b[1]-a[1]).slice(0,20)) console.log(`${(v/1000).toFixed(0).padStart(6)} ms  ${k}`)
