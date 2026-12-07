# Embedding throughput benchmark — 2026-12-07

Workload: `.cmp/ab/whead` store, **411,989 symbols** still needing vectors (~23.3M tokens).
Budget from the owner: **45 minutes**.

## LOCAL (ollama, nomic-embed-text 137M, 8 cores) — DISQUALIFIED

| mode | throughput | 411,989 symbols |
|---|---:|---:|
| sequential (median 734ms/item) | **0.36/sec** | **320 hours** |
| 4 workers | 0.28/sec | 410 hours |
| 8 workers | 0.28/sec | 410 hours |
| 16 workers | 0.28/sec | 413 hours |
| /api/embed batch=8 | 0.31/sec | 364 hours |
| /api/embed batch=32 | 0.27/sec | 421 hours |
| /api/embed batch=64 | 0.24/sec | 475 hours |

**Concurrency made it WORSE**, not better: Ollama serializes inference on the CPU and the extra
requests only add queueing. Local max is ~0.36/sec against a 45-minute budget that needs
**153/sec — 425x short**. Local is not an option, as the owner suspected.

## NVIDIA NIM (current config, nemotron-3.5-embed-8b) — 97–110 min

| mode | throughput | 411,989 symbols |
|---|---:|---:|
| batch=16 | 11.8/sec | 581 min |
| batch=32 | 35.4/sec | 194 min |
| batch=64 | 62.7/sec | **110 min** |
| batch=128 | 66.9/sec | **103 min** |
| 8 concurrent x32 | 70.9/sec | **97 min** |

Best observed: **97 minutes** — still more than 2x the 45-minute budget, but it FINISHES in one
unattended run. Rate limits were never the blocker; the 25,000-item `EMBED_QUEUE_ITEM_CAP` was.

## Conclusion

Neither option fits 45 minutes for a cold 412k-symbol backfill.
- Local: **320+ hours. Rejected.**
- NVIDIA at batch 64-128: **~100 minutes.** Acceptable if the budget can move to ~2 hours.

**The real fix is not a provider — it is not doing 412k in one sitting.** The AB-1 reconcile pass
is resumable: each run embeds what it can and records the remainder. Two ~50-minute runs complete
the index with zero cost and zero local CPU.
