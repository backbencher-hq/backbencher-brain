# WHY EMBEDDING TAKES 15 HOURS — a measured investigation

**Question (owner):** if a small repo like backbencher-brain takes 15 hours, what happens to
linux/chromium/IntelliJ? Are there too many symbols, too many relationships, or is our own work
wrong?

**Answer in one line:** relationships cost **zero** tokens — they are not the problem. The problem
is that bb embeds **420,675 symbols of which 63.7% are JSON keys and 75.7% are duplicate text**,
so we spend **~70% of our token budget on text nobody will ever search for**.

Measured 2026-12-07 on the real store (6,506 files, 52 languages, 420,675 symbols).

---

## 1. Relationships are NOT the cost (the owner's hypothesis, refuted)

| | count |
|---|---:|
| relationships | 941,418 |
| embedding rows | 61,756 |
| `entity_type` values | symbol kinds only — `class`, `property`, `function`, … |

**Embeddings are per-SYMBOL. A relationship never generates a token.** 941,418 relationships cost
nothing to embed. The 15 hours is 100% symbols, 0% relationships.

## 2. The real cause — JSON structural keys are 64% of the bill

| language | files | symbols | sym/file | tokens | tok/file |
|---|---:|---:|---:|---:|---:|
| **json** | **662** | **267,937** | **405** | **15.3M (64.4%)** | 23,078 |
| typescript | 5,049 | 119,089 | 24 | 6.8M (28.8%) | 1,352 |
| markdown | 477 | 25,210 | 53 | 1.5M (6.2%) | 3,080 |
| graphql | 23 | 4,203 | 183 | 7k | 309 |

**662 JSON files (10% of files) produce 63.7% of symbols and 64.4% of tokens.** A JSON file
averages **405 symbols** and **23,078 tokens**; a TypeScript file averages 24 symbols and 1,352
tokens. JSON is **17x more expensive per file** and is the single reason this index is huge.

`bb_semantic_embedding` is a semantic SEARCH index. Nobody searches for the JSON key `"line"`,
and yet we embed it as a vector.

### The worst offenders are pure noise

| text | times embedded |
|---|---:|
| `line` | **11,280** |
| `stale` | **10,785** |
| `confidence` | 6,544 |
| `isExternal` | 6,095 |
| `depth` | 3,412 |

`line` is embedded 11,280 times — 10,814 of them from JSON, 451 from TypeScript scripts. Each copy
is a separate API call for a byte-identical string.

## 3. 42.4% of all tokens are EXACT REPEATS

| | |
|---|---:|
| symbols sharing their exact text with another symbol | **318,412 / 420,675 = 75.7%** |
| chars spent re-embedding identical text | **39.5M / 93.1M = 42.4%** |
| **tokens wasted** | **10.1M of 23.7M** |

A second, softer duplication: **165,995 children (54.1%) have their source text as a substring of
their parent's**, so 46.2% of characters also appear inside a larger symbol's snippet. That one is
a *quality* choice, not pure waste — the child and parent legitimately need different vectors.

### bb ALREADY HAS the machinery and does not use it for indexing

- `_embedCache`, a text→vector map keyed by `sha1(text)` — but `EMBED_CACHE_MAX` defaults to
  **128 entries** (`engine.ts:219`). It is an LRU for repeated *queries*, evicted long before it
  could dedupe a 420k-symbol indexing run.
- `brain_semantic_embedding.content_hash` — populated on 60,156 rows with 55,664 distinct values,
  but it is written per-symbol and never consulted to skip a duplicate.

So the fix is not new infrastructure. It is **using the cache we already have, at indexing scale.**

## 4. What the numbers become

**BUT the token volume is only HALF the story — and this is the bigger finding.**

| scenario | tokens | pure quota time at 100k tok/min |
|---|---:|---:|
| today (all symbols, no dedupe) | 23.7M | **4.0 h** |
| dedupe identical text | 13.7M | **2.3 h** |
| skip structural-key languages | 7.0M | **1.2 h** |
| both | 6.6M | **1.1 h** |

### We are using only 24% of the quota we pay for

| | |
|---|---:|
| observed sustained rate | **425 symbols/min** |
| tokens/symbol | 56.4 |
| **tokens actually spent per minute** | **23,970** |
| allowance | 100,000 |
| **quota utilisation** | **24%** |
| observed wall time | **16.5 h** |
| theoretical floor for the same tokens | **4.0 h** |
| **inefficiency factor** | **4.2x** |

So there are TWO independent defects, and they multiply:

1. **We send 3.5x more tokens than we need** (23.7M → 6.6M: JSON keys + duplicates).
2. **We only use 24% of the rate limit** while doing it (4.2x wall-clock waste).

Fix either alone gets us from 16.5h to ~4-5h. Fix both and a full backfill is **~1.1 hours**.

## 5. Scale to the repos the owner named

Rate: **1,076 code tokens per file** (7.0M ÷ 6,506 measured), at 100k tok/min.

At 1,076 code tokens/file, and applying the measured 4.2x quota inefficiency:

| repo | files | code tokens | quota floor | **realistic (today)** | **after both fixes** |
|---|---:|---:|---:|---:|---:|
| backbencher-brain | 6,506 | 7.0M | 1.2 h | **~5 h** | **~1.1 h** |
| linux kernel | 80,000 | 86M | 14 h | ~60 h | ~14 h |
| IntelliJ | 250,000 | 269M | 45 h | ~190 h | ~45 h |
| chromium | 400,000 | 430M | 72 h | **~300 h** | **~72 h** |

**So yes — this is an issue everyone will face.** But it is not a mystery and not a brick wall:
- the *quota floor* is honest and unavoidable (chromium ≈ 72 h of a 100k tok/min allowance),
- the *4.2x on top of it* is entirely ours,
- and the *3.5x token excess* is entirely ours.

Today chromium would take ~12 days. After the two fixes, ~3 days — and that is a one-time cost,
after which re-indexing is incremental.

## 6. What is genuinely inherent vs genuinely our fault

**Inherent (no fix):**
- Real code needs embedding, and 1,076 tokens/file is a plausible average.
- Rate limits are a provider economics fact. 100k tok/min is Jina's free tier; paid tiers scale.

**Our fault — three findings, all fixable without new infrastructure:**
1. **Structural-key languages are embedded.** JSON/YAML/Markdown/SQL/GraphQL = 70% of tokens.
   These are lookup tables, not prose. `analysis-exclusions.ts` already declares this vocabulary
   "has no callers" for resolution — the same judgement was never applied to embeddings.
2. **No text dedupe at indexing scale.** 42.4% of tokens are byte-identical repeats; the cache
   exists but is sized 128.
3. **Markdown table cells each receive the WHOLE row as `source_text`.** Four cells of one table
   row → four identical vectors. This is a real analyzer defect, not a policy choice.

## 7. Recommendation

**Ranked by tokens saved per unit of risk:**

1. **Use the full rate limit (4.2x, free).** We spend 24k of 100k tok/min. The pacing window I
   added is deliberately conservative and the indexing loop re-reads the DB between batches, so
   wall-clock is spent outside the API. Wider batches + tighter pacing toward the real ceiling is
   the single biggest win and needs no policy change. *16.5h → ~4-5h.*
2. **Skip embedding for structural-key languages (3.5x).** Nobody semantic-searches `"line"` or
   `"stale"`. Keep them in the graph and in lexical `bb_search`, where lookups belong.
   *Takes the floor from 4.0h → 1.2h.*
3. **Dedupe by `content_hash` inside one indexing run.** Frees 10.1M repeated tokens; the column
   and the hash already exist (the cache is just sized 128).
4. **Fix the Markdown cell `source_text`.** Correctness defect: every cell of a table row receives
   the whole row, so four cells produce four identical vectors.

**Do 1+2 and a full backfill is ~1 hour instead of 16.5.** The remaining time is the honest cost of
embedding real code.

**This is not a provider problem and not a rate-limit problem.** We are paying a premium to embed
a table of keys.
