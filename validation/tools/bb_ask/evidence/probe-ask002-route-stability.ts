// PROBE (ASK-002 declaration side): does the same query on the same store take
// the same route twice? The 2 s wait ceiling is shorter than the provider's
// measured 5.2-6.0 s latency, so the route is expected to vary call to call.
// Measures the ROUTE the answer reports, not what we wish it reported.
import { quickAnswer } from "../../../../src/intelligence/search/quick-answer"

process.env.BB_NO_AUTO_REFRESH = "1"
delete process.env.BB_EMBEDDING_TIMEOUT_MS // the DEFAULT ceiling, as a caller meets it
const projectId = process.env.BB_PROBE_PROJECT!
const RUNS = Number(process.env.BB_PROBE_RUNS ?? "5")
const out: any[] = []
for (let i = 0; i < RUNS; i++) {
  const t0 = Date.now()
  const r: any = await quickAnswer(projectId as any, "how does the wallet payment flow work", { limit: 2 } as any)
  const f = r.retrieval ?? {}
  out.push({
    run: i + 1,
    ms: Date.now() - t0,
    method: f.method,
    reason: f.fallbackReason ?? null,
    measured: f.measured,
    timedOut: f.embeddingTimedOut ?? false,
    waitCeiling: f.embeddingWaitCeilingMs ?? null,
    boundsTotal: r.bounds?.totalMatches ?? null,
  })
}
const routes = new Set(out.map((r) => `${r.method}/${r.reason}`))
console.log(JSON.stringify({ runs: out, distinctRoutes: [...routes], nondeterministic: routes.size > 1 }, null, 2))
