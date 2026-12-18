<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the operator's guide to bb_ask: which route answers a question,
what each number means, how freshness is marked, what the limits are, and how the
behaviour is verified.

WHO IT IS FOR — anyone calling bb_ask through an MCP host, the CLI or a library, and the
maintainer who must keep the page true when the engine changes.

EDIT TOGETHER WHEN THIS CHANGES — src/mcp/tools/bb_ask/{descriptor,handler}.ts,
src/intelligence/search/{quick-answer,semantic-search}.ts,
script/tool-docs/curation/bb_ask.ts, docs/tools/bb_ask.md, and the gates named in
"Verification" below.
-->

# bb_ask — answers, retrieval and what the numbers mean

`bb_ask` answers a natural-language question from the index. It is not one algorithm: it
picks one of four routes before retrieving anything, and every answer states which route
answered, how confident the route can be, and how many matches exist versus how many are
shown.

## Routes

| route | when | answer | similarity printed? |
| --- | --- | --- | --- |
| **exact aggregate** | "how many …", "largest file", "most complex function" | an exact SQL count/extreme over the indexed snapshot, with the snapshot's timestamp | no — it is not a similarity claim |
| **exact symbol name** | the query is a single symbol name that exists in the index | that symbol, matched by name; its neighbours are listed and labelled as neighbours | only on the neighbour blocks |
| **semantic retrieval** | stored embeddings exist in the query model's vector space and at least one clears the floor | ranked matches with cosine similarities | yes, with the model and coverage named |
| **keyword fallback** | embeddings are unavailable, or nothing clears the floor | lexical matches | **no** — none was computed, and the answer says so |

A keyword-fallback answer is labelled as *search results, not a verified answer*: it points at
candidate code, it does not claim a verified fact about it.

When nothing matches, the answer is an explicit "I couldn't find…" with zero sources; it
never claims the code does not exist. When there is no index at all, the answer says so and
does not create one.

## The answer envelope

Every answer contains five blocks:

```
answer: <the answer, with any route-specific notes>
confidence: <value> (<kind>)        — or "not a measurement" when the ranking is non-discriminative
[index: snapshot <iso> (<age> ago)] — exact aggregates only
[retrieval: method=…, queryModel=…, indexModel=…, dimension=…, embeddingCoverage=…,
            libraryCoverage=…, reason=…, scanned=…/cap, filtered=…, candidates=…,
            ranking=non-discriminative (n within the margin of the best)]
[bounds: returned=N, totalMatches=<N|unknown>, truncated=<bool>[, truncationReason=…]]
[provenance: <evidenceClass> via <engine> (<route>)[; unknown: …]]
```

`confidence` kinds:

| kind | meaning |
| --- | --- |
| `exact aggregate over the index` | a direct SQL aggregate, exact about the snapshot |
| `exact name lookup, not a similarity claim` | the symbol identity is exact; its behaviour is not described |
| `mean of the returned similarities, bounded 0.2–0.85` | a real cosine mean from the vector path |
| `capped, because the ranking cannot separate its top results` | the ranking is declared non-discriminative. The mean would be 0.6–0.8 by accident of body length, so **no number is printed**; the answer says the scores are not a measurement |
| `declared floor; no score was computed on that path` | lexical fallback (0.2) or declared-low no-match (0.1) |
| `name-match heuristic` | symbol-search fallback, from the engine's relevance tiers |

`[bounds:]` is how a caller decides whether the list is complete: `totalMatches` is the
number of candidates above the similarity floor (or an explicit `unknown` on routes that
cannot know it), `truncated` is true when the scan cap or the page size cut the set, and
`truncationReason` names which one. A page is never presented as a corpus.

## The page size

`limit` is a whole number **1..100**, default **5**. Values outside it are refused with a
named error, never clamped: `0` used to become the engine default, print results and then
add "no matches were requested", and a very large page turns a question into a snippet
dump. A larger page is also a larger work budget.

## Exact aggregates

Counts cover: symbols · functions (both `function`- and `method`-kind, so a method-first
language is not reported as zero) · classes · interfaces · structs · enums · traits · types ·
constants · relationships · imports · files (optionally by language) · the largest file ·
the most complex function.

A count question about anything else (`how many endpoints`, `how many lines of code`) is
refused by name with the countable list attached, rather than answered with unrelated
search results.

Every aggregate reports the index snapshot it describes:

```
[index: snapshot 2026-11-01T22:09:34.000Z (693 s ago); these counts describe the indexed
 snapshot, not the working tree]
```

A count is exact about that snapshot. Files changed after the last index write are not
reflected, and the timestamp is how a reader judges the gap.

## Semantic retrieval

### Model consistency

The query vector's producing model is authoritative (`SemanticEngine.getLastEmbeddingModel()`,
or the local label after a provider timeout). Only stored embeddings whose `embedding_model`
equals the query model **and** whose `vector_dimension` equals the query vector's length are
compared. Different models occupy different vector spaces even at equal dimension, so
cross-model comparison is prohibited; `tfidf-v1` and any non-finite vector are excluded from
the dense path, and a non-finite cosine is discarded (never NaN).

### Similarity floors

| query space | floor |
| --- | --- |
| model embeddings (API-configured) | **0.35** |

That floor is measured, not taste. The `0.50` row for the removed local space is gone with it
— the space no longer exists, so no query can be compared in it. A keyword answer carries no
similarity score at all and is never measured against this table.

### Coverage, and why there are two numbers

`embeddingCoverage` counts the symbols that have an embedding **in the model space this
query was compared in** — measured after the query vector exists, for the exact model and
width that are compared. `libraryCoverage` counts every stored embedding regardless of
model. On a mixed-model index they differ materially: on the reference index the model
space had 30,906 comparable symbols of 310,423 (10%), while the library held 32,837 (11%),
With no provider configured there is no query vector, so `embeddingCoverage` does not apply
and the answer declares its keyword route instead. Both coverage numbers are printed and
labelled whenever a vector comparison actually happens.

`embeddingCoverage` is **absent** (not `0%`) when no comparison ran — see `measured` below.

### What a "no close match" finding actually covers

A vector answer compares only the symbols that have a stored embedding under the configured
model. When that share is small, "no vector cleared the floor" is a fact about *that share*,
not about the corpus: on this store the configured model holds **146 of 262,865 symbols
(0.056%)**, so a threshold verdict could only ever be reached over 0.056% of the index.

So whenever a comparison ran over **less than half** of the corpus, the answer says so in its
own sentence, naming both numbers and the remedy (run the embedding backfill) — it is stated
alongside the cause, never instead of it. A reader must be able to tell "this question has no
close semantic match" from "this question was never shown to most of the index".

The percentage is rounded **down** (146/262,865 prints as `0.056%`), because a sentence whose
job is to disclose how little was compared must not round it up.

### The coverage floor is enforced, not advisory

A configured space covering less than **5%** of indexed symbols is refused **before the scan
runs**. This is the `configured-space-under-covered` route: the answer reports the measured
coverage, states that the vector route was deliberately not run, and answers lexically over
the whole corpus.

The alternative — scanning the sliver anyway — produces two failure modes, and the second one
is the worse of them:

- if a candidate clears the similarity floor, the answer is published as a **vector** answer
  with a similarity mean, which reads as "these are the best matches in your codebase" when
  they are the best of 0.06%;
- if none clears it, the reason is `no-vector-above-threshold`, whose documented meaning is
  "*vectors were compared and none cleared the floor*" — a verdict on **the query**, printed
  for a corpus that was 99.94% unexamined.

So the floor never removes an answer that a store could have given: a store under the floor
has no representative vector answer to lose. It only stops a thin scan from being dressed as
one. The gate is `script/m13/verify-ask-009-floor-enforced.ts`, and it asserts the plan's
verdict **and** that the search path reads it before reading any embedding row.

### Route and measured facts

| field | meaning |
| --- | --- |
| `method` | the route that produced the answer: `vector`, `keyword-fallback`, `exact-name` |
| `measured` | `true` only when a query vector existed and was compared against stored vectors. On `false` the coverage triple is **absent**, because a `0%` there would be a measurement nobody took |
| `fallbackReason` | why the vector route was abandoned — the table below |

The **route is not stable while the provider is slower than the wait ceiling.** Measured on
this store with a 2 s ceiling: five identical calls took `keyword-fallback/embedding-timeout`
and `keyword-fallback/no-vector-above-threshold` on different runs. Both answers are
declared honestly and both publish the same match set, but a caller comparing two invocations
can see a different `fallbackReason` for the same question. Raise `BB_EMBEDDING_TIMEOUT_MS`
past the provider's measured latency to make the route deterministic.

### Scan bounds

The dense candidate scan is capped at `BB_VECTOR_SCAN_CAP` rows (default **20,000**),
ordered deterministically by entity id. A capped scan sets `truncated=true`, names the cap
in `truncationReason`, and `[provenance:]` carries `truncated: the candidate scan was
capped`. On the reference index every default call reaches the cap, so the candidate set is
a 20,000-row prefix, not the whole embedding table.

### Non-discriminative rankings

Cosine compares providers' embeddings, and near-identical scores mean the vectors do not
separate the candidates rather than that the candidates are equally relevant — typically
because coverage in the compared model space is low, so the ranking is being decided by a
thin set of embedded symbols. When several candidates score within **0.05** of the best, the
ranking is declared non-discriminative:

```
Note: this ranking does not distinguish its top results — 49 other symbol(s) scored within
the same margin of the best. … treat the ORDER as unreliable and the scores as a weak
signal at best. The confidence figure is capped for the same reason.
```

In that case the handler prints `confidence: not a measurement (…)` instead of a number.

### Provider timeout

The ask-time query embedding is an HTTP call when a provider is configured. It is raced
against a wall-clock bound: **2 s by default**, because a read tool that answers in about
2 s must not block for the provider's 30 s default. An explicit `BB_EMBEDDING_TIMEOUT_MS`
**RAISES** that bound — the caller has stated how long it will wait — up to a hard ceiling
of **60 s**; an unusable value falls back to the default instead of propagating.

When the bound fires, **nothing is embedded**. There is no second, local model to embed the
question with: the 50-dimensional word-vector space was deleted in wave 2 (see
`docs/indexing/embeddings.md` and `src/brain/semantic/local-embed.ts`, which is now only the
shared tokenizer). The question is answered on the keyword/FTS path over the whole index,
the answer says so, and `[retrieval:]` carries
`embeddingTimeout=<bound>ms (fell back to keyword-fallback)` alongside
`reason=embedding-timeout`. It is a degradation, declared — not a semantic ranking computed
over almost nothing.

### Fallback

When no usable vector result exists, retrieval falls back to lexical content search and
names the reason. The reasons have different remedies:

| reason | meaning |
| --- | --- |
| `embedding-timeout` | the provider did not answer inside the ask-time bound (2 s by default; `BB_EMBEDDING_TIMEOUT_MS` raises it). **Nothing was compared and nothing was embedded** — there is no local fallback space. This is a provider-latency problem, not a coverage problem, so the remedy is a longer bound or a faster provider, never a re-embed |
| `no-embedding-provider` | **no embedding provider is configured at all**, so the question could not be embedded and NOTHING was compared against stored vectors. This is a CONFIGURATION gap, not a coverage problem: the index was never measured and no backfill would change the answer. Reporting `configured-space-under-covered` here would tell a reader to run `bb index --force` against a store whose coverage may be complete — the defect this reason exists to end (measured: `embeddingCoverage: 1` printed beside a under-covered reason on an 8-of-8-symbol fixture). The remedy is `bb setup`, or `BB_EMBEDDING_BASE_URL`/`BB_EMBEDDING_MODEL`/`BB_EMBEDDING_API_KEY`; until one is set, answers are LEXICAL over the whole corpus |
| `configured-space-under-covered` | the configured embedding space covers less than **5%** of indexed symbols, so the vector route was **not run**. A similarity ranking over that share would rank the symbols that happen to be embedded, not the codebase — and if it were run and returned nothing above the floor, the reason would read `no-vector-above-threshold`, which is a verdict on the *query*, printed for a corpus that was almost entirely unexamined. The answer reports the measured coverage, says the cause is an unfinished backfill, and answers lexically over the whole corpus. The remedy is `bb index` (or `bb index --force`); the vector route re-arms as soon as the floor is cleared |
| `degenerate-query-vector` | the query produced an all-zero vector — usually an identifier or terms outside the provider model's vocabulary. **Nothing was compared**; the cause is in the query, not the index |
| `no-vector-above-threshold` | vectors WERE compared and none cleared the floor. This is a verdict on the **query**, and it is only reachable when the compared space had to be usable — see `configured-space-under-covered` for the case where it is not |
| `no-matching-model-embeddings` | no stored embedding matches the query's model — expected after a model or tokenizer change until the project is re-embedded |
| `no-query-vector` | the embedding step returned nothing at all |
| `embedding-error` | the embedding step threw |
| `no-resolvable-entities` | vectors were compared and the winners no longer resolve to indexed symbols |
| `non-dense-query-model` | the query model is sparse (`tfidf-v1`) and cannot enter the dense path |
| `index-not-readable` | the index could not be opened read-only; nothing was compared |

Whatever the reason, the answer states **one** cause — the measured one — and never blames
coverage for a reason under which nothing was compared. The machine-readable facts follow the
same rule: `measured: false` means the comparison-space coverage is **absent** rather than
reported as `0%`, because a zero there would be a measurement nobody took.

A fallback answer prints **no similarity**, because the lexical path computes none
(`similarity` is `null`, deliberately not `0` — a zero is a number and would be averaged
and printed as a score).

## Embeddings

- **No provider configured: keyword search.** There is no local vector space any more; it
  was removed in wave 2 after measuring 0.17% coverage. Without a provider, `bb_ask` answers
  lexically over symbol names, qualified names, docstrings and bodies, makes no network call,
  and reports `keyword` as its route. It is not a weak semantic answer — it is what it says.
- **API embeddings** (OpenAI-compatible): configured through `bb.json` or environment
  variables; typically 768–1536 dimensions, 2048 in the reference configuration. The model
  name is the stored identity, so an index embedded with one model is only comparable with
  a query from that same model.

### Privacy

With API embeddings configured, **the natural-language question is sent to that embedding
provider at ask time** to compute the query vector (indexing also sends code snippets).
With no provider configured the whole call stays offline. Choose per project sensitivity.

## Freshness

- A cited source whose file changed on disk since indexing is marked
  `[STALE — file changed since index]`.
- A cited source whose file no longer exists is marked `[MISSING — file no longer on disk]`.
  It is not "changed", and the two markers are distinct.
- A verified aggregate carries no per-file marker: it describes the whole index, and its
  `[index: snapshot …]` line says which snapshot.
- The tool does not auto-refresh. Remediation is manual: `bb index --changed` (or the
  `bb_index` tool with the project path) repairs the index, after which the stale marker
  clears.

Detection uses an mtime+size fast path with a content-hash fallback: an edit that leaves
both size and mtime unchanged is reported fresh without hashing (same trade-off as git's
index stat-cache, documented in `src/brain/freshness.ts`).

## Measured precision

On the rake + lodash + element-plus benchmark with gold sources
(`validation/m18/results/Q3.json`): warm precision **10/14 = 71.4%**, cold-start precision
**6/14 = 42.9%**, and zero confidence violations on negative queries (all below 0.5, zero
fabrication). Precision means the answer cites the gold source; it does not prove the prose
is behaviourally complete.

## Measured latency

Reference index: 6,452 files / 310,423 symbols / 820,040 relationships (3.64 GB), measured on
an isolated copy of that index so other work cannot colour the number:

| configuration | p50 | p95 |
| --- | --- | --- |
| configured provider embeddings, warm process, `limit: 5` | 1.78 s | 2.19 s |
| keyword fallback (no provider, offline), `limit: 5` | 0.08–0.10 s | 1.33 s |
| exact symbol name with `limit: 1` (no dense scan) | 0.93 ms | 1.26 ms |
| first call in a cold process, provider configuration | 2.5–11.3 s | — |

Two qualifications the table cannot show:

- **The local-vector p95 is the lexical fallback, not the vector path.** With local word
  vectors only 1,931 of 310,423 symbols (0.6%) are comparable, so questions that fail the
  0.50 floor take the lexical route. That route is bounded: on a giant corpus it probes at
  most two content words and defers the whole-phrase needle until those come back empty
  (one substring needle is a full 310k-row scan of ≈0.30 s); the cap is declared through
  `truncated` and `termMatch.queryTerms`. Measured on the reference index, a fallback
  answer is 0.86–1.33 s end to end; before the bound it was 3–8 s. With provider
  embeddings configured, every measured question cleared the floor and used the vector
  path.
- **Provider latency is the floor, not a constant.** Raw provider calls measured
  0.23–2.38 s on the same machine; the tool bounds its ask-time wait at **2 s by default**,
  which an explicit `BB_EMBEDDING_TIMEOUT_MS` **RAISES** up to a 60 s hard ceiling. When the
  bound fires it degrades to the keyword path and says so, so a slow provider cannot stretch
  a default call by the provider's 30 s bound. There is no
  local vector fallback — it was removed in wave 2 (see `docs/indexing/embeddings.md`).

On the shared live index while other processes were writing (4.1 MB of WAL frames present),
the same calls took p50 5.1 s / p95 13.3 s — wall-clock contention, not tool time. The
read-only proof held in that run too: `brain.db` bytes and WAL frames were unchanged.

Full per-run evidence, commands and the index population are in
`validation/tools/bb_ask/LATENCY.json`; the real-repository MCP-stdio proof is in
`validation/tools/bb_ask/REAL-CORPUS.json`.

## Verification

Run from the repository root, with a writable per-lane data directory:

```bash
export BB_DATA_DIR=validation/tools/bb_ask/bbdata/verify BB_NO_AUTO_REFRESH=1
bun run script/m13/verify-ask-contract.ts      # modes, both doors, query/limit boundaries
bun run script/m13/verify-ask-provenance.ts    # route provenance, confidence kinds, bounds
bun run script/m13/verify-ask-adversarial.ts   # corrupt vectors, foreign models, page abuse
bun run script/m13/verify-ask-integration.ts   # index join, stale vs missing, read-only
bun run script/m13/verify-ask-honesty.ts       # confidence/NaN/bounds/coverage/read-only
bun run script/verify-semantic.ts              # retrieval engine contract
bun run script/m16/verify-ask-stats.ts         # aggregate correctness
bun run script/m15/verify-ask-deep.ts          # deep behavioural coverage
bun run script/m13/verify-ask-e2e-corpus.ts    # real corpus + real transports
npx tsx script/verify-tool-docs.ts --only bb_ask   # this page is byte-fresh
```

The lane's red-then-green evidence (each gate shown failing on a planted mutant before
passing on the fixed tree) is recorded under `validation/tools/bb_ask/`.
