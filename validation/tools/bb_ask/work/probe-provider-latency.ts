// PROBE: the embedding provider's REAL latency distribution (not one number).
//
// ASK-002 left the diagnosis half-finished: it measured "5.2–6.0 s" and stopped.
// A single number cannot answer "what SHOULD the default wait ceiling be?", because
// a read tool's ceiling is a TAIL decision (how often do I time out?), not a mean.
// This probe issues N single-text /embeddings calls and reports the distribution:
// p50, p90, p95, p99, max, and the share that would have exceeded each candidate
// default. It costs N tiny requests — no bulk backfill, nothing written.
//
// Run: BB_EMBEDDING_* set (see work/ask-env.sh) npx tsx <this file> [N]
import { performance } from "node:perf_hooks"

const N = Number(process.argv[2] ?? 20)
const base = (process.env.BB_EMBEDDING_BASE_URL ?? "").replace(/\/+$/, "")
const key = process.env.BB_EMBEDDING_API_KEY ?? ""
const model = process.env.BB_EMBEDDING_MODEL ?? ""
if (!base || !model) {
  console.error("no provider configured: set BB_EMBEDDING_BASE_URL/_API_KEY/_MODEL")
  process.exit(2)
}

// A spread of realistic ask-time queries, not one string: latency can depend on
// input length, and the ask path embeds a natural-language question of varying size.
const QUERIES = [
  "where is the payment webhook handler verified",
  "how does wallet balance get recomputed",
  "stripe",
  "what happens when a customer disputes a charge",
  "how are push notifications delivered to delivery partners",
  "order number sequence allocation",
  "which function validates the firebase auth token",
  "how does the discovery map rank businesses",
  "where is the refund flow implemented",
  "what recomputes the dashboard aggregate metrics",
]

type Sample = { ms: number; chars: number; ok: boolean; status: number; note: string }
const samples: Sample[] = []

for (let i = 0; i < N; i++) {
  const text = QUERIES[i % QUERIES.length] + (i < QUERIES.length ? "" : ` #${i}`)
  const t0 = performance.now()
  let status = 0
  let ok = false
  let note = ""
  try {
    const ctrl = new AbortController()
    const hard = setTimeout(() => ctrl.abort(), 120_000) // measure, do not bound the measurement
    const res = await fetch(`${base}/embeddings`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, input: text, encoding_format: "float", input_type: "query" }),
      signal: ctrl.signal,
    })
    clearTimeout(hard)
    status = res.status
    const body = await res.json().catch(() => null)
    ok = res.ok && Array.isArray((body as any)?.data)
    if (!ok) note = JSON.stringify(body).slice(0, 160)
  } catch (e: any) {
    note = e?.name === "AbortError" ? "aborted at 120s" : String(e?.message ?? e).slice(0, 160)
  }
  const ms = performance.now() - t0
  samples.push({ ms: Math.round(ms), chars: text.length, ok, status, note })
  process.stderr.write(`  [${i + 1}/${N}] ${Math.round(ms)}ms ${ok ? "ok" : `FAIL(${status || note})`}\n`)
}

const okMs = samples.filter((s) => s.ok).map((s) => s.ms).sort((a, b) => a - b)
const pct = (p: number): number | null => {
  if (okMs.length === 0) return null
  const idx = Math.min(okMs.length - 1, Math.max(0, Math.ceil((p / 100) * okMs.length) - 1))
  return okMs[idx]
}
const totalMs = samples.reduce((a, s) => a + s.ms, 0)
const out = {
  provider: { base, model },
  n: N,
  ok: okMs.length,
  failed: samples.length - okMs.length,
  failures: samples.filter((s) => !s.ok).map((s) => ({ status: s.status, note: s.note })),
  latencyMs: {
    min: okMs[0] ?? null,
    p50: pct(50),
    p90: pct(90),
    p95: pct(95),
    p99: pct(99),
    max: okMs[okMs.length - 1] ?? null,
    mean: okMs.length ? Math.round(okMs.reduce((a, b) => a + b, 0) / okMs.length) : null,
  },
  // THE DECISION INPUT: at a candidate ceiling of C ms, what share of calls time out?
  timeoutRiskAtCeiling: Object.fromEntries(
    [2000, 5000, 8000, 10000, 15000, 20000, 30000, 60000].map((c) => [
      `${c}ms`,
      N === 0 ? null : Number(((samples.length - samples.filter((s) => s.ok && s.ms <= c).length) / samples.length).toFixed(3)),
    ]),
  ),
  wallClockMs: Math.round(totalMs),
  // One sequential call at a time — the smallest meaningful unit of the backfill.
  callsPerMinuteSequential: totalMs > 0 ? Number(((N / totalMs) * 60_000).toFixed(1)) : null,
  samples,
}
console.log(JSON.stringify(out, null, 2))
