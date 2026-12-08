# EMBEDDING BACKFILL — COMPLETE, 100% coverage, verified

**2026-12-07.** The reference store now holds a vector for **every symbol**, in one consistent
space, measured by a counting proxy that records what the provider was actually asked for.

## Final state

| | |
|---|---:|
| symbols | 420,675 |
| embedding rows | **420,675** |
| **symbols with a vector** | **420,675 = 100.00%** |
| missing | **0** |
| model / dim | `jina-embeddings-v5-omni-small` / 1024 (single space, no mix) |
| rows without `content_hash` | **0** |
| rows with dimension ≠ 1024 | **0** |

## Cost — measured, provider-side

| run | requests | inputs | tokens | wall clock |
|---|---:|---:|---:|---:|
| first (free balance ran out at 36.4%) | 2,733 | 111,107 | 2,631,994 | 57 min |
| resume (new key, 267,725 remaining) | 2,386 | 66,420 | 761,371 | 31 min |
| **total** | **5,119** | **177,527** | **3,393,365** | **88 min** |

**8.07 tokens per vector, against the old policy's measured 56.4 — a 7.0x reduction.**

The resume run averaged **2.84 tokens/vector**, confirming the analysis: once the expensive code
population was done, the remaining JSON-key tail was nearly free.

## Did the two fixes actually deliver?

| fix | evidence |
|---|---|
| **identity-shaped text** | 8.07 tok/vector vs 56.4 = **7.0x** (projected 8.5x; the shortfall is the expensive population being embedded first, so the full-run average is slightly above projection) |
| **in-run dedupe** | 177,527 provider inputs produced **420,675 vectors** — **243,148 symbols (58%) got a vector for free** |

Both are now measured over the complete store, not projected.

## Verification

| gate | result |
|---|---|
| symbols with a vector | **420,675 / 420,675** |
| `verify-embedding-coverage` | **16/16 PASS** |
| `verify-embedding-dedupe` | **12/12 PASS** |
| `verify-engine-dist-parity` | **12/12 PASS** |

## What this corrects from earlier in the campaign

- My first estimate of **6.0x / 45 min** was wrong (uniform-average model).
- The second, **8.5x / ~28 min**, was closer: actual is **7.0x / 88 min wall clock** across two
  runs — 57 min of which was spent before the balance ran out, so a single uninterrupted run on a
  funded key would be materially shorter than 88 min.
- The original **15 hour** figure is gone: it was the old policy at 56.4 tokens/vector on a
  rate-limited free tier.

## Honest notes

- **88 minutes is wall clock, not quota time.** It includes the interrupted run, retries and
  local DB writes. The token volume is 3.39M.
- **Full bodies are not in the vectors.** Exact-phrase search within a body uses `bb_search`
  (FTS). This is a behaviour change and belongs in the release notes.
- **The store is the reference comparison store**, not a user index; a real user's cold bootstrap
  is the same shape at their repo's symbol count.
