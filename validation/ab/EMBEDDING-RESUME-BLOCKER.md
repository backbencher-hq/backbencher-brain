# Why the embedding backfill is stuck at 36.4%, and what it actually costs to finish

**2026-12-07.** Follow-up to `EMBEDDING-SCALE-RUN.md`. The store holds **152,950 of 420,675**
vectors and cannot be finished with the current credentials. This records the blocker and the
cheapest honest path out, measured rather than estimated.

## Blocker 1 — Jina balance exhausted (hard)

```
HTTP 402  AUTHZ_INSUFFICIENT_BALANCE
"Insufficient account balance. Top up your account at https://jina.ai/api-dashboard/key-manager."
```
Not a defect, not a rate limit. The free allocation is spent.

## Blocker 2 — switching provider means re-embedding EVERYTHING (the expensive one)

A vector only means something inside the space that produced it. Pointing bb at a different model
does not fill the gap — it invalidates the 152,950 good vectors and asks for all 420,675:

```
embeddings: re-embedded 0/420,675 pending symbols with nomic-embed-text;
BACKFILL PENDING — 420,675 symbol(s) still missing the configured model, existing vectors kept
```

The existing vectors ARE kept, which is correct and is why nothing was lost. But they cannot be
topped up by a different model.

**Ollama re-measured on the NEW short text** (the earlier 0.36/sec figure was on the old long
bodies, and is now obsolete):

| workload | throughput | full re-embed |
|---|---:|---:|
| short identity text, batch 1 | 3.51/sec | 21 h |
| batch 8 | 1.40/sec | 15.2 h |
| batch 16 | 1.29/sec | 16.5 h |
| batch 32 | 1.24/sec | 17.2 h |

Ollama is **10x faster than it was** (0.36 → 3.51/sec) because the text is now short, and batching
does not help — it serializes. But even at its best a model switch is a **15-21 hour** job.

## What it actually costs to finish ON JINA

The pending 267,725 symbols are overwhelmingly cheap JSON keys, and they duplicate heavily:

| | |
|---|---:|
| pending symbols | 267,725 |
| **distinct new texts after dedupe** | **17,822** |
| symbols sharing each text | 15.0 |
| chars | 1,606,111 |
| **estimated tokens** | **0.43M** |
| time at 100k tok/min | **~4 min** |

**Finishing costs about 0.43M tokens — roughly 5% of what has already been spent (2.63M).**
The expensive population is already embedded; what remains is the cheap tail.

## Recommendation

**Top up Jina.** It is the only path that does not throw away 152,950 verified vectors, and the
remaining fourth of the work costs ~0.43M tokens. Switching to ollama to avoid a small top-up would
cost 15-21 hours of CPU and discard work that is already correct.

If a switch IS wanted, the honest price is: full re-embed (420,675 symbols), 15-21 h on ollama, or
~28 min on a funded API. There is no cheap way to mix the two spaces.

## Defect found while testing ollama

`BB_EMBEDDING_CALL_TIMEOUT_MS` is hard-coded to 60,000 in `src/ast/parallel-indexer.ts:2842` and is
NOT overridable through the documented `BB_EMBEDDING_TIMEOUT_MS`. A slow local provider trips it and
reports "provider unavailable", which reads as an outage rather than a too-tight bound. Worth fixing
if local providers are to be first-class.
