// PATT-020: how much of the residual scan cost is page-cache pressure?
//
// METHOD: run the SAME shipped detectOrphans twice in one process and compare round
// 1 (cold: 8.16 GB db, 2.56 GB WAL, 7 GB RAM) against rounds 4-5 (whatever is now
// resident). The delta is the part of the latency that is I/O on this host rather
// than work the engine does — the number that decides whether 5 s is reachable by
// rewriting queries or only by a smaller index.
process.env.BB_NO_AUTO_REFRESH = "1"
const { detectOrphans } = await import("../../../../src/intelligence/patterns/orphans")
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const times: number[] = []
for (let i = 0; i < 6; i++) {
  const t = performance.now()
  await detectOrphans(projectId as any, { timeBudgetMs: 0, maxResults: 20 })
  times.push(performance.now() - t)
}
const med = (a: number[]) => { const s=[...a].sort((x,y)=>x-y); return s[Math.floor(s.length/2)] }
console.log("rounds(ms):", times.map((t) => t.toFixed(0)).join(", "))
console.log("first (cold) :", times[0].toFixed(0), "ms")
console.log("median 1-5   :", med(times.slice(1)).toFixed(0), "ms")
console.log("min of all   :", Math.min(...times).toFixed(0), "ms")
