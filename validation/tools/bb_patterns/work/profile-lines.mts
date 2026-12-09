// Attribute the JS half to lines: sample stacks and bucket by the deepest orphans.ts frame.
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
const lineSelf: Record<number,number> = {}
const parent=new Map<number,number>(); for(const n of profile.nodes) for(const c of n.children??[]) parent.set(c,n.id)
const bucket: Record<string,number> = {}
for(let i=0;i<profile.samples.length;i++){
  let id=profile.samples[i], hit:string|null=null
  while(id!==undefined){ const n=byId.get(id); if(!n) break
    const u=String(n.callFrame.url)
    if(u.includes("intelligence/patterns/orphans.ts")){
      const nm=n.callFrame.functionName||"(anon)"
      // prefer a real named function, else the deepest orphans frame
      if(!hit||nm!=="(anon)") hit=`${nm}:${n.callFrame.lineNumber+1}`; if(nm!=="(anon)") break }
    id=parent.get(id) as any }
  if(hit) bucket[hit]=(bucket[hit]??0)+(profile.timeDeltas[i]??0)
  { const n=byId.get(profile.samples[i]); const u=String(n?.callFrame?.url??"")
    if(u.includes("intelligence/patterns/orphans.ts")) lineSelf[n.callFrame.lineNumber+1]=(lineSelf[n.callFrame.lineNumber+1]??0)+(profile.timeDeltas[i]??0) }
}
console.log("WALL:",Math.round(wall))
for(const [k,v] of Object.entries(lineSelf).sort((a,b)=>b[1]-a[1]).slice(0,20)) console.log(`${(v/1000).toFixed(0).padStart(6)} ms  orphans.ts:${k}`)
