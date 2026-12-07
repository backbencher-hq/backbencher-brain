# Jina embeddings — benchmark, 2026-12-07

**Key stored in `.secrets/jina.env` (gitignored, chmod 600, never in any commit).
Verified: `git check-ignore` matches; `git log --all -S<key>` empty; no tracked file contains it.**

## Contract — compatible with what bb already speaks

```
POST https://api.jina.ai/v1/embeddings
Authorization: Bearer $JINA_API_KEY
{"model":"jina-embeddings-v5-omni-small","task":"retrieval.passage","normalized":true,
 "input":[{"text":"..."}]}
```
- **dimension: 1024** (`nvidia/nemotron-3.5-embed-8b` is 4096; local nomic is 768)
- OpenAI-style responses, reports `usage.total_tokens`
- `task` should be `retrieval.passage` for indexing, `retrieval.query` for search —
  the corpus and the query MUST use their respective task values or scores degrade

## Throughput (411,989 symbols still needing vectors)

| batch | parallel | throughput | time |
|---:|---:|---:|---:|
| 1 | 1 | 3.2/sec | 2155 min |
| 16 | 1 | 31.0/sec | 221 min |
| 64 | 1 | 48.0/sec | 143 min |
| 128 | 1 | 58.3/sec | 118 min |
| **128** | **2** | **124.7/sec** | **55 min** |
| 128 | 4 | — | **HTTP 429** |
| 256 | 2 | 97.6/sec | 70 min |

**Sustained over 3 waves at batch 128 x 2 parallel: 126.7/sec → 54.2 min.**

Rate limit sits between concurrency 2 and 4. Batch 128 at concurrency 2 is the sweet spot.

## Token budget

Measured ratio 0.255 tokens/char on real payloads → the corpus (**93.1M chars**) needs
**~23.8M tokens** for a full re-embed. That is the number to check against the free allowance.

## Verdict

**Meets the requirement in every way except the strict 45-minute clock:**
- 54 min vs a 45-min budget — **9 minutes over**
- **25x faster than the HF Space** it replaces (30 req/min, 2000/day, concurrency 2, and
  503-overloaded in practice)
- **350x faster than local ollama** (0.36/sec)

Against the HF Space: the Space could not have finished at all (3.2 days at 2000 req/day).
Against NVIDIA at batch 64: 110 min. **Jina at 55 min is the fastest option measured.**

And it is resumable, so 45-minute runs complete it in two passes with room to spare.
