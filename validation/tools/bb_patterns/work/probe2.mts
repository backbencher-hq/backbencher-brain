process.env.BB_NO_AUTO_REFRESH="1"
;(globalThis as any).__WATCH = new Set(["_checkFinancialGates","validateContentFields","PaymentColors","check_rss"])
const { detectOrphans } = await import("./orphans-instr")
const { BrainDatabase } = await import("../../../../src/brain/database")
const rep = await detectOrphans("7baab08fedaf7aa67a927f3908243a282e890c15" as any, { minConfidence: 0, maxResults: 100000 })
console.log("census:", rep.summary.total)
BrainDatabase.closeAll()
