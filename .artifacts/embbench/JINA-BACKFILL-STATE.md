# Jina backfill — measured state and the real constraint

**2026-12-07.** Store `.cmp/ab/whead` (6,506 files / 420,675 symbols).
Loop `.artifacts/embbench/drain-loop.sh` is running and resumable.

## The constraint is TOKENS, not minutes and not requests

Jina's free tier meters **100,000 tokens/minute**. Measured from real payloads:
**56.4 tokens/symbol**. So the hard ceiling is:

```
100,000 tok/min ÷ 56.4 tok/sym = 1,772 symbols/min THEORETICAL
```

Observed sustainable after pacing: **425 symbols/min** (~24k tok/min — well under the cap,
because the indexing loop also spends time on non-embedding work per pass).

## Live measurement

| time | jina vectors |
|---|---:|
| 15:03 | 750 |
| 15:07 | 7,150 |
| 15:18 | 16,450 |
| 15:28 | 25,500 |
| 15:33 | **27,200** |

Rate over a 2-minute window: **+850 (425/min)**.
Remaining 393,725 → **~15.4 hours**.

## What was fixed to get here

1. **`task` vs `input_type`** — Jina ignores `input_type` entirely (identical vector to sending
   nothing) and only reads `task`. Added `embeddingTask()`; without it every Jina vector for a
   query would equal the passage vector.
2. **Token-budget pacing** (`BB_EMBEDDING_TOKENS_PER_MINUTE`) — the client had no pacing at all,
   so it burst until 429, and the indexer treats two consecutive rate-limited batches as
   "provider unavailable" and aborts the pass. Pacing lifted per-pass yield **500 → 3,250
   (6.5x)**.
3. **Retry cap raised** 4s → 60s, matching the one-minute window, so a retry survives the reset.

## Why this is not 55 minutes

The 55-minute figure in `JINA-RESULT.md` was measured against a **burst** — 128-input batches at
concurrency 2, which the API tolerated for the duration of the benchmark but which cannot be
sustained: the token meter trips within ~14 batches. The sustained figure is **425/min**.

## The arithmetic the owner needs

| plan | tokens | sustained time |
|---|---:|---:|
| Jina free, full re-embed 420k | 23.6M | **~15 h** |
| Jina free, 1024-dim (current) | 23.6M | ~15 h |
| Jina paid (higher tok/min) | 23.6M | scales linearly with the tier |

Local ollama was 0.36/sec = **320 h**. Jina is ~20x faster than that, and 3.9x faster than the
5-hour sleep-free theoretical if the meter were the only cost.
