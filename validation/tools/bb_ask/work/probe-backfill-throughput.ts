// PROBE: backfill THROUGHPUT — vectors per second at realistic batch sizes.
//
// The coverage plan needs arithmetic, and the arithmetic needs the real unit:
// the indexer queues batches (`SemanticEngine.embedMany` → /embeddings with an
// input ARRAY). A single-text latency probe would understate throughput, because
// one request returning 64 vectors amortises the round trip.
//
// What is measured, per batch size B in {1, 8, 32, 64, 100}:
//   · wall clock for R requests of B texts each
//   · vectors/second
//   · the projected hours to cover a target corpus at that rate
// Texts are drawn from REAL symbol text shaped like `buildEmbeddingText()` output
// (name + docstring + body), because token count drives provider time.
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
const REQUESTS = Number(process.argv[2] ?? 3)
const TARGET = Number(process.argv[3] ?? 262_907)

// Shaped like buildEmbeddingText: identifier, then some prose, then a body.
const NAMES = ["processWebhook", "walletBalance", "recomputeWallet", "orderNumberSequence", "discoveryMapRank", "firebaseAuthToken", "allocateOrderNumber", "handlePaymentIntentSucceeded"]
const BODIES = [
  "async processWebhook(req, res) { const event = stripe.webhooks.constructEvent(req.rawBody, sig, secret); switch (event.type) { case 'payment_intent.succeeded': await handlePaymentIntentSucceeded(event.data.object); break } return res.status(200).json({ received: true }) }",
  "function recomputeWallet(userId) { const txs = await db.transactions.findMany({ where: { userId } }); return txs.reduce((bal, tx) => bal + tx.amount, 0) }",
  "Future<void> loadDiscoveryMap() async { final results = await repo.rankBusinesses(lat, lng, radiusKm); setState(() => _ranked = results); }",
  "const handler = onRequest(async (req, res) => { const decoded = await admin.auth().verifyIdToken(req.headers.authorization); res.json({ uid: decoded.uid }) })",
]

function makeText(i: number): string {
  const name = NAMES[i % NAMES.length]
  const body = BODIES[i % BODIES.length]
  return `${name} ${body}`
}

type Row = { batch: number; requests: number; vectors: number; ms: number; perSecond: number; perVectorMs: number; projectedHoursForTarget: number; errors: number }
const rows: Row[] = []

for (const batch of [1, 8, 32, 64, 100]) {
  let errs = 0
  const texts = Array.from({ length: batch }, (_, i) => makeText(i))
  const t0 = performance.now()
  for (let r = 0; r < REQUESTS; r++) {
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
      if (!res.ok) errs++
      await res.text()
    } catch {
      errs++
    }
  }
  const ms = performance.now() - t0
  const vectors = batch * REQUESTS
  const perSecond = vectors / (ms / 1000)
  rows.push({
    batch,
    requests: REQUESTS,
    vectors,
    ms: Math.round(ms),
    perSecond: Number(perSecond.toFixed(2)),
    perVectorMs: Number((ms / vectors).toFixed(1)),
    projectedHoursForTarget: Number((TARGET / perSecond / 3600).toFixed(2)),
    errors: errs,
  })
  process.stderr.write(`  batch=${batch}: ${perSecond.toFixed(2)} vectors/s, ${errs} err\n`)
}

const best = rows.filter((r) => r.errors === 0).sort((a, b) => b.perSecond - a.perSecond)[0] ?? null
console.log(
  JSON.stringify(
    {
      provider: { base, model },
      targetSymbols: TARGET,
      requestsPerSize: REQUESTS,
      rows,
      best: best
        ? {
            batch: best.batch,
            vectorsPerSecond: best.perSecond,
            projectedHoursForTarget: best.projectedHoursForTarget,
            projectedHoursNote: "single-connection sequential; the real indexer also writes each row",
          }
        : null,
      // The reference store's real shape, for the "what re-embeds" arithmetic.
      referenceStore: {
        symbols: 262_907,
        embeddedUnderOldTag: 6_477,
        embeddedUnderNewTag: 146,
        missing: 262_907 - 6_623,
      },
    },
    null,
    2,
  ),
)
