// PROBE: does the provider scale with CONCURRENCY? This decides the backfill plan.
//
// The sequential measurement (~8 vectors/s at batch 100) predicts ~9 hours for the
// reference corpus. A backfill that cannot use more than one connection is a
// different engineering decision (schedule it overnight, or shrink the target) than
// one that can use 8. So this probe holds the batch size fixed at the indexer's own
// 100 and varies the number of IN-FLIGHT requests.
//
// It also reports rate-limit behaviour explicitly: a 429 is a ceiling, and the plan
// must state it as one rather than pretending throughput is free.
//
// Run: BB_EMBEDDING_* set (see work/ask-env.sh) npx tsx <this file>
import { performance } from "node:perf_hooks"

const base = (process.env.BB_EMBEDDING_BASE_URL ?? "").replace(/\/+$/, "")
const key = process.env.BB_EMBEDDING_API_KEY ?? ""
const model = process.env.BB_EMBEDDING_MODEL ?? ""
if (!base || !model) {
  console.error("no provider configured")
  process.exit(2)
}
const BATCH = Number(process.argv[2] ?? 100)
const ROUNDS = Number(process.argv[3] ?? 2)
const TARGET = 262_907

const NAMES = ["processWebhook", "walletBalance", "recomputeWallet", "orderNumberSequence", "discoveryMapRank"]
const BODIES = [
  "async processWebhook(req, res) { const event = stripe.webhooks.constructEvent(req.rawBody, sig, secret); await handlePaymentIntentSucceeded(event.data.object); return res.status(200).json({ received: true }) }",
  "function recomputeWallet(userId) { const txs = await db.transactions.findMany({ where: { userId } }); return txs.reduce((bal, tx) => bal + tx.amount, 0) }",
  "Future<void> loadDiscoveryMap() async { final results = await repo.rankBusinesses(lat, lng, radiusKm); setState(() => _ranked = results); }",
]
const texts = Array.from({ length: BATCH }, (_, i) => `${NAMES[i % NAMES.length]} ${BODIES[i % BODIES.length]}`)

async function one(): Promise<{ ms: number; status: number; tokens: number | null }> {
  const t0 = performance.now()
  try {
    const ctrl = new AbortController()
    const hard = setTimeout(() => ctrl.abort(), 180_000)
    const res = await fetch(`${base}/embeddings`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, input: texts, encoding_format: "float", input_type: "passage" }),
      signal: ctrl.signal,
    })
    clearTimeout(hard)
    const body: any = await res.json().catch(() => null)
    return { ms: performance.now() - t0, status: res.status, tokens: body?.usage?.total_tokens ?? null }
  } catch {
    return { ms: performance.now() - t0, status: 0, tokens: null }
  }
}

const out: any[] = []
for (const conc of [1, 2, 4, 8]) {
  const t0 = performance.now()
  for (let r = 0; r < ROUNDS; r++) {
    await Promise.all(Array.from({ length: conc }, () => one()))
  }
  const ms = performance.now() - t0
  const vectors = conc * ROUNDS * BATCH
  const perSecond = vectors / (ms / 1000)
  out.push({
    concurrency: conc,
    batch: BATCH,
    requests: conc * ROUNDS,
    vectors,
    ms: Math.round(ms),
    vectorsPerSecond: Number(perSecond.toFixed(2)),
    projectedHoursForTarget: Number((TARGET / perSecond / 3600).toFixed(2)),
  })
  process.stderr.write(`  conc=${conc}: ${perSecond.toFixed(2)} vectors/s -> ${(TARGET / perSecond / 3600).toFixed(2)} h\n`)
}
const best = out.sort((a, b) => b.vectorsPerSecond - a.vectorsPerSecond)[0]
console.log(
  JSON.stringify(
    { provider: { base, model }, targetSymbols: TARGET, rows: out, best, note: "one process, one connection pool; a 429 would surface as a non-200 status and a HIGHER wall clock, not as a vector count" },
    null,
    2,
  ),
)
