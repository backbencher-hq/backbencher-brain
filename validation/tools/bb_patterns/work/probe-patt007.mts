// PATT-007: where does a 1,500 ms budget spend its 14.5 s?
// The engine's own phaseMs only covers phases wrapped in phase(). Measure the rest.
process.env.BB_NO_AUTO_REFRESH = "1"
const { detectOrphans } = await import("../../../../src/intelligence/patterns/orphans")
const { BrainDatabase } = await import("../../../../src/brain/database")
const t0 = Date.now()
const rep = await detectOrphans("7baab08fedaf7aa67a927f3908243a282e890c15" as any, { minConfidence: 0, maxResults: 2, timeBudgetMs: 1500 })
const wall = Date.now() - t0
const b: any = (rep.summary as any).budget
console.log("WALL ms:", wall, " budget:", b?.timeBudgetMs, " exhausted:", b?.exhausted)
console.log("phases completed:", b?.phasesCompleted)
console.log("phases SKIPPED  :", b?.phasesSkipped)
console.log("phaseMs         :", JSON.stringify(b?.phaseMs))
const sum = Object.values(b?.phaseMs ?? {}).reduce((a: any, x: any) => a + x, 0)
console.log("sum of gated phases:", sum, "ms  => UNGATED work:", wall - sum, "ms")
BrainDatabase.closeAll()
