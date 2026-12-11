// PATT-022: DEFINITIVELY count how many times each engine runs in one handler call,
// using SQLite itself as the counter — a temp table in the connection, incremented
// by a statement-level trigger is overkill; instead we measure the engine's own
// reported per-phase totals and compare to a single warm engine pass.
//
// The decisive test for DUPLICATE WORK: if the handler ran the orphan engine twice,
// its wall would be ~2x a single pass, consistently. Run both ALTERNATELY many times
// and look at the DISTRIBUTION, not one sample.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")
const { detectOrphans } = await import("../../../../src/intelligence/patterns/orphans")

const H: number[] = [], O: number[] = []
for (let i = 0; i < 8; i++) {
  let t = performance.now()
  await handler({ limit: 20, timeBudgetMs: 0 } as any, { projectId } as any)
  H.push(performance.now() - t)
  t = performance.now()
  const rep = await detectOrphans(projectId as any, { timeBudgetMs: 0, maxResults: 20 })
  O.push(performance.now() - t)
  if (i === 7) {
    const pm = rep.summary.budget.phaseMs
    const tot = Object.values(pm).reduce((a: number, b: any) => a + Number(b), 0)
    console.log("single-pass phase total:", tot.toFixed(0), "ms  (phases:", Object.keys(pm).length + ")")
  }
}
const med = (a: number[]) => { const s=[...a].sort((x,y)=>x-y); return s[Math.floor(s.length/2)] }
const min = (a: number[]) => Math.min(...a)
console.log("\nHANDLER      ms:", H.map((x)=>x.toFixed(0)).join(", "))
console.log("ORPHANS ALONE ms:", O.map((x)=>x.toFixed(0)).join(", "))
console.log(`\nmedian  handler=${med(H).toFixed(0)}  orphans=${med(O).toFixed(0)}  ratio=${(med(H)/med(O)).toFixed(2)}x`)
console.log(`minimum handler=${min(H).toFixed(0)}  orphans=${min(O).toFixed(0)}  ratio=${(min(H)/min(O)).toFixed(2)}x`)
console.log(`\nVERDICT: ratio ~2.0 => duplicate engine run; ratio ~1.0-1.2 => no duplicate work`)
