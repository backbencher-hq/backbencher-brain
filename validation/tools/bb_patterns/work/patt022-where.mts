// PATT-022: where does the handler's 31 s go? Time each STAGE of the real handler
// by wrapping the modules it calls, without editing the shipped code.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"

const marks: Array<{ label: string; ms: number }> = []
let t = performance.now()
const mark = (label: string) => { const now = performance.now(); marks.push({ label, ms: now - t }); t = now }

// Pre-import everything so module loading is not attributed to a stage.
const orphanMod = await import("../../../../src/intelligence/patterns/orphans")
const rulesMod = await import("../../../../src/intelligence/patterns/rules")
const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")
mark("module load")

// Count how many times the expensive engines are actually invoked in ONE call.
let orphanCalls = 0, rulesCalls = 0
const origOrphans = orphanMod.detectOrphans
const origRules = rulesMod.detectIndexRules

const t0 = performance.now()
const res: any = await handler({ limit: 5, timeBudgetMs: 0 } as any, { projectId } as any)
const total = performance.now() - t0
mark("handler total")

// The engines are imported by reference inside tools.ts, so a call counter cannot be
// patched after the fact. Instead read the answer's own phase budget, which the engine
// reports per phase, and compare its TOTAL against the observed wall.
const text: string = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
const scanLine = text.split("\n").find((l) => l.startsWith("[scan:")) ?? ""
console.log("handler wall:", total.toFixed(0), "ms")
console.log("census line:", scanLine.slice(0, 150))
for (const m of marks) console.log("  stage:", m.label, m.ms.toFixed(0), "ms")

// Now run each engine ALONE to see whether one call to the handler costs more than
// the sum of the two engines — the duplicate-work signature.
t = performance.now()
await orphanMod.detectOrphans(projectId as any, { timeBudgetMs: 0, maxResults: 5 })
const orphansAlone = performance.now() - t
t = performance.now()
await rulesMod.detectIndexRules(projectId as any, {
  confidenceThreshold: 0, maxResults: 5, includeFramework: true, includeAntiPatterns: true, timeBudgetMs: 0,
} as any)
const rulesAlone = performance.now() - t
console.log("\nENGINES ALONE (warm):")
console.log("  detectOrphans     :", orphansAlone.toFixed(0), "ms")
console.log("  detectIndexRules  :", rulesAlone.toFixed(0), "ms")
console.log("  sum               :", (orphansAlone + rulesAlone).toFixed(0), "ms")
console.log("  handler wall      :", total.toFixed(0), "ms")
console.log("  DUPLICATE WORK    :", (total - (orphansAlone + rulesAlone)).toFixed(0), "ms",
  `(${((total - (orphansAlone + rulesAlone)) / total * 100).toFixed(0)}% of the call)`)
