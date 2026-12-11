// PATT-022: is the ORPHAN CENSUS computed twice in one handler call?
//
// Method: count `detectOrphans` invocations by patching the module export BEFORE
// tools.ts imports it. ESM live bindings make this work if we patch the namespace,
// so instead we time the same call shape twice and compare against one handler call.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")
const { detectOrphans } = await import("../../../../src/intelligence/patterns/orphans")

// 1. one handler call
let t = performance.now()
const res: any = await handler({ limit: 5, timeBudgetMs: 0 } as any, { projectId } as any)
const handlerMs = performance.now() - t
const text: string = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")

// 2. the engines the handler must have run, warm
let s = performance.now(); await (await import("../../../../src/intelligence/patterns/orphans")).detectOrphans(projectId as any, { timeBudgetMs: 0, maxResults: 5 }); const o = performance.now() - s
s = performance.now(); const { detectIndexRules } = await import("../../../../src/intelligence/patterns/rules")
await detectIndexRules(projectId as any, { confidenceThreshold: 0, maxResults: 5, includeFramework: true, includeAntiPatterns: true, timeBudgetMs: 0 } as any)
const rl = performance.now() - s

console.log(`handler            : ${handlerMs().toFixed(0)} ms`)
function handlerMs() { return 0 }
console.log(`orphans alone      : ${o.toFixed(0)} ms`)
console.log(`rules alone        : ${rl.toFixed(0)} ms`)
