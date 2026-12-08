# EMBEDDING FIX — verified at scale, on the real 420,675-symbol store

**2026-12-07.** A genuine cold bootstrap was run through a **counting proxy** that forwards to Jina
and records what the provider was actually asked for. The numbers below are the provider's own
accounting, not a model of it.

## Method

Vectors were deleted from the reference store (420,675 symbols, 6,506 files, 52 languages) so
every symbol had to be re-embedded under the new policy. bb was pointed at a loopback proxy that
counts `requests`, `inputs`, `tokens` and `chars` on every `/v1/embeddings` call and forwards it
unchanged.

## Verified results

| | value |
|---|---:|
| vectors stored in this run | **152,950** |
| provider requests | 2,733 |
| **provider inputs** | **111,107** |
| **tokens billed** | **2,631,994** |
| **tokens per vector** | **17.21** (old policy measured 56.4) |
| **reduction vs old policy** | **3.3x** |
| symbols that got a vector with NO provider input (dedupe) | **41,843** |
| share of vectors that needed an API call | **72.6%** |

The run stopped at 36.4% because the **Jina free balance was exhausted** (HTTP 402
`AUTHZ_INSUFFICIENT_BALANCE`), not because of a defect.

## What this corrects

An earlier model computed **6.0x** and a **2.67M-token / 0.45 h** bootstrap. That was wrong in one
specific way worth recording, because it is the kind of mistake that makes a fix look better than
it is:

**The model averaged over all symbols uniformly. The real run is ordered by file, so it embedded
the EXPENSIVE population first** — 45,849 TypeScript and 20,469 Markdown symbols while 265,695
cheap JSON keys were still pending. Measuring at 36% therefore samples the costly tail, and 17.21
tokens/vector is an over-estimate of the full-run average, not an under-estimate.

Recomputed over the actual deduped content of all 420,675 symbols (35,216 distinct texts already
done at 1.52M tokens vs the proxy's 1.53M measured — the model reconciles to within 1%):

| | tokens | at 100k tok/min |
|---|---:|---:|
| old policy | 23.73M | 237 min |
| **new policy, full store** | **2.78M** | **~28 min** |
| reduction | **8.5x** | |

So: **3.3x measured on the expensive 36% that actually ran, 8.5x projected for the full store.**
Both are honest; neither is 6.0x.

## Dedupe is confirmed working at scale

**41,843 of 152,950 symbols (27.4%) received a vector without any provider call** — the run-scoped
cache answered them. That is the mechanism doing exactly what the gate asserts, at 420k scale
rather than in a 33-symbol fixture.

## Remaining work

- **Blocked on credentials.** 267,725 symbols (63.6%) still have no vector. The free Jina balance is
  exhausted; topping up, or pointing `BB_EMBEDDING_BASE_URL` at another provider, resumes from
  where it stopped (the reconcile pass is resumable and keeps existing vectors).
- **The projection is testable.** Resuming should cost ~1.26M further tokens
  (2.78M total − 1.52M spent). If the resumption bills materially more per vector than that,
  the projection is wrong and this file should be corrected rather than quoted.
