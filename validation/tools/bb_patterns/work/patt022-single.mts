// PATT-022: ONE process, alternating handler vs engine-only, to remove cross-process
// cache effects. If the handler costs materially more than one orphan pass, that is
// duplicate work; if not, the residual is the engine itself.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")
const { detectOrphans } = await import("../../../../src/intelligence/patterns/orphans")

const h: number[] = [], o: number[] = []
for (let i = 0; i < 4; i++) {
  let t = performance.now()
  await handler({ limit: 20, timeBudgetMs: 0 } as any, { projectId } as any)
  h.push(performance.now() - t)
  t = performance.now()
  await detectOrphans(projectId as any, { timeBudgetMs: 0, maxResults: 20 })
  o.push(performance.now() - t)
  console.log(`round ${i}: handler=${h[i].toFixed(0)}  orphans-alone=${o[i].toFixed(0)}  delta=${(h[i]-o[i]).toFixed(0)} ms`)
}
const med = (a: number[]) => { const s=[...a].sort((x,y)=>x-y); return s[Math.floor(s.length/2)] }
console.log(`\nmedian handler      : ${med(h).toFixed(0)} ms`)
console.log(`median orphans-alone: ${med(o).toFixed(0)} ms`)
console.log(`DUPLICATE/OVERHEAD  : ${(med(h)-med(o)).toFixed(0)} ms  (${((med(h)-med(o))/med(h)*100).toFixed(0)}%)`)
