process.env.BB_NO_AUTO_REFRESH = "1"
const { detectOrphans } = await import("../../../../src/intelligence/patterns/orphans")
const { BrainDatabase } = await import("../../../../src/brain/database")
for (let i=0;i<3;i++){
  const rep = await detectOrphans("7baab08fedaf7aa67a927f3908243a282e890c15" as any, { minConfidence:0, maxResults:2, timeBudgetMs:0 })
  const b:any = (rep.summary as any).budget
  const sum = Object.values(b.phaseMs).reduce((a:any,x:any)=>a+x,0) as number
  console.log(`run${i}: census=${rep.summary.total} phaseTotal=${sum}ms callResolution=${b.phaseMs.callResolution}ms`)
  console.log("   ", JSON.stringify(b.phaseMs))
}
BrainDatabase.closeAll()
